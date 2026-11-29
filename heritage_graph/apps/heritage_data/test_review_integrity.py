"""The two promises the public pages make about review hold for every record:
nobody accepts their own contribution, and nothing is accepted without a source.
"""

import tempfile

from apps.heritage_data.models import CulturalEntity, ReviewerRole
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

User = get_user_model()
_TMP = tempfile.mkdtemp(prefix="hg_review_integrity_")


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class ReviewIntegrityTest(APITestCase):
    def setUp(self):
        self.author = User.objects.create_user(
            username="author", email="a@example.com", password="pw"
        )
        self.reviewer = User.objects.create_user(
            username="reviewer", email="r@example.com", password="pw"
        )
        for u in (self.author, self.reviewer):
            ReviewerRole.objects.create(user=u, role="expert_curator")

    def _submit_deity(self, **extra):
        self.client.force_authenticate(user=self.author)
        resp = self.client.post(
            "/api/v1/cidoc/deities/",
            {"name": "Bhimsen", "source_citation": "Field notes, 2026.", **extra},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
        return CulturalEntity.objects.get(entity_id=resp.json()["cultural_entity_id"])

    def _submit_generic(self, form_data):
        self.client.force_authenticate(user=self.author)
        resp = self.client.post(
            "/api/v1/data/cultural-entities/",
            {
                "name": "A shrine",
                "description": "d",
                "category": "other",
                "form_data": form_data,
            },
            format="json",
        )
        self.assertIn(resp.status_code, (200, 201), resp.content)
        return CulturalEntity.objects.get(entity_id=resp.json()["entity_id"])

    def _decide(self, entity, user, verdict="accept"):
        self.client.force_authenticate(user=user)
        return self.client.post(
            f"/api/v1/data/api/review-workspace/{entity.entity_id}/decide/",
            {
                "verdict": verdict,
                "conflict_handling": "not_applicable",
                "feedback": "ok",
            },
            format="json",
        )

    def test_a_reviewer_cannot_accept_their_own_contribution(self):
        entity = self._submit_deity()
        resp = self._decide(entity, self.author)
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN, resp.content)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")
        self.assertEqual(
            entity.decisions.count() if hasattr(entity, "decisions") else 0, 0
        )

    def test_a_contributor_cannot_decline_their_own_contribution_either(self):
        entity = self._submit_deity()
        resp = self._decide(entity, self.author, verdict="reject")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN, resp.content)

    def test_another_reviewer_can_accept(self):
        entity = self._submit_deity()
        resp = self._decide(entity, self.reviewer)
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "accepted")

    def test_a_generic_record_without_a_source_is_not_accepted(self):
        entity = self._submit_generic({"name": "A shrine", "description": "d"})
        resp = self._decide(entity, self.reviewer)
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST, resp.content)
        self.assertIn("names no source", resp.json()["error"])
        entity.refresh_from_db()
        self.assertNotEqual(entity.status, "accepted")

    def test_a_generic_record_with_a_source_is_accepted(self):
        entity = self._submit_generic(
            {
                "name": "A shrine",
                "description": "d",
                "source_citation": "Interview, 2026.",
            }
        )
        resp = self._decide(entity, self.reviewer)
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
