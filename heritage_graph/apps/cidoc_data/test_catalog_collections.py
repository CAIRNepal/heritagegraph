"""Collection filters, deep pages and the id list. All records are made up.

Run:
    cd heritage_graph
    python manage.py test apps.cidoc_data.test_catalog_collections
"""

from apps.cidoc_data import public_catalog_views as views
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    CatalogFacetValue,
    Document,
    HeritageObject,
    Manuscript,
    Monument,
)
from django.core.cache import cache
from rest_framework.test import APITestCase

URL = "/api/v1/cidoc/public/records/"
IDS = "/api/v1/cidoc/public/record-ids/"


class CollectionFilterTests(APITestCase):
    def setUp(self):
        cache.clear()
        for name, script, language, status in (
            ("Test One", "Newar", "Newar (Nepal Bhasa); Sanskrit", "accepted"),
            ("Test Two", "Devanagari", "Sanskrit", "accepted"),
            ("Test Hidden", "Newar", "Sanskrit", "pending_review"),
        ):
            Manuscript.objects.create(
                name=name, script=script, language=language, status=status
            )
        HeritageObject.objects.create(
            name="Test Bowl", material="copper", status="accepted"
        )

    def get(self, status=200, **params):
        response = self.client.get(URL, params)
        self.assertEqual(response.status_code, status, response.content)
        return response.json()

    def names(self, **params):
        return [r["name"] for r in self.get(**params)["results"]]

    def test_a_filter_matches_one_of_several_values(self):
        self.assertEqual(
            self.names(category="manuscripts", language="Newar (Nepal Bhasa)"),
            ["Test One"],
        )
        self.assertEqual(
            self.names(
                category="manuscripts", language="Sanskrit", script="Devanagari"
            ),
            ["Test Two"],
        )

    def test_facets_count_published_records_without_their_own_filter(self):
        facets = self.get(category="manuscripts", script="Newar", facets=1)["facets"]
        self.assertEqual(
            facets["script"],
            [{"script": "Devanagari", "count": 1}, {"script": "Newar", "count": 1}],
        )
        self.assertEqual(
            facets["language"],
            [
                {"language": "Newar (Nepal Bhasa)", "count": 1},
                {"language": "Sanskrit", "count": 1},
            ],
        )
        self.assertNotIn("material", facets)
        self.assertNotIn("script", self.get(facets=1)["facets"])

    def test_shared_counts_keep_the_filters_apart(self):
        """The counts behind facets are cached for a while across requests."""
        Document.objects.create(name="Test Paper", language="English", status="accepted")

        def counts(**params):
            found = self.get(facets=1, **params)
            return found["counts"]["manuscripts"], found["counts"]["documents"]

        self.assertEqual(counts(category="manuscripts", language="Sanskrit"), (2, 1))
        self.assertEqual(
            counts(category="manuscripts", language="Newar (Nepal Bhasa)"), (1, 1)
        )
        self.assertEqual(counts(category="manuscripts"), (2, 1))
        # The same filter value under the other category that has a language.
        self.assertEqual(counts(category="documents", language="Sanskrit"), (2, 0))
        self.assertEqual(counts(category="manuscripts", language="English"), (0, 1))

    def test_a_filter_needs_its_category(self):
        self.get(400, script="Newar")
        self.get(400, category="objects", script="Newar")

    def test_values_follow_the_record(self):
        row = Manuscript.objects.get(name="Test Two")
        row.script = "Ranjana"
        row.save()
        self.assertEqual(
            self.names(category="manuscripts", script="Ranjana"), ["Test Two"]
        )
        row.delete()
        self.assertFalse(CatalogFacetValue.objects.filter(value="Ranjana").exists())


class DeepListTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.window, views.MAX_WINDOW = views.MAX_WINDOW, 4
        self.addCleanup(setattr, views, "MAX_WINDOW", self.window)
        for n in range(7):
            HeritageObject.objects.create(name=f"Test Object {n}", status="accepted")
        HeritageObject.objects.create(
            name="Test Object hidden", status="pending_review"
        )

    def test_a_list_of_one_kind_is_read_past_the_window(self):
        body = self.client.get(
            URL, {"category": "objects", "page": 4, "page_size": 2}
        ).json()
        self.assertEqual([r["name"] for r in body["results"]], ["Test Object 6"])
        response = self.client.get(
            URL, {"category": "objects", "page": 5, "page_size": 2}
        )
        self.assertEqual(response.status_code, 400)

    def test_a_cursor_walks_merged_kinds_once_each(self):
        names = {f"Test Site {n}" for n in range(5)}
        for n, name in enumerate(sorted(names)):
            model = Monument if n % 2 else ArchitecturalStructure
            model.objects.create(name=name, status="accepted")
        seen, cursor = [], "*"
        while cursor:
            body = self.client.get(
                URL, {"category": "monuments", "cursor": cursor, "page_size": 2}
            ).json()
            seen += [r["name"] for r in body["results"]]
            cursor = body["next_cursor"]
        self.assertEqual(sorted(seen), sorted(names))
        self.assertEqual(len(seen), len(names))
        bad = self.client.get(URL, {"cursor": "nonsense"})
        self.assertEqual(bad.status_code, 400)

    def test_every_public_id_is_listed(self):
        seen, cursor = [], ""
        while True:
            body = self.client.get(
                IDS, {"category": "objects", "limit": 3, "cursor": cursor}
            ).json()
            seen += [row["id"] for row in body["ids"]]
            cursor = body["next_cursor"]
            if not cursor:
                break
        self.assertEqual(len(seen), 7)
        self.assertEqual(len(set(seen)), 7)
        self.assertEqual(self.client.get(IDS, {"category": "nope"}).status_code, 400)
