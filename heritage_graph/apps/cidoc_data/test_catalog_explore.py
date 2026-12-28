"""Explore by meaning: the subtype tree, relation filters and map points of the
public catalog. Every record here is invented test data.
"""

from apps.cidoc_data import structure_types
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    Festival,
    Location,
    Monument,
    Tradition,
)
from apps.cidoc_data.test_catalog_ontology_kinds import PUBLIC, Base, claim
from apps.search import indexing
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext


def make(model, name, **extra):
    extra.setdefault("status", "accepted")
    return model.objects.create(name=name, **extra)


def structure(name, structure_type="Temple", **extra):
    return make(ArchitecturalStructure, name, structure_type=structure_type, **extra)


class Explore(Base):
    def found(self, **params):
        response = self.get(PUBLIC, page_size=60, **params)
        self.assertEqual(response.status_code, 200, response.content)
        return sorted(r["name"] for r in response.json()["results"])

    def data(self, **params):
        response = self.get(PUBLIC, page_size=60, facets=1, **params)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def related(self, key, **params):
        rows = self.data(**params)["facets"]["related"].get(key, [])
        return {row["name"]: row["count"] for row in rows}


class SubtypeTreeTest(Explore):
    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            structure("Test Temple")
            structure("Test Stupa", "Stupa")
            structure("Test Pati", "Pati")
            structure("Test Spout", "DhungeDhara")
        indexing.reindex()

    def test_the_tree_comes_from_the_ontology(self):
        self.assertEqual(
            structure_types.expand("ReligiousStructure")[:4],
            ["ReligiousStructure", "Temple", "Stupa", "Chaitya"],
        )
        self.assertEqual(
            set(structure_types.expand("resthouse")),
            {"RestHouse", "Pati", "Sattal", "Dharmashala"},
        )
        self.assertEqual(structure_types.expand("Temple"), ["Temple"])
        self.assertEqual(structure_types.expand("Unheard of"), ["Unheard of"])

    def test_a_parent_includes_its_children_and_a_leaf_url_still_works(self):
        self.assertEqual(
            self.found(type="ReligiousStructure"), ["Test Stupa", "Test Temple"]
        )
        self.assertEqual(self.found(type="WaterStructure"), ["Test Spout"])
        self.assertEqual(self.found(type="temple"), ["Test Temple"])

    def test_the_tree_facet_counts_match_the_results(self):
        tree = {row["type"]: row for row in self.data()["facets"]["type_tree"]}
        self.assertEqual(tree["ReligiousStructure"]["count"], 2)
        self.assertEqual(tree["ReligiousStructure"]["label"], "Religious structure")
        self.assertEqual(tree["Temple"]["parent"], "ReligiousStructure")
        self.assertEqual(tree["DhungeDhara"]["label"], "Dhunge Dhara")
        self.assertNotIn("Chaitya", tree)  # nothing of that sort to offer
        for value, row in tree.items():
            self.assertEqual(self.data(type=value)["total"], row["count"], value)

    def test_a_camel_case_type_reads_the_same_on_cards_and_facts(self):
        spout = ArchitecturalStructure.objects.get(name="Test Spout")
        record = self.record(f"hg-structure-{spout.pk}")
        self.assertIn({"label": "Type", "value": "Dhunge Dhara"}, record["facts"])


class RelationFilterTest(Explore):
    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            cls.deity = make(Deity, "Test Deity")
            cls.other_deity = make(Deity, "Test Other Deity")
            cls.hidden_deity = make(Deity, "Test Hidden Deity", status="draft")
            cls.tradition = make(Tradition, "Test Tradition")
            cls.festival = make(Festival, "Test Festival")
            cls.city = make(Location, "Test City", description="Invented")
            cls.ward = make(Location, "Test Ward", description="Invented")
            cls.lane = make(Location, "Test Lane")
            cls.closed = make(Location, "Test Closed Ward", status="draft")
            cls.temple = structure("Test Temple")
            cls.stupa = structure("Test Stupa", "Stupa")
            cls.outside = structure("Test Outside Temple")
            cls.behind = structure("Test Temple Behind Closed Ward")
            cls.draft = structure("Test Draft Temple", status="draft")
            claim(cls.ward, "located_in", cls.city)
            claim(cls.lane, "located_in", cls.ward)
            claim(cls.city, "located_in", cls.lane)  # a cycle
            claim(cls.closed, "located_in", cls.city)
            claim(cls.temple, "has_current_location", cls.lane)
            claim(cls.stupa, "has_current_location", cls.ward)
            claim(cls.behind, "has_current_location", cls.closed)
            claim(cls.draft, "has_current_location", cls.city)
            claim(cls.temple, "dedicated_to", cls.deity)
            claim(cls.stupa, "has_religious_tradition", cls.tradition)
            claim(cls.temple, "is_part_of_festival", cls.festival)
            claim(cls.draft, "dedicated_to", cls.deity)
            # None of these may link anything to the other deity.
            claim(cls.stupa, "dedicated_to", cls.hidden_deity)
            claim(
                cls.stupa,
                "dedicated_to",
                cls.other_deity,
                reconciliation_status="pending",
            )
            claim(
                cls.temple,
                "invokes_deity",
                cls.other_deity,
                contributed_by="test-seed",
            )
            claim(cls.outside, "embodied_deity", cls.other_deity)
            old = claim(cls.outside, "dedicated_to", cls.other_deity)
            claim(cls.outside, "dedicated_to", cls.deity, supersedes=old)
        indexing.reindex()

    def ref(self, obj):
        kind = {"ArchitecturalStructure": "structure"}.get(
            type(obj).__name__, type(obj).__name__.lower()
        )
        return f"hg-{kind}-{obj.pk}"

    def test_each_relation_filter(self):
        self.assertEqual(
            self.found(deity=self.ref(self.deity)),
            ["Test Outside Temple", "Test Temple"],
        )
        self.assertEqual(self.found(tradition=self.ref(self.tradition)), ["Test Stupa"])
        self.assertEqual(self.found(festival=self.ref(self.festival)), ["Test Temple"])

    def test_a_place_includes_the_places_inside_it(self):
        self.assertEqual(
            self.found(within=self.ref(self.city)),
            ["Test Lane", "Test Stupa", "Test Temple", "Test Ward"],
        )
        self.assertEqual(
            self.found(within=self.ref(self.city), category="monuments"),
            ["Test Stupa", "Test Temple"],
        )

    def test_filters_combine_with_each_other_and_with_the_old_ones(self):
        city = self.ref(self.city)
        deity = self.ref(self.deity)
        self.assertEqual(self.found(within=city, deity=deity), ["Test Temple"])
        self.assertEqual(
            self.found(within=city, type="ReligiousStructure", q="Stupa"),
            ["Test Stupa"],
        )
        self.assertEqual(
            self.found(deity=deity, tradition=self.ref(self.tradition)), []
        )

    def test_hidden_or_wrong_references_are_refused_alike(self):
        refused = [
            self.ref(self.hidden_deity),
            "hg-deity-999999",
            self.ref(self.tradition),  # the wrong kind
            "Test Deity",
        ]
        messages = set()
        for ref in refused:
            response = self.get(PUBLIC, deity=ref)
            self.assertEqual(response.status_code, 400, ref)
            messages.add(response.json()["error"])
        self.assertEqual(len(messages), 1, messages)
        for param in ("tradition", "festival", "within"):
            self.assertEqual(self.get(PUBLIC, **{param: "x"}).status_code, 400)

    def test_counts_agree_with_the_results_and_leave_out_the_hidden(self):
        self.assertEqual(self.related("deity"), {"Test Deity": 2})
        self.assertEqual(self.related("tradition"), {"Test Tradition": 1})
        self.assertEqual(self.related("festival"), {"Test Festival": 1})
        places = self.related("within")
        # The city counts what is in its ward and lane; the closed ward none.
        self.assertEqual(places["Test City"], 4)
        self.assertNotIn("Test Closed Ward", places)
        for name, count in places.items():
            place = Location.objects.get(name=name)
            self.assertEqual(self.data(within=self.ref(place))["total"], count, name)

    def test_the_active_filters_are_named(self):
        data = self.data(deity=self.ref(self.deity))
        self.assertEqual(
            data["applied"],
            {"deity": {"id": self.ref(self.deity), "name": "Test Deity"}},
        )
        self.assertNotIn("applied", self.data())
        self.assertEqual(data["counts"]["monuments"], 2)

    def test_the_query_count_does_not_grow_with_the_records(self):
        params = {"deity": self.ref(self.deity), "within": self.ref(self.city)}

        def queries():
            cache.clear()
            with CaptureQueriesContext(connection) as seen:
                self.data(**params)
            return len(seen)

        before = queries()
        with self.captureOnCommitCallbacks(execute=True):
            for n in range(5):
                extra = structure(f"Test Extra Temple {n}")
                claim(extra, "has_current_location", self.lane)
                claim(extra, "dedicated_to", self.deity)
        self.assertEqual(queries(), before)


class MapTest(Explore):
    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            structure("Test North", point="27.80, 85.30")
            structure("Test South", point="27.60, 85.40")
            structure("Test Twin A", point="27.70, 85.32")
            structure("Test Twin B", point="27.70, 85.32")
            structure(
                "Test Restricted",
                point="27.71, 85.33",
                care_labels=["https://localcontexts.org/label/tk-attribution/"],
            )
            structure("Test Nowhere")
            structure("Test Draft", point="27.75, 85.35", status="draft")
            make(Monument, "Test Monument", point="not a point")

    def map(self, **params):
        response = self.get(PUBLIC, map=1, **params)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()["map"]

    def names_on(self, data):
        return sorted(r["name"] for c in data["clusters"] for r in c.get("records", []))

    def test_points_and_what_is_left_off(self):
        data = self.map()
        self.assertEqual(data["mapped"], 4)
        # Care-labelled, unpointed and unreadable are counted together.
        self.assertEqual(data["not_mapped"], 3)
        self.assertEqual(sum(c["count"] for c in data["clusters"]), 4)
        self.assertEqual(
            self.names_on(data),
            ["Test North", "Test South", "Test Twin A", "Test Twin B"],
        )
        self.assertNotIn("85.33", str(data["clusters"]))

    def test_an_area_narrows_the_map(self):
        data = self.map(bbox="85.31,27.69,85.33,27.71")
        self.assertEqual(data["mapped"], 4)
        self.assertEqual(self.names_on(data), ["Test Twin A", "Test Twin B"])

    def test_nearby_points_cluster_and_can_be_opened(self):
        with self.captureOnCommitCallbacks(execute=True):
            structure("Test Near", point="27.801, 85.301")
        cluster = max(self.map()["clusters"], key=lambda c: c["count"])
        self.assertEqual(cluster["count"], 2)
        self.assertNotIn("records", cluster)
        opened = self.map(bbox=cluster["bbox"])["clusters"]
        self.assertEqual([c["count"] for c in opened], [1, 1])

    def test_a_bad_area_is_refused_and_the_map_is_only_on_request(self):
        for bbox in ("1,2,3", "a,b,c,d", "nan,1,2,3", "200,0,201,1", "5,5,1,1"):
            response = self.get(PUBLIC, map=1, bbox=bbox)
            self.assertEqual(response.status_code, 400, bbox)
        self.assertNotIn("map", self.get(PUBLIC).json())
