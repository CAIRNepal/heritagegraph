"""Search suggestions: ranked, name-only, published-only, cached.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.cidoc_data.test_public_suggest
"""

from apps.cidoc_data.models import ArchitecturalStructure, Deity
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

URL = "/api/v1/cidoc/public/suggest/"


def names(resp):
    return [r["name"] for r in resp.json()["results"]]


class PublicSuggestTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        mk = ArchitecturalStructure.objects.create
        mk(name="Aa Pashupati Annex", status="accepted")  # word-start match
        mk(name="Pashupatinath Temple", status="accepted")  # prefix match
        mk(name="Old Pashupat Shrine", status="accepted")  # word-start
        mk(name="Xpashupat", status="accepted")  # substring only
        mk(
            name="Quiet Hall",
            description="Near Pashupatinath.",
            status="accepted",
        )  # description only: must NOT match
        mk(name="Pashupati Draft", status="draft")  # unpublished
        Deity.objects.create(name="Pashupati", status="accepted")  # exact
        Deity.objects.create(
            name="Hidden Pashupati", status="accepted", access_tier="restricted"
        )
        Deity.objects.create(
            name="Nepali Named", status="accepted", labels={"ne": "पशुपति"}
        )

    def setUp(self):
        cache.clear()

    def test_exact_then_prefix_then_word_then_substring(self):
        got = names(self.client.get(URL, {"q": "pashupat"}))
        self.assertEqual(
            got[:2], ["Pashupati", "Pashupatinath Temple"], got
        )
        self.assertLess(got.index("Old Pashupat Shrine"), got.index("Xpashupat"))

    def test_never_returns_unpublished_restricted_or_description_only(self):
        got = names(self.client.get(URL, {"q": "pashupat", "limit": 10}))
        for hidden in ("Pashupati Draft", "Hidden Pashupati", "Quiet Hall"):
            self.assertNotIn(hidden, got)

    def test_matches_nepali_labels(self):
        self.assertEqual(names(self.client.get(URL, {"q": "पशुपति"})), ["Nepali Named"])

    def test_category_filter_and_limit(self):
        got = self.client.get(URL, {"q": "pashupat", "category": "deities"}).json()
        self.assertEqual({r["category"] for r in got["results"]}, {"deities"})
        two = self.client.get(URL, {"q": "pashupat", "limit": 2}).json()["results"]
        self.assertEqual(len(two), 2)

    def test_short_query_returns_nothing_without_touching_the_db(self):
        with CaptureQueriesContext(connection) as ctx:
            r = self.client.get(URL, {"q": "p"})
        self.assertEqual(r.json()["results"], [])
        self.assertEqual(len(ctx), 0)

    def test_suggestions_are_light(self):
        row = self.client.get(URL, {"q": "pashupatinath"}).json()["results"][0]
        self.assertNotIn("summary", row)
        self.assertIn("name", row)

    def test_second_identical_query_is_served_from_cache(self):
        self.client.get(URL, {"q": "pashupat"})
        with CaptureQueriesContext(connection) as ctx:
            self.client.get(URL, {"q": "PASHUPAT"})  # same query, different case
        self.assertEqual(len(ctx), 0)

    def test_query_count_is_bounded_not_per_result(self):
        with CaptureQueriesContext(connection) as ctx:
            self.client.get(URL, {"q": "pashupat", "limit": 10})
        self.assertLessEqual(len(ctx), 20, "one small query per kind, not per row")

    def test_bad_input_is_rejected(self):
        self.assertEqual(self.client.get(URL, {"q": "ab", "category": "nope"}).status_code, 400)
        self.assertEqual(self.client.get(URL, {"q": "ab", "limit": "x"}).status_code, 400)
