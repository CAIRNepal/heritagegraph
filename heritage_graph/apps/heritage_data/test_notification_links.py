"""Contributor notifications open the tracker page, where the full note lives."""

import tempfile

from apps.heritage_data.models import CulturalEntity, Notification, ReviewerRole
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

User = get_user_model()
_TMP = tempfile.mkdtemp(prefix="hg_notification_links_")


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class NotificationLinkTest(APITestCase):
    def setUp(self):
        self.author = User.objects.create_user(
            username="author", email="a@example.com", password="pw"
        )
        self.reviewer = User.objects.create_user(
            username="rev", email="r@example.com", password="pw"
        )
        ReviewerRole.objects.create(user=self.reviewer, role="expert_curator")

    def submit(self):
        self.client.force_authenticate(user=self.author)
        resp = self.client.post(
            "/api/v1/cidoc/deities/",
            {"name": "Record", "source_citation": "Field notes, 2026."},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
        return CulturalEntity.objects.get(entity_id=resp.json()["cultural_entity_id"])

    def test_submission_receipt_links_to_the_tracker(self):
        entity = self.submit()
        note = Notification.objects.get(user=self.author, entity=entity)
        self.assertEqual(
            note.link, f"/contribute/my-contributions/entity/{entity.entity_id}"
        )

    def test_the_reviewers_notification_still_opens_the_review_page(self):
        entity = self.submit()
        note = Notification.objects.get(user=self.reviewer, entity=entity)
        self.assertEqual(note.link, f"/curation/review/{entity.entity_id}")

    def test_a_decision_links_to_the_tracker(self):
        entity = self.submit()
        self.client.force_authenticate(user=self.reviewer)
        resp = self.client.post(
            f"/api/v1/data/api/review-workspace/{entity.entity_id}/decide/",
            {
                "verdict": "request_changes",
                "conflict_handling": "not_applicable",
                "feedback": "Please name the source.",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED, resp.content)
        note = Notification.objects.get(
            user=self.author, notification_type="review_decision"
        )
        self.assertEqual(
            note.link, f"/contribute/my-contributions/entity/{entity.entity_id}"
        )
