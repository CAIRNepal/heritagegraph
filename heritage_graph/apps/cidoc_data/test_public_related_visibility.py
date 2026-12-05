"""HTTP contract: anonymous /api/v1/cidoc/related/ never returns withheld records.

Seam: anonymous GET /api/v1/cidoc/related/?domain=deity&id=<pk>. Related rows
expose name and summary, so pending/rejected referrers must be absent from
results, group counts and total_related.
"""

from apps.cidoc_data.models import Deity, IconographicObject
from rest_framework.test import APITestCase

RELATED = "/api/v1/cidoc/related/"


class PublicRelatedVisibilityTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.deity = Deity.objects.create(name="Reldeity", status="accepted", visibility="public")
        for name, status in [
            ("Relobj accepted", "accepted"),
            ("Relobj pending", "pending_review"),
            ("Relobj rejected", "rejected"),
        ]:
            # Public in every case: status is what withholds the other two.
            IconographicObject.objects.create(
                name=name,
                status=status,
                visibility="public",
                depicts_deity=str(cls.deity.pk),
            )

    def _body(self):
        resp = self.client.get(f"{RELATED}?domain=deity&id={self.deity.pk}")
        self.assertEqual(resp.status_code, 200, resp.content)
        return resp.json()

    def test_anonymous_related_hides_withheld_records(self):
        body = self._body()
        names = {r["name"] for g in body["groups"] for r in g["results"]}
        self.assertEqual(names, {"Relobj accepted"})

    def test_anonymous_related_counts_exclude_withheld_records(self):
        body = self._body()
        self.assertEqual(body["total_related"], 1)
        self.assertEqual([g["count"] for g in body["groups"]], [1])
