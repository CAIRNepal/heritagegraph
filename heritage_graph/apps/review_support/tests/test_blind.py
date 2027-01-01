from apps.heritage_data.dual_review import status_for
from apps.heritage_data.models import Activity, Notification, ReviewDecision
from apps.heritage_data.serializers import (
    ActivitySerializer,
    NotificationSerializer,
    ReviewDecisionSerializer,
)
from apps.review_support.list_serializers import (
    BlindActivityListSerializer,
    BlindDecisionListSerializer,
)
from apps.review_support.services import blind
from django.contrib.auth.models import AnonymousUser
from rest_framework.test import APIRequestFactory

from .base import SupportTestCase


class WiredActivities(ActivitySerializer):
    class Meta(ActivitySerializer.Meta):
        list_serializer_class = BlindActivityListSerializer


class WiredDecisions(ReviewDecisionSerializer):
    class Meta(ReviewDecisionSerializer.Meta):
        list_serializer_class = BlindDecisionListSerializer


class BlindTest(SupportTestCase):
    def setUp(self):
        super().setUp()
        self.entity = self.record(sensitive=True)
        self.approval = self.approve_first(self.entity)

    def context(self, user):
        request = APIRequestFactory().get("/")
        request.user = user
        return {"request": request}

    def visible(self, user):
        decisions = WiredDecisions(
            self.entity.review_decisions.all(), many=True, context=self.context(user)
        ).data
        activities = WiredActivities(
            self.entity.activities.all(), many=True, context=self.context(user)
        ).data
        return str(decisions) + str(activities)

    def test_the_second_reviewer_sees_only_that_a_first_review_exists(self):
        for user in (self.second, self.third, self.curator, AnonymousUser()):
            seen = self.visible(user)
            self.assertNotIn("Secret verdict note", seen)
            self.assertNotIn("First approval", seen)
            self.assertNotIn(str(self.first.pk), seen)
            data = blind.redact_dual_review(self.entity, user, status_for(self.entity))
            self.assertEqual(data["approvals"], [])
            self.assertEqual(data["approvals_count"], 1)
            self.assertTrue(data["first_review_hidden"])

    def test_the_first_reviewer_and_non_reviewers_are_unaffected(self):
        for user in (self.first, self.author):
            self.assertIn("Secret verdict note", self.visible(user))
            self.assertFalse(blind.is_blind(self.entity, user))

    def test_querysets_hide_the_decision_and_the_activity(self):
        for user, shown in ((self.second, 0), (self.first, 1)):
            rows = blind.hide_blind_decisions(ReviewDecision.objects.all(), user)
            self.assertEqual(rows.count(), shown)
            rows = blind.hide_blind_activities(
                Activity.objects.filter(activity_type="commented"), user
            )
            self.assertEqual(rows.count(), shown)

    def test_the_notification_does_not_name_the_first_reviewer(self):
        note = Notification.objects.get(user=self.second)
        data = blind.redact_notification(
            note, dict(NotificationSerializer(note).data), self.second
        )
        self.assertIsNone(data["actor_username"])
        self.assertIsNone(data["actor_display_name"])
        self.assertNotIn("first", data["message"])

    def test_the_support_endpoints_do_not_leak(self):
        self.as_(self.first).put(
            f"/api/v1/data/review-support/decisions/{self.approval.pk}/reason/",
            {"reason_code": "dating_unclear"},
            format="json",
        )
        self.as_(self.first).put(
            self.url(self.entity, "claims/"),
            {
                "revision_id": str(self.entity.current_revision_id),
                "checks": {"date": "unsupported"},
            },
            format="json",
        )
        for tail in ("", "reasons/", "claims/"):
            response = self.as_(self.second).get(self.url(self.entity, tail))
            body = response.content.decode()
            for secret in (
                str(self.first.pk),
                "Secret",
                "dating_unclear",
                "unsupported",
            ):
                self.assertNotIn(secret, body, tail)
        self.assertEqual(
            self.client.get(self.url(self.entity)).json()["blind"],
            {"first_review_hidden": True, "approvals_count": 1},
        )

    def test_recording_a_verdict_ends_the_blindness(self):
        self.decision(self.entity, self.second, "request_changes", feedback="x")
        self.assertTrue(blind.is_blind(self.entity, self.second))
        self.decision(self.entity, self.second, "reject", feedback="no")
        self.assertFalse(blind.is_blind(self.entity, self.second))

    def test_an_ordinary_record_is_never_blind(self):
        entity = self.record()
        self.decision(entity, self.first, "accept")
        self.assertFalse(blind.is_blind(entity, self.second))
