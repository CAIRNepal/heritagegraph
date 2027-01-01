from apps.heritage_data.models import CulturalEntity, Notification, ReviewerRole
from apps.review_support.models import SettlementCase
from apps.review_support.services import Refused, blind, decisions, settlement

from .base import BASE, SupportTestCase


class SettlementTest(SupportTestCase):
    def dispute(self):
        """What the decide view does once the hold call is wired in."""
        entity = self.record(sensitive=True)
        self.approve_first(entity)
        rejection = self.decision(entity, self.second, "reject", feedback="No source")
        return entity, settlement.hold_for_settlement(rejection)

    def settle(self, entity, user, verdict="accept", **extra):
        return self.as_(user).post(
            self.url(entity, "settlement/"),
            {"verdict": verdict, "feedback": "Checked the source.", **extra},
            format="json",
        )

    def test_a_second_rejection_keeps_the_record_pending(self):
        entity, held = self.dispute()
        self.assertEqual(held["status"], "awaiting_settlement")
        self.assertEqual(held["eligible_curators"], 1)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")
        self.assertTrue(
            Notification.objects.filter(
                user=self.curator, message__startswith="Two reviewers disagree"
            ).exists()
        )
        for user in (self.first, self.second, self.third, self.curator):
            with self.assertRaises(Refused):
                decisions.ensure_can_decide(user, entity)

    def test_the_curator_sees_both_reasons_and_a_third_reviewer_does_not(self):
        entity, _ = self.dispute()
        self.assertFalse(blind.is_blind(entity, self.curator))
        body = self.as_(self.curator).get(self.url(entity)).json()["settlement"]
        self.assertTrue(body["can_settle"])
        self.assertEqual(
            [d["feedback"] for d in body["decisions"]],
            ["Secret verdict note", "No source"],
        )
        other = self.as_(self.third).get(self.url(entity))
        self.assertNotContains(other, "Secret verdict note")
        self.assertEqual(other.json()["settlement"]["decisions"], [])
        self.assertEqual(
            self.as_(self.curator)
            .get(f"{BASE}assigned/")
            .json()["to_settle"][0]["name"],
            "Record",
        )

    def test_the_curators_accept_publishes_through_the_guard(self):
        entity, _ = self.dispute()
        response = self.settle(entity, self.curator, reason_code="other")
        self.assertEqual(response.status_code, 201, response.content)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "accepted")
        self.assertIsNotNone(SettlementCase.objects.get().settled_at)
        self.assertTrue(
            Notification.objects.filter(
                user=self.author, message__contains="accepted by an expert"
            ).exists()
        )

    def test_the_curators_reject_is_final(self):
        entity, _ = self.dispute()
        self.assertEqual(self.settle(entity, self.curator, "reject").status_code, 201)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "rejected")

    def test_who_may_not_settle(self):
        entity, _ = self.dispute()
        for user in (self.third, self.author, self.member):
            self.assertEqual(self.settle(entity, user).status_code, 403)
        # A curator who made one of the two decisions.
        ReviewerRole.objects.filter(user__in=[self.first, self.second]).update(
            role="expert_curator"
        )
        for user in (self.first, self.second):
            user.refresh_from_db()
            self.assertEqual(self.settle(entity, user).status_code, 403)
        # Staff without the curator role.
        staff = self.user("admin", "community_reviewer", is_staff=True)
        self.assertEqual(self.settle(entity, staff).status_code, 403)
        # A curator with a declared interest.
        self.as_(self.curator).post(self.url(entity, "interest/"))
        self.assertEqual(self.settle(entity, self.curator).status_code, 403)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")

    def test_no_eligible_curator_says_so_and_stays_pending(self):
        ReviewerRole.objects.filter(user=self.curator).update(is_active=False)
        entity, held = self.dispute()
        self.assertEqual(held["eligible_curators"], 0)
        self.assertIn("no expert curator is eligible", held["detail"])
        body = self.as_(self.third).get(self.url(entity)).json()
        self.assertEqual(body["settlement"]["eligible_curators"], 0)
        self.assertEqual(CulturalEntity.objects.get().status, "pending_review")

    def test_two_curators_cannot_both_settle(self):
        other = self.user("curator2", "expert_curator")
        entity, _ = self.dispute()
        self.assertEqual(self.settle(entity, self.curator).status_code, 201)
        self.assertEqual(self.settle(entity, other, "reject").status_code, 409)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "accepted")

    def test_settling_needs_a_reason_and_a_final_verdict(self):
        entity, _ = self.dispute()
        self.assertEqual(
            self.settle(entity, self.curator, feedback=" ").status_code, 400
        )
        self.assertEqual(self.settle(entity, self.curator, "escalate").status_code, 400)
        self.assertEqual(
            self.settle(entity, self.curator, reason_code="nope").status_code, 400
        )

    def test_one_review_records_are_rejected_at_once_as_today(self):
        entity = self.record()
        rejection = self.decision(entity, self.second, "reject", feedback="No")
        self.assertIsNone(settlement.hold_for_settlement(rejection))

    def test_a_rejection_with_no_prior_approval_is_not_held(self):
        entity = self.record(sensitive=True)
        rejection = self.decision(entity, self.second, "reject", feedback="No")
        self.assertIsNone(settlement.hold_for_settlement(rejection))

    def test_the_direct_moderate_route_cannot_bypass_a_first_approval(self):
        entity = self.record(sensitive=True)
        self.approve_first(entity)
        staff = self.user("admin", is_staff=True)
        with self.assertRaises(Refused):
            decisions.guard_moderation(staff, entity, "reject")
        decisions.guard_moderation(staff, entity, "accept")
