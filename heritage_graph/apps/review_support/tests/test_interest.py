from apps.review_support.models import SupportLog
from apps.review_support.services import decisions, interest
from rest_framework.exceptions import PermissionDenied

from .base import SupportTestCase


class InterestTest(SupportTestCase):
    def declare(self, entity, user, reason="My family guthi"):
        return self.as_(user).post(
            self.url(entity, "interest/"), {"reason": reason}, format="json"
        )

    def test_declaring_refuses_a_decision_and_empties_their_queue(self):
        from apps.heritage_data import review_queue

        entity = self.record()
        self.assertEqual(self.declare(entity, self.first).status_code, 201)
        with self.assertRaises(PermissionDenied):
            decisions.ensure_can_decide(self.first, entity)
        decisions.ensure_can_decide(self.second, entity)  # others are unaffected
        pending = review_queue.pending_entities()
        self.assertNotIn(entity, interest.exclude_declared(pending, self.first))
        self.assertIn(entity, interest.exclude_declared(pending, self.second))
        self.assertEqual(interest.queue_counts_for(self.first)["total"], 0)
        self.assertEqual(interest.queue_counts_for(self.second)["total"], 1)
        body = self.as_(self.first).get(self.url(entity)).json()
        self.assertEqual(body["can_decide"]["code"], "declared_interest")

    def test_the_reason_is_for_them_and_expert_curators_only(self):
        entity = self.record()
        self.declare(entity, self.first)
        own = self.as_(self.first).get(self.url(entity)).json()
        self.assertEqual(own["declaration"]["reason"], "My family guthi")
        for user in (self.second, self.third):
            body = self.as_(user).get(self.url(entity))
            self.assertNotContains(body, "My family guthi")
            self.assertNotIn("declarations", body.json())
        curator = self.as_(self.curator).get(self.url(entity)).json()
        self.assertEqual(curator["declarations"][0]["reason"], "My family guthi")

    def test_withdrawing_restores_and_both_steps_are_logged(self):
        entity = self.record()
        self.declare(entity, self.first)
        self.assertEqual(self.declare(entity, self.first).status_code, 409)
        url = self.url(entity, "interest/")
        self.assertEqual(self.as_(self.first).delete(url).status_code, 204)
        self.assertEqual(self.client.delete(url).status_code, 409)
        decisions.ensure_can_decide(self.first, entity)
        self.assertEqual(
            sorted(SupportLog.objects.values_list("kind", flat=True)),
            ["interest_declared", "interest_withdrawn"],
        )

    def test_nobody_can_withdraw_another_reviewers_declaration(self):
        entity = self.record()
        self.declare(entity, self.first)
        response = self.as_(self.curator).delete(self.url(entity, "interest/"))
        self.assertEqual(response.status_code, 409)
        self.assertTrue(interest.has_declared(self.first, entity))

    def test_earlier_decisions_stay_and_are_marked(self):
        entity = self.record()
        self.decision(entity, self.first, "request_changes", feedback="x")
        self.declare(entity, self.first)
        rows = self.as_(self.second).get(self.url(entity, "reasons/")).json()
        self.assertEqual(len(rows), 1)
        self.assertTrue(rows[0]["made_before_declaration"])
