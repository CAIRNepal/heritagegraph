"""Facet counts, map clustering, caching and labels of the public catalog.
Every record here is invented test data.
"""

from unittest.mock import patch

from apps.cidoc_data import catalog_map, structure_types
from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.models import Deity, Location, Tradition
from apps.cidoc_data.test_catalog_explore import Explore, make, structure
from apps.cidoc_data.test_catalog_ontology_kinds import PUBLIC, claim
from apps.heritage_data.throttles import CatalogFacetThrottle
from apps.search import indexing
from django.core.cache import cache
from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext

#: facet block -> (query parameter, key of the value in a row)
FACETS = {
    "type": ("type", "type"),
    "type_tree": ("type", "type"),
    "place": ("place", "place"),
    "period": ("period", "period"),
}


class EveryLinkTest(Explore):
    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            cls.shiva = make(Deity, "Test Deity A")
            cls.lakshmi = make(Deity, "Test Deity B")
            cls.one = make(Tradition, "Test Tradition A")
            cls.two = make(Tradition, "Test Tradition B")
            cls.nation = make(Location, "Test Nation", description="Invented")
            cls.city = make(Location, "Test City", description="Invented")
            cls.town = make(Location, "Test Town", description="Invented")
            claim(cls.city, "located_in", cls.nation)
            claim(cls.town, "located_in", cls.nation)
            rows = [
                # type, place text, built, country, deity, tradition, place
                ("Temple", "Alpha", "1200", "NP", cls.shiva, cls.one, cls.city),
                ("Temple", "Alpha", "1600", "NP", cls.shiva, cls.two, cls.city),
                ("Temple", "Beta", "1600", "TR", cls.lakshmi, cls.one, cls.town),
                ("Stupa", "alpha", "1600", "NP", cls.lakshmi, cls.one, cls.city),
                ("Pati", "Beta", "1800", "NP", cls.lakshmi, cls.two, cls.town),
                ("Rest House", "Beta", "1800", "NP", cls.shiva, cls.one, cls.town),
            ]
            for n, (kind, place, built, country, deity, tradition, at) in enumerate(
                rows
            ):
                record = structure(
                    f"Test Record {n}",
                    kind,
                    location_name=place,
                    construction_date=built,
                    country=country,
                )
                claim(record, "dedicated_to", deity)
                claim(record, "has_religious_tradition", tradition)
                claim(record, "has_current_location", at)
        indexing.reindex()

    def offered(self, data):
        """``(parameter, value, count)`` for every filter link the facets offer."""
        facets = data["facets"]
        for key, rows in facets["related"].items():
            for row in rows:
                yield key, row["id"], row["count"]
        for block, (param, column) in FACETS.items():
            for row in facets[block]:
                if row["count"]:
                    yield param, row[column], row["count"]
        for code, n in data["countries"].items():
            yield "country", code, n

    def test_every_offered_link_returns_the_count_it_shows(self):
        ref = lambda kind, obj: f"hg-{kind}-{obj.pk}"  # noqa: E731
        city = ref("location", self.city)
        states = [
            {},
            {"deity": ref("deity", self.shiva)},
            {"tradition": ref("tradition", self.one), "within": city},
            {"within": city},
            {"type": "Temple"},
            {"type": "RestHouse", "country": "NP"},
            {"period": "1500-1768"},
            {"place": "Alpha"},
            {
                "place": "Beta",
                "deity": ref("deity", self.lakshmi),
                "period": "1768-1950",
            },
            {"q": "Record", "deity": ref("deity", self.shiva), "type": "Temple"},
            {"category": "monuments", "within": city},
        ]
        for state in states:
            cache.clear()
            offered = list(self.offered(self.data(**state)))
            self.assertTrue(offered, state)
            for param, value, count in offered:
                cache.clear()
                total = self.data(**{**state, param: value})["total"]
                self.assertEqual(total, count, (state, param, value))

    def test_another_value_of_an_active_filter_is_still_offered(self):
        deity = f"hg-deity-{self.shiva.pk}"
        self.assertEqual(
            self.related("deity", deity=deity),
            {"Test Deity A": 3, "Test Deity B": 3},
        )

    def test_a_stored_spelling_of_a_class_counts_under_it(self):
        self.assertEqual(
            self.found(type="RestHouse"), ["Test Record 4", "Test Record 5"]
        )
        tree = {r["type"]: r["count"] for r in self.data()["facets"]["type_tree"]}
        self.assertEqual(tree["RestHouse"], 2)


class CachedExploreTest(Explore):
    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            cls.deity = make(Deity, "Test Deity")
            cls.temple = structure("Test Temple", point="27.7, 85.3")
            structure("Test Other", point="27.8, 85.4")
            cls.link = claim(cls.temple, "dedicated_to", cls.deity)
        indexing.reindex()

    def queries(self, **params):
        with CaptureQueriesContext(connection) as seen:
            self.data(**params)
        return len(seen)

    def test_relation_facets_and_map_points_are_cached_across_areas(self):
        first = self.queries(map=1)
        self.assertLess(self.queries(map=1, bbox="85,27,86,28"), first)

    def test_a_withdrawn_claim_leaves_the_cached_facets(self):
        self.assertEqual(self.related("deity"), {"Test Deity": 1})
        with self.captureOnCommitCallbacks(execute=True):
            self.link.reconciliation_status = "rejected"
            self.link.save()
        self.assertEqual(self.related("deity"), {})

    def test_a_withdrawn_record_leaves_the_cached_map(self):
        def mapped():
            return self.get(PUBLIC, map=1).json()["map"]["mapped"]

        self.assertEqual(mapped(), 2)
        with self.captureOnCommitCallbacks(execute=True):
            self.temple.status = "draft"
            self.temple.save()
        self.assertEqual(mapped(), 1)


@override_settings(LANDING_SERVER_KEY="test-landing-key")
class FacetThrottleTest(Explore):
    def test_facet_and_map_reads_have_a_tighter_budget_of_their_own(self):
        with patch.object(CatalogFacetThrottle, "rate", "2/min", create=True):
            for _ in range(2):
                self.assertEqual(self.get(PUBLIC, facets=1).status_code, 200)
            self.assertEqual(self.get(PUBLIC, map=1).status_code, 429)
            self.assertEqual(self.get(PUBLIC).status_code, 200)
            trusted = self.client.get(
                PUBLIC,
                {"facets": 1},
                HTTP_X_HERITAGEGRAPH_SERVER_KEY="test-landing-key",
            )
            self.assertEqual(trusted.status_code, 200)

    def test_without_a_landing_key_the_budget_does_not_apply(self):
        # Every visitor to the site would otherwise share the one budget.
        with (
            override_settings(LANDING_SERVER_KEY=""),
            patch.object(CatalogFacetThrottle, "rate", "1/min", create=True),
        ):
            for _ in range(3):
                self.assertEqual(self.get(PUBLIC, facets=1).status_code, 200)


class ClusterSpacingTest(Explore):
    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            for i in range(12):
                for j in range(12):
                    structure(
                        f"Test {i} {j}", point=f"{27.6 + i * 0.01}, {85.2 + j * 0.013}"
                    )

    def test_markers_do_not_overlap_on_a_small_phone(self):
        data = self.get(PUBLIC, map=1).json()["map"]
        west, south, east, north = data["bbox"]
        squeeze, width = catalog_map.frame_of(west, south, east, north, narrowed=False)
        px = 320 / width
        points = [(c["lng"] * squeeze * px, c["lat"] * px) for c in data["clusters"]]
        for n, (x, y) in enumerate(points):
            for other_x, other_y in points[n + 1 :]:
                gap = ((x - other_x) ** 2 + (y - other_y) ** 2) ** 0.5
                self.assertGreaterEqual(gap, 43.9)
        self.assertEqual(sum(c["count"] for c in data["clusters"]), 144)


class CountryViewTest(Explore):
    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            structure("Test One", point="27.7, 85.3", country="NP")
            structure("Test Two", point="27.8, 85.4", country="NP")
            structure("Test Three", point="39.9, 32.8", country="TR")

    def test_each_country_with_points_can_be_opened(self):
        data = self.get(PUBLIC, map=1).json()["map"]
        self.assertEqual(
            [(c["code"], c["mapped"]) for c in data["countries"]],
            [("NP", 2), ("TR", 1)],
        )
        opened = self.get(PUBLIC, map=1, bbox=data["countries"][1]["bbox"])
        self.assertEqual(sum(c["count"] for c in opened.json()["map"]["clusters"]), 1)
        self.assertTrue(data["extent"])


class LabelTest(Explore):
    def test_labels_read_one_way(self):
        for stored, shown in [
            ("DhungeDhara", "Dhunge Dhara"),
            ("Rest House", "Rest house"),
            ("rest_house", "Rest house"),
            ("TEMPLE", "Temple"),
            ("PAGODA STYLE", "Pagoda style"),
            ("KüçükÇeşme", "Küçük Çeşme"),
            ("JatraGuthi", "Jatra Guthi"),
        ]:
            self.assertEqual(structure_types.type_label(stored), shown, stored)


class RequestReuseTest(Explore):
    """One request reads each kind's matches once, not once per count."""

    def test_counts_countries_and_total_come_from_one_read_per_kind(self):
        with CaptureQueriesContext(connection) as ctx:
            self.assertEqual(self.get(PUBLIC, country="NP").status_code, 200)
        sql = [q["sql"] for q in ctx]
        tallies = [q for q in sql if "COUNT" in q and '"country"' in q]
        self.assertEqual(len(tallies), len(cat.KINDS))
