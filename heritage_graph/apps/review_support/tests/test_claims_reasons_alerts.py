from apps.heritage_data.models import CulturalEntity, Notification, ReviewFlag
from apps.review_support.models import AlertDelivery, DecisionReason
from apps.review_support.services import alerts, reasons

from .base import BASE, SupportTestCase


class ClaimCheckTest(SupportTestCase):
    def put(self, entity, user, checks, revision=None):
        return self.as_(user).put(
            self.url(entity, "claims/"),
            {
                "revision_id": str(revision or entity.current_revision_id),
                "checks": checks,
            },
            format="json",
        )

    def test_checks_are_saved_per_reviewer_and_change_no_verdict(self):
        entity = self.record()
        self.assertEqual(
            self.put(entity, self.first, {"date": "unsupported"}).status_code, 200
        )
        self.put(entity, self.first, {"name": "supported"})
        self.put(entity, self.second, {"date": "supported"})
        mine = self.as_(self.first).get(self.url(entity, "claims/")).json()
        self.assertEqual(mine["checks"], {"date": "unsupported", "name": "supported"})
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")
        self.assertFalse(entity.review_decisions.exists())

    def test_checks_belong_to_one_revision(self):
        entity = self.record()
        old = entity.current_revision_id
        self.put(entity, self.first, {"date": "supported"})
        entity.create_revision(self.author, {"name": "Record", "date": "1847"})
        self.assertEqual(
            self.put(entity, self.first, {"date": "supported"}, old).status_code, 409
        )
        now = self.as_(self.first).get(self.url(entity, "claims/")).json()
        self.assertEqual(now["checks"], {})

    def test_unknown_claims_and_states_are_refused(self):
        entity = self.record()
        for checks in (
            {"nope": "supported"},
            {"date": "maybe"},
            {},
            {"source_citation": "supported"},
        ):
            self.assertEqual(self.put(entity, self.first, checks).status_code, 400)


class ReasonCodeTest(SupportTestCase):
    def test_the_author_of_a_decision_sets_and_clears_it(self):
        entity = self.record()
        decision = self.decision(entity, self.first, "request_changes", feedback="x")
        url = f"{BASE}decisions/{decision.pk}/reason/"
        put = self.as_(self.first).put(url, {"reason_code": "no_source"}, format="json")
        self.assertEqual(put.status_code, 200, put.content)
        rows = self.as_(self.second).get(self.url(entity, "reasons/")).json()
        self.assertEqual(rows[0]["reason_code"], "no_source")
        for user in (self.second, self.curator):
            other = self.as_(user).put(url, {"reason_code": "other"}, format="json")
            self.assertEqual(other.status_code, 403)
        bad = self.as_(self.first).put(url, {"reason_code": "x"}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.as_(self.first).put(url, {"reason_code": ""}, format="json")
        self.assertFalse(DecisionReason.objects.exists())

    def test_the_code_is_optional_for_existing_clients(self):
        self.assertEqual(reasons.clean_reason_code(None), "")
        decision = self.decision(self.record(), self.first, "accept")
        reasons.record_reason(decision, "")
        self.assertFalse(DecisionReason.objects.exists())


class EvidenceAlertTest(SupportTestCase):
    def flag(self, entity, by, kind="contradiction"):
        return ReviewFlag.objects.create(entity=entity, flag_type=kind, flagged_by=by)

    def follow(self, entity, user):
        return self.as_(user).post(self.url(entity, "follow/"))

    def test_followers_are_told_once_per_event(self):
        entity = self.record(status="accepted")
        self.assertEqual(self.follow(entity, self.first).status_code, 201)
        self.assertEqual(self.follow(entity, self.first).status_code, 201)
        flag = self.flag(entity, self.member)
        flag.reason = "edited"
        flag.save()
        alerts.deliver(flag)
        self.assertEqual(Notification.objects.filter(user=self.first).count(), 1)
        self.flag(entity, self.member, "questionable_source")
        self.assertEqual(Notification.objects.filter(user=self.first).count(), 2)
        self.assertEqual(AlertDelivery.objects.count(), 2)

    def test_never_for_their_own_action_nor_after_unfollowing(self):
        entity = self.record(status="accepted")
        self.follow(entity, self.first)
        self.flag(entity, self.first)
        self.assertFalse(Notification.objects.exists())
        self.as_(self.first).delete(self.url(entity, "follow/"))
        self.flag(entity, self.member)
        self.assertFalse(Notification.objects.exists())

    def test_only_accepted_records_can_be_followed(self):
        self.assertEqual(self.follow(self.record(), self.first).status_code, 409)

    def test_a_follower_who_lost_access_is_told_nothing(self):
        entity = self.record(status="accepted")
        self.follow(entity, self.first)
        self.first.reviewer_role.is_active = False
        self.first.reviewer_role.save()
        self.flag(CulturalEntity.objects.get(pk=entity.pk), self.member)
        self.assertFalse(Notification.objects.exists())
