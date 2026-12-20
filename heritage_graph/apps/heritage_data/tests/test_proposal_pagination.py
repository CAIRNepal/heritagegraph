"""Opt-in pagination and status filter on the proposal list endpoints."""

from apps.heritage_data.models import EntityProposal
from apps.heritage_data.tests.test_security_phase0a import CLEAN, Phase0ABase
from django.contrib.auth.models import Group


class ProposalPaginationTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        group, _ = Group.objects.get_or_create(name="Moderators")
        self.reviewer.groups.add(group)
        for i in range(5):
            EntityProposal.objects.create(
                author=self.contributor,
                status=(
                    EntityProposal.STATUS_SUBMITTED
                    if i < 3
                    else EntityProposal.STATUS_DRAFT
                ),
                canonical_label=f"L{i}",
                type_scope="person",
                anchor_records=[],
            )
        self.as_(self.reviewer)

    def test_plain_array_without_limit_or_offset(self):
        resp = self.client.get(f"{CLEAN}/entity-proposals/")
        self.assertEqual(resp.status_code, 200)
        self.assertIsInstance(resp.json(), list)
        self.assertEqual(len(resp.json()), 5)

    def test_envelope_with_limit(self):
        resp = self.client.get(f"{CLEAN}/entity-proposals/?limit=2&offset=2")
        body = resp.json()
        self.assertEqual(body["count"], 5)
        self.assertEqual(len(body["results"]), 2)
        self.assertIsNotNone(body["next"])
        self.assertIsNotNone(body["previous"])

    def test_status_filter_applies_before_paging(self):
        resp = self.client.get(f"{CLEAN}/entity-proposals/?status=submitted&limit=2")
        body = resp.json()
        self.assertEqual(body["count"], 3)
        self.assertTrue(all(r["status"] == "submitted" for r in body["results"]))
