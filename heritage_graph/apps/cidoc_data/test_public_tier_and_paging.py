"""HTTP contract: restricted-tier records never reach the anonymous public API,
and absurd page numbers return an empty page rather than a server error.

Seams: anonymous GET of discovery, featured, search, related, record retrieve.
Publication semantics come from ``is_published_for_rdf``: a non-public
``access_tier`` is not published, whatever the workflow status says.
"""

from apps.cidoc_data.models import Deity, IconographicObject, Person
from rest_framework.test import APITestCase

BASE = "/api/v1/cidoc"
TIER = "Ztiercheck"
HUGE = "99999999999999999999"


class PublicTierVisibilityTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.open = Person.objects.create(
            name=f"{TIER} Open", status="accepted", visibility="public", access_tier="public"
        )
        cls.tiered = [
            Person.objects.create(
                name=f"{TIER} {tier}", status="accepted", visibility="public", access_tier=tier
            )
            for tier in ("restricted", "community_only", "sensitive_indigenous")
        ]
        cls.deity = Deity.objects.create(name="Tierdeity", status="accepted", visibility="public")
        IconographicObject.objects.create(
            name="Tierobj open", status="accepted", visibility="public", depicts_deity=str(cls.deity.pk)
        )
        IconographicObject.objects.create(
            name="Tierobj secret",
            status="accepted", visibility="public",
            access_tier="sensitive_indigenous",
            depicts_deity=str(cls.deity.pk),
        )
        cls.hidden_deity = Deity.objects.create(
            name="Hiddendeity", status="accepted", visibility="public", access_tier="restricted"
        )
        IconographicObject.objects.create(
            name="Tierobj of hidden",
            status="accepted", visibility="public",
            depicts_deity=str(cls.hidden_deity.pk),
        )

    def test_discovery_hides_non_public_tiers(self):
        body = self.client.get(f"{BASE}/discovery/?type=persons&q={TIER}").json()
        self.assertEqual({r["name"] for r in body["results"]}, {self.open.name})
        self.assertEqual(body["counts"]["persons"], 1)

    def test_featured_hides_non_public_tiers(self):
        body = self.client.get(f"{BASE}/featured/?type=persons&limit=24").json()
        names = {r["name"] for r in body["results"]}
        self.assertIn(self.open.name, names)
        self.assertFalse({p.name for p in self.tiered} & names)

    def test_search_hides_non_public_tiers(self):
        body = self.client.get(f"{BASE}/search/?q={TIER}").json()
        self.assertEqual({r["name"] for r in body["persons"]}, {self.open.name})

    def test_record_retrieve_hides_non_public_tiers(self):
        self.assertEqual(
            self.client.get(f"{BASE}/persons/{self.open.pk}/").status_code, 200
        )
        for p in self.tiered:
            self.assertEqual(
                self.client.get(f"{BASE}/persons/{p.pk}/").status_code, 404
            )

    def test_record_list_hides_non_public_tiers_even_with_status_filter(self):
        for url in (
            f"{BASE}/persons/?search={TIER}",
            f"{BASE}/persons/?status=accepted",
        ):
            data = self.client.get(url).json()
            rows = data["results"] if isinstance(data, dict) else data
            names = {r["name"] for r in rows}
            self.assertFalse({p.name for p in self.tiered} & names, url)

    def test_related_hides_non_public_referrers(self):
        body = self.client.get(
            f"{BASE}/related/?domain=deity&id={self.deity.pk}"
        ).json()
        names = {r["name"] for g in body["groups"] for r in g["results"]}
        self.assertEqual(names, {"Tierobj open"})
        self.assertEqual(body["total_related"], 1)

    def test_related_for_non_visible_target_returns_nothing(self):
        body = self.client.get(
            f"{BASE}/related/?domain=deity&id={self.hidden_deity.pk}"
        ).json()
        self.assertEqual(body["groups"], [])
        self.assertEqual(body["total_related"], 0)


class PublicPagingBoundsTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.deity = Deity.objects.create(name="Pagedeity", status="accepted", visibility="public")
        IconographicObject.objects.create(
            name="Pageobj", status="accepted", visibility="public", depicts_deity=str(cls.deity.pk)
        )
        Person.objects.create(name="Pageperson", status="accepted", visibility="public")

    def test_discovery_huge_page_returns_empty_page(self):
        resp = self.client.get(f"{BASE}/discovery/?type=persons&page={HUGE}")
        self.assertEqual(resp.status_code, 200, resp.content)
        body = resp.json()
        self.assertEqual(body["results"], [])
        self.assertEqual(body["total"], 1)
        self.assertIsNone(body["next"])

    def test_related_huge_page_returns_empty_page(self):
        resp = self.client.get(
            f"{BASE}/related/?domain=deity&id={self.deity.pk}&page={HUGE}"
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        for group in resp.json()["groups"]:
            self.assertEqual(group["results"], [])
            self.assertFalse(group["has_more"])
