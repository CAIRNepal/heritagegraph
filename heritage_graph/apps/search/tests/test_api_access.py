"""HTTP surface: shapes, bad input, anonymous access, no leaks."""

import json

from apps.cidoc_data.models import ArchitecturalStructure
from apps.search import indexing
from apps.search.models import SearchQueryLog
from apps.search.tests.corpus import LEAK, build_corpus
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

SEARCH = "/api/v1/search/"
SUGGEST = "/api/v1/cidoc/public/suggest/"
RECORDS = "/api/v1/cidoc/public/records/"
UNIVERSAL = "/api/v1/cidoc/search/"


class ApiTestCase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        build_corpus()
        indexing.reindex()

    def setUp(self):
        cache.clear()


class SearchEndpointTest(ApiTestCase):
    def test_shape_and_anonymous_access(self):
        r = self.client.get(SEARCH, {"q": "stupa"})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(
            set(body),
            {
                "q",
                "total",
                "page",
                "page_size",
                "total_pages",
                "results",
                "facets",
                "did_you_mean",
            },
        )
        self.assertEqual(set(body["facets"]), {"kind", "place", "type", "period"})
        self.assertEqual(
            set(body["results"][0]),
            {
                "ref",
                "kind",
                "category",
                "title",
                "snippet",
                "url",
                "facets",
                "score",
                "matched_label",
            },
        )

    def test_bad_input_is_a_400_never_a_500(self):
        for params in [
            {"q": "x", "kind": "nope"},
            {"q": "x", "category": "nope"},
            {"q": "x", "period": "nope"},
            {"q": "x", "from": "abc"},
            {"q": "x", "from": "2000", "to": "1000"},
            {"q": "x", "page": "abc"},
            {"q": "x", "page": "999", "page_size": "60"},
        ]:
            self.assertEqual(self.client.get(SEARCH, params).status_code, 400, params)

    def test_overlong_query_is_bounded(self):
        r = self.client.get(SEARCH, {"q": "a" * 5000})
        self.assertEqual(r.status_code, 200)
        self.assertLessEqual(len(r.json()["q"]), 80)

    def test_nothing_unpublished_is_returned(self):
        for q in ["zleak", "draft", "restricted", "rejected", "temple", "pashupati"]:
            body = json.dumps(self.client.get(SEARCH, {"q": q}).json())
            self.assertNotIn(LEAK, body, q)

    def test_vocabulary(self):
        r = self.client.get(SEARCH + "vocabulary/", {"facet": "place", "prefix": "kat"})
        self.assertEqual([x["value"] for x in r.json()["results"]], ["Kathmandu"])
        self.assertEqual(
            self.client.get(SEARCH + "vocabulary/", {"facet": "x"}).status_code, 400
        )

    def test_click_is_logged_without_identity_and_always_204(self):
        self.client.get(SEARCH, {"q": "Pashupatinath"})
        r = self.client.post(
            SEARCH + "click/",
            {"q": "Pashupatinath", "ref": "hg-structure-1"},
            format="json",
        )
        self.assertEqual(r.status_code, 204)
        self.assertEqual(SearchQueryLog.objects.get().clicked_ref, "hg-structure-1")
        self.assertEqual(
            self.client.post(SEARCH + "click/", {}, format="json").status_code, 204
        )

    def test_write_methods_are_not_allowed(self):
        self.assertEqual(self.client.post(SEARCH, {}, format="json").status_code, 405)
        self.assertEqual(self.client.delete(SEARCH).status_code, 405)


class ExistingEndpointsKeepTheirShapeTest(ApiTestCase):
    def test_public_suggest_keys_unchanged_plus_matched_label(self):
        rows = self.client.get(SUGGEST, {"q": "prithivi"}).json()["results"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["name"], "Prithvi Narayan Shah")
        self.assertEqual(rows[0]["matched_label"], "Prithivi Narayan Shah")
        expected = {
            "id",
            "wikidata_id",
            "ref",
            "category",
            "kind",
            "class_label",
            "name",
            "name_ne",
            "name_local",
            "name_local_lang",
            "labels",
            "content_language",
            "type",
            "location",
            "image",
            "country",
            "matched_label",
        }
        self.assertEqual(set(rows[0]), expected)

    def test_public_suggest_is_typo_tolerant_and_never_leaks(self):
        names = [
            r["name"]
            for r in self.client.get(SUGGEST, {"q": "pashupathinath"}).json()["results"]
        ]
        self.assertIn("Pashupatinath Temple", names)
        self.assertNotIn(
            LEAK, json.dumps(self.client.get(SUGGEST, {"q": "zleak"}).json())
        )

    def test_public_suggest_query_count_is_bounded(self):
        with CaptureQueriesContext(connection) as ctx:
            self.client.get(SUGGEST, {"q": "pa", "limit": "10"})
        self.assertLessEqual(len(ctx), 14)

    def test_browse_search_finds_typos_and_aliases_and_keeps_its_shape(self):
        body = self.client.get(RECORDS, {"q": "Prithivi Narayan"}).json()
        self.assertEqual({r["name"] for r in body["results"]}, {"Prithvi Narayan Shah"})
        self.assertEqual(
            set(body),
            {
                "q",
                "category",
                "countries",
                "country_categories",
                "counts",
                "total",
                "page",
                "page_size",
                "total_pages",
                "results",
            },
        )
        typo = self.client.get(RECORDS, {"q": "Pashupathinath"}).json()
        self.assertIn("Pashupatinath Temple", {r["name"] for r in typo["results"]})
        self.assertNotIn(
            LEAK, json.dumps(self.client.get(RECORDS, {"q": "zleak"}).json())
        )

    def test_universal_search_gains_aliases_but_keeps_visibility(self):
        body = self.client.get(UNIVERSAL, {"q": "Prithivi Narayan"}).json()
        self.assertEqual([p["name"] for p in body["persons"]], ["Prithvi Narayan Shah"])
        self.assertNotIn(
            LEAK, json.dumps(self.client.get(UNIVERSAL, {"q": "zleak"}).json())
        )
        # A stale index row for a record that is no longer published is still hidden.
        ArchitecturalStructure.objects.filter(name="Bhaktapur Durbar Square").update(
            status="draft"
        )
        cache.clear()
        names = [
            s["name"]
            for s in self.client.get(UNIVERSAL, {"q": "Bhaktpur"}).json()["structures"]
        ]
        self.assertNotIn("Bhaktapur Durbar Square", names)


class BrowseFacetsTest(ApiTestCase):
    def test_facets_are_opt_in_and_filters_narrow_the_list(self):
        plain = self.client.get(RECORDS, {"q": "kathmandu"}).json()
        self.assertNotIn("facets", plain)
        with_facets = self.client.get(RECORDS, {"q": "kathmandu", "facets": "1"}).json()
        self.assertEqual(with_facets["total"], plain["total"])
        self.assertEqual(
            sum(f["count"] for f in with_facets["facets"]["kind"]), plain["total"]
        )

        patan = self.client.get(RECORDS, {"place": "Patan"}).json()
        self.assertEqual([r["name"] for r in patan["results"]], ["Pāṭan Durbar Square"])
        stupas = self.client.get(
            RECORDS, {"type": "stupa", "category": "monuments"}
        ).json()
        self.assertEqual(stupas["total"], 2)
        early = self.client.get(RECORDS, {"period": "1768-1950"}).json()
        self.assertEqual(
            [r["name"] for r in early["results"]], ["Prithvi Narayan Shah"]
        )

    def test_unknown_period_is_a_400_and_nothing_leaks(self):
        self.assertEqual(self.client.get(RECORDS, {"period": "nope"}).status_code, 400)
        body = json.dumps(
            self.client.get(RECORDS, {"facets": "1", "place": "Kathmandu"}).json()
        )
        self.assertNotIn(LEAK, body)
