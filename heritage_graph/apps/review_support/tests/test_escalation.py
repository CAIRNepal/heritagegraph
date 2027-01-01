from apps.heritage_data import review_queue
from apps.heritage_data.models import (
    Activity,
    Notification,
    ReviewDecision,
    ReviewerRole,
)
from apps.review_support.models import InterestDeclaration
from apps.review_support.services import escalation

from .base import BASE, SupportTestCase


class EscalationTest(SupportTestCase):
    def ask(self, entity, sender, expert, question="Is the date right?"):
        return self.as_(sender).post(
            self.url(entity, "escalations/"),
            {"expert_id": str(expert.pk), "question": question},
            format="json",
        )

    def test_the_expert_is_notified_and_the_record_stays_pending(self):
        entity = self.record()
        response = self.ask(entity, self.first, self.second)
        self.assertEqual(response.status_code, 201, response.content)
        decision = ReviewDecision.objects.get()
        self.assertEqual(decision.verdict, "escalate")
        self.assertEqual(decision.escalated_to, self.second)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")
        note = Notification.objects.get(user=self.second)
        self.assertEqual(note.actor, self.first)
        # The contributor reads activity comments: the question is not there.
        self.assertFalse(Activity.objects.filter(comment__contains="date").exists())

        assigned = self.as_(self.second).get(f"{BASE}assigned/").json()
        self.assertEqual(assigned["escalated"][0]["question"], "Is the date right?")
        self.assertEqual(
            self.as_(self.third).get(f"{BASE}assigned/").json()["escalated"], []
        )
        # Anyone eligible can still decide it.
        self.assertTrue(
            self.as_(self.third).get(self.url(entity)).json()["can_decide"]["allowed"]
        )

    def test_it_leaves_the_filter_once_the_expert_decides(self):
        entity = self.record()
        self.ask(entity, self.first, self.second)
        pending = review_queue.pending_entities()
        self.assertIn(entity, escalation.escalated_to_me(pending, self.second))
        self.decision(entity, self.second, "request_changes", feedback="x")
        self.assertNotIn(entity, escalation.escalated_to_me(pending, self.second))

    def test_who_cannot_be_chosen(self):
        contributor = self.user("writer", "community_reviewer")
        entity = self.record(by=contributor)
        InterestDeclaration.objects.create(entity=entity, reviewer=self.third)
        inactive = self.user("gone", "domain_expert", is_active=False)
        lapsed = self.user("lapsed", "domain_expert")
        ReviewerRole.objects.filter(user=lapsed).update(is_active=False)
        for expert in (
            contributor,
            self.first,
            self.third,
            inactive,
            lapsed,
            self.member,
        ):
            response = self.ask(entity, self.first, expert)
            self.assertEqual(response.status_code, 400, expert.username)
        listed = self.as_(self.first).get(self.url(entity, "experts/")).json()
        self.assertEqual({r["name"] for r in listed}, {"second", "curator"})
        self.assertFalse(ReviewDecision.objects.exists())

    def test_experts_can_be_filtered_by_expertise(self):
        ReviewerRole.objects.filter(user=self.second).update(
            expertise_areas=["Newar ritual"]
        )
        entity = self.record()
        url = self.url(entity, "experts/") + "?area=ritual"
        listed = self.as_(self.first).get(url).json()
        self.assertEqual([r["name"] for r in listed], ["second"])

    def test_bad_input_and_refusals(self):
        entity = self.record()
        self.assertEqual(
            self.ask(entity, self.first, self.second, " ").status_code, 400
        )
        url = self.url(entity, "escalations/")
        bad = self.as_(self.first).post(url, {"expert_id": "nope", "question": "q"})
        self.assertEqual(bad.status_code, 400)
        InterestDeclaration.objects.create(entity=entity, reviewer=self.first)
        self.assertEqual(self.ask(entity, self.first, self.second).status_code, 403)
        done = self.record(status="accepted")
        self.assertEqual(self.ask(done, self.third, self.second).status_code, 409)

    def test_the_same_question_is_not_sent_twice(self):
        entity = self.record()
        self.ask(entity, self.first, self.second)
        self.assertEqual(self.ask(entity, self.first, self.second).status_code, 409)
        self.assertEqual(Notification.objects.count(), 1)

    def test_a_first_approver_cannot_escalate_to_a_blind_reviewer(self):
        entity = self.record(sensitive=True)
        self.approve_first(entity)
        self.assertEqual(self.ask(entity, self.first, self.second).status_code, 409)
