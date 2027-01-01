"""The rules as the review endpoints apply them, not as functions."""

from apps.heritage_data.models import Notification, ReviewDecision
from apps.review_support.models import DecisionReason, InterestDeclaration

from .base import SupportTestCase

WORKSPACE = "/api/v1/data/api/review-workspace/"
QUEUE = "/api/v1/data/api/review-queue/"
NOTE = "Secret verdict note"


class ConnectedReviewTest(SupportTestCase):
    def decide(self, user, entity, verdict, **extra):
        return self.as_(user).post(
            f"{WORKSPACE}{entity.entity_id}/decide/",
            {"verdict": verdict, "feedback": "Because.", **extra},
            format="json",
        )

    def test_a_declared_interest_blocks_the_decision_and_empties_the_queue(self):
        entity = self.record()
        self.as_(self.first).post(self.url(entity, "interest/"), {"reason": "Kin"})
        self.assertTrue(InterestDeclaration.objects.filter(entity=entity).exists())
        for verdict in ("accept", "reject", "request_changes"):
            self.assertEqual(self.decide(self.first, entity, verdict).status_code, 403)
        self.assertFalse(ReviewDecision.objects.filter(entity=entity).exists())
        self.assertNotContains(self.as_(self.first).get(QUEUE), str(entity.pk))
        self.assertContains(self.as_(self.third).get(QUEUE), str(entity.pk))

    def test_a_disputed_rejection_is_held_then_settled(self):
        entity = self.record(sensitive=True)
        self.approve_first(entity)
        held = self.decide(self.second, entity, "reject")
        self.assertEqual(held.status_code, 202, held.content)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")
        self.assertEqual(self.decide(self.third, entity, "accept").status_code, 409)
        moderated = self.as_(self.third).post(
            f"/api/v1/data/contribution-queue/{entity.pk}/moderate/",
            {"action": "reject"},
            format="json",
        )
        self.assertIn(moderated.status_code, (403, 409), moderated.content)
        settled = self.as_(self.curator).post(
            self.url(entity, "settlement/"),
            {"verdict": "reject", "feedback": "No source."},
            format="json",
        )
        self.assertEqual(settled.status_code, 201, settled.content)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "rejected")

    def test_an_ordinary_rejection_still_applies_at_once(self):
        entity = self.record()
        response = self.decide(self.first, entity, "reject", reason_code="no_source")
        self.assertEqual(response.status_code, 201, response.content)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "rejected")
        self.assertEqual(DecisionReason.objects.get().code, "no_source")

    def test_the_second_reviewer_is_told_nothing_about_the_first(self):
        entity = self.record(sensitive=True)
        self.approve_first(entity)
        client = self.as_(self.second)
        for url in (
            f"{WORKSPACE}{entity.entity_id}/",
            QUEUE,
            f"/api/v1/data/api/activities/?username={self.first.username}",
            f"/api/v1/data/api/review-decisions-profile/?reviewer={self.first.pk}",
            "/api/v1/data/api/reviewer-dashboard/",
            f"/api/v1/data/cultural-entities/{entity.pk}/",
        ):
            response = client.get(url)
            self.assertIn(response.status_code, (200, 404), url)
            self.assertNotIn(NOTE.encode(), response.content, url)
            self.assertNotIn(b"First approval by", response.content, url)
        review = client.get(f"{WORKSPACE}{entity.entity_id}/").json()
        self.assertEqual(review["dual_review"]["approvals"], [])
        self.assertEqual(review["dual_review"]["approvals_count"], 1)
        notice = Notification.objects.get(user=self.second, entity=entity)
        self.assertIsNone(notice.actor)

    def test_the_first_reviewer_still_sees_their_own_note(self):
        entity = self.record(sensitive=True)
        self.approve_first(entity)
        self.assertContains(
            self.as_(self.first).get(f"{WORKSPACE}{entity.entity_id}/"), NOTE
        )

    def test_escalating_to_the_contributor_is_refused_and_an_expert_is_told(self):
        entity = self.record()
        refused = self.decide(
            self.first, entity, "escalate", escalated_to=str(self.author.pk)
        )
        self.assertEqual(refused.status_code, 400, refused.content)
        sent = self.decide(
            self.first, entity, "escalate", escalated_to=str(self.curator.pk)
        )
        self.assertEqual(sent.status_code, 201, sent.content)
        self.assertTrue(Notification.objects.filter(user=self.curator).exists())
        queue = self.as_(self.curator).get(QUEUE, {"queue_type": "escalated"})
        self.assertContains(queue, str(entity.pk))
