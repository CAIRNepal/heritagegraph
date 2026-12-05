"""HTTP contract for the anonymous public API: paginated discovery and featured.

Seam: anonymous requests to /api/v1/cidoc/discovery/ and /api/v1/cidoc/featured/.
Only published records may ever appear, in results, counts or totals.
"""

from apps.cidoc_data.models import Deity, Monument, Person
from rest_framework.test import APITestCase

DISCOVERY = "/api/v1/cidoc/discovery/"
FEATURED = "/api/v1/cidoc/featured/"


class PublicDiscoveryPaginationTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        for i in range(5):
            Person.objects.create(name=f"Pgperson {i}", status="accepted", visibility="public")
        Person.objects.create(name="Pgperson hidden pending", status="pending_review")
        Person.objects.create(name="Pgperson hidden rejected", status="rejected")

    def _get(self, **params):
        query = "&".join(f"{k}={v}" for k, v in params.items())
        return self.client.get(f"{DISCOVERY}?type=persons&q=Pgperson&{query}")

    def test_legacy_keys_remain(self):
        body = self.client.get(f"{DISCOVERY}?type=persons&q=Pgperson").json()
        for key in ("q", "type", "counts", "results"):
            self.assertIn(key, body)
        self.assertEqual(body["counts"]["persons"], 5)
        self.assertEqual(len(body["results"]), 5)

    def test_first_page_shape(self):
        body = self._get(page=1, page_size=2).json()
        self.assertEqual(len(body["results"]), 2)
        self.assertEqual(body["page"], 1)
        self.assertEqual(body["page_size"], 2)
        self.assertEqual(body["total"], 5)
        self.assertEqual(body["total_pages"], 3)
        self.assertIsNone(body["previous"])
        self.assertIn("page=2", body["next"])
        self.assertIn("page_size=2", body["next"])

    def test_last_page_has_no_next_and_remainder(self):
        body = self._get(page=3, page_size=2).json()
        self.assertEqual(len(body["results"]), 1)
        self.assertIsNone(body["next"])
        self.assertIn("page=2", body["previous"])

    def test_pages_do_not_overlap_and_cover_all_published(self):
        seen = []
        for page in (1, 2, 3):
            seen += [
                r["id"] for r in self._get(page=page, page_size=2).json()["results"]
            ]
        self.assertEqual(len(seen), 5)
        self.assertEqual(len(set(seen)), 5)

    def test_out_of_range_page_is_empty_not_error(self):
        resp = self._get(page=99, page_size=2)
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["results"], [])
        self.assertEqual(body["total"], 5)
        self.assertIsNone(body["next"])

    def test_invalid_page_params_are_rejected(self):
        for params in ({"page": "abc"}, {"page_size": "x"}):
            self.assertEqual(self._get(**params).status_code, 400)

    def test_page_below_one_is_clamped_and_page_size_capped(self):
        body = self._get(page=0, page_size=100000).json()
        self.assertEqual(body["page"], 1)
        self.assertEqual(body["page_size"], 100)

    def test_unpublished_never_counted_or_listed(self):
        body = self._get(page=1, page_size=50).json()
        self.assertEqual(body["total"], 5)
        self.assertFalse(any("hidden" in r["name"] for r in body["results"]))


class PublicFeaturedTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.pub_person = Person.objects.create(name="Ftpub person", status="accepted", visibility="public")
        cls.pub_monument = Monument.objects.create(
            name="Ftpub monument", status="accepted", visibility="public"
        )
        cls.pub_deity = Deity.objects.create(name="Ftpub deity", status="accepted", visibility="public")
        Person.objects.create(name="Ftsecret pending", status="pending_review")
        Monument.objects.create(name="Ftsecret rejected", status="rejected")

    def test_returns_only_published_records_anonymously(self):
        resp = self.client.get(FEATURED)
        self.assertEqual(resp.status_code, 200, resp.content)
        names = {r["name"] for r in resp.json()["results"]}
        self.assertTrue({"Ftpub person", "Ftpub monument", "Ftpub deity"} <= names)
        self.assertFalse(any(n.startswith("Ftsecret") for n in names))

    def test_row_shape_matches_discovery_rows(self):
        row = self.client.get(FEATURED).json()["results"][0]
        for key in ("id", "resource", "type", "name", "summary", "is_published"):
            self.assertIn(key, row)
        self.assertTrue(row["is_published"])

    def test_limit_and_type_filter(self):
        body = self.client.get(f"{FEATURED}?limit=1").json()
        self.assertEqual(len(body["results"]), 1)
        body = self.client.get(f"{FEATURED}?type=monuments").json()
        self.assertEqual({r["resource"] for r in body["results"]}, {"monuments"})
        self.assertEqual(body["type"], "monuments")

    def test_bad_type_and_bad_limit(self):
        self.assertEqual(self.client.get(f"{FEATURED}?type=nope").status_code, 400)
        self.assertEqual(self.client.get(f"{FEATURED}?limit=x").status_code, 400)

    def test_limit_is_capped(self):
        self.assertEqual(
            self.client.get(f"{FEATURED}?limit=100000").json()["limit"], 24
        )
