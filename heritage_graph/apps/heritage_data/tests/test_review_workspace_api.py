"""The reviewer workspace: queue tabs, whose turn it is, and the decision guard.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.heritage_data.tests.test_review_workspace_api
"""

from datetime import timedelta

from apps.cidoc_data.models import CasteGroup
from apps.heritage_data.models import (
    Activity,
    CulturalEntity,
    Notification,
    ReviewDecision,
    ReviewerRole,
    ReviewFlag,
    Revision,
)
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

User = get_user_model()
QUEUE = "/api/v1/data/review-queue/"
COUNTS = f"{QUEUE}queue_counts/"
DASHBOARD = "/api/v1/data/api/reviewer-dashboard/"


def workspace(entity):
    return f"/api/v1/data/api/review-workspace/{entity.entity_id}/"


def position(entity):
    return f"{QUEUE}{entity.entity_id}/position/"


@override_settings(RDF_SYNC_ENABLED=False)
class ReviewWorkspaceBase(APITestCase):
    def setUp(self):
        self.author = self._user("author")
        self.r1 = self._user("rev1", "expert_curator")
        self.r2 = self._user("rev2", "expert_curator")
        self.client.force_authenticate(self.r1)

    def _user(self, name, role=None):
        user = User.objects.create_user(
            username=name, email=f"{name}@example.com", password="pw"
        )
        if role:
            ReviewerRole.objects.create(user=user, role=role)
        return user

    def make(
        self, name="Record", *, age=0, status="pending_review", data=None, by=None
    ):
        by = by or self.author
        entity = CulturalEntity.objects.create(
            name=name, category="other", status=status, contributor=by
        )
        when = timezone.now() - timedelta(days=age, minutes=5)
        CulturalEntity.objects.filter(pk=entity.pk).update(created_at=when)
        rev = Revision.objects.create(
            entity=entity,
            data={"name": name, "source_citation": "Notes", **(data or {})},
            revision_number=1,
            created_by=by,
        )
        CulturalEntity.objects.filter(pk=entity.pk).update(current_revision=rev)
        entity.refresh_from_db()
        return entity

    def log(self, entity, kind, age, user=None):
        a = Activity.objects.create(
            entity=entity, user=user or self.r2, activity_type=kind
        )
        Activity.objects.filter(pk=a.pk).update(
            created_at=timezone.now() - timedelta(days=age, minutes=1)
        )

    def flag(self, entity, kind="contradiction", resolved=False):
        return ReviewFlag.objects.create(
            entity=entity, flag_type=kind, flagged_by=self.r2, is_resolved=resolved
        )

    def decide(self, entity, verdict, user=None, **extra):
        self.client.force_authenticate(user or self.r1)
        return self.client.post(
            f"{workspace(entity)}decide/",
            {"verdict": verdict, "feedback": "Because.", **extra},
            format="json",
        )

    def names(self, **params):
        r = self.client.get(QUEUE, {"limit": 100, **params})
        self.assertEqual(r.status_code, 200, r.content)
        return [row["name"] for row in r.data["results"]]

    def row(self, entity):
        rows = self.client.get(QUEUE, {"limit": 100}).data["results"]
        return next(r for r in rows if r["entity_id"] == str(entity.entity_id))


class AccessTests(ReviewWorkspaceBase):
    def test_only_reviewers_reach_any_endpoint(self):
        entity = self.make()
        calls = [
            ("get", QUEUE),
            ("get", COUNTS),
            ("get", position(entity)),
            ("get", DASHBOARD),
            ("get", workspace(entity)),
            ("post", f"{workspace(entity)}decide/"),
        ]
        for user, codes in ((None, (401, 403)), (self.author, (403,))):
            self.client.force_authenticate(user)
            for method, url in calls:
                r = getattr(self.client, method)(url, {"verdict": "escalate"})
                self.assertIn(r.status_code, codes, (user, url))
        self.assertFalse(ReviewDecision.objects.exists())


class QueueTests(ReviewWorkspaceBase):
    def test_every_tab_count_equals_its_list(self):
        both = self.make("both", age=20)
        self.flag(both)
        self.flag(both, "other")
        self.flag(both, "low_confidence")
        once = self.make("resolved contradiction")
        self.flag(once, resolved=True)
        self.flag(once, "other")
        self.log(once, "submitted", 0, self.author)
        back = self.make("sent back", age=40, status="pending_revision")
        self.log(back, "changes_requested", 2)
        again = self.make("resubmitted", age=40, status="pending_revision")
        self.log(again, "changes_requested", 30)
        self.log(again, "revised", 15, self.author)
        self.make("decided", status="accepted")

        counts = self.client.get(COUNTS).data
        for queue in ("new_claims", "conflicts", "flagged", "expiring"):
            self.assertEqual(counts[queue], len(self.names(queue_type=queue)), queue)
        self.assertEqual(counts["total"], len(self.names()))
        self.assertCountEqual(
            self.names(queue_type="flagged"), ["both", "resolved contradiction"]
        )
        self.assertCountEqual(
            self.names(queue_type="expiring"), ["both", "resubmitted"]
        )
        dash = self.client.get(DASHBOARD).data
        self.assertEqual(dash["flagged_count"], counts["flagged"])
        self.assertEqual(dash["conflicts_count"], counts["conflicts"])
        self.assertEqual(dash["expiring_count"], counts["expiring"])

    def test_turn_and_age_follow_the_latest_submission(self):
        back = self.make("back", age=40, status="pending_revision")
        self.log(back, "changes_requested", 2)
        again = self.make("again", age=40, status="pending_revision")
        self.log(again, "changes_requested", 10)
        self.log(again, "revised", 4, self.author)
        edit = self.make("edit", age=40, status="pending_revision")
        self.log(edit, "revised", 1, self.author)

        self.assertEqual(self.row(back)["review_state"], "waiting_on_contributor")
        self.assertEqual(self.row(back)["days_in_review"], 0)
        self.assertEqual(self.row(again)["review_state"], "resubmitted")
        self.assertEqual(self.row(again)["days_in_review"], 4)
        self.assertEqual(self.row(again)["triage_breakdown"]["days_in_review"], 4)
        self.assertEqual(self.row(edit)["review_state"], "revised")

    def test_source_kind_gives_a_tier_only_when_it_has_one(self):
        good = self.make("good", data={"_source_kind": "inscription"})
        web = self.make("web", data={"_source_kind": "web"})
        pdf = self.make("pdf", data={"_source_kind": "pdf"})
        bare = self.make("bare", data={"source_citation": "", "source": None})
        self.assertEqual(self.row(good)["worst_source_type"], "inscription")
        self.assertIsNone(self.row(pdf)["worst_source_type"])
        self.assertTrue(self.row(pdf)["has_source"])
        self.assertFalse(self.row(bare)["has_source"])
        order = self.names()
        self.assertLess(order.index(web.name), order.index(good.name))

    def test_an_unknown_ordering_still_puts_the_highest_priority_first(self):
        self.make("calm")
        self.flag(self.make("urgent", age=20))
        self.assertEqual(self.names(ordering="nonsense"), ["urgent", "calm"])
        self.assertEqual(self.names(), ["urgent", "calm"])

    def test_rows_say_where_the_viewer_stands(self):
        mine = self.make("mine", by=self.r1)
        seen = self.make("seen")
        self.decide(seen, "escalate")
        self.assertTrue(self.row(mine)["viewer_is_author"])
        self.assertIsNone(self.row(mine)["viewer_verdict"])
        self.assertEqual(self.row(seen)["viewer_verdict"], "escalate")
        self.client.force_authenticate(self.r2)
        self.assertIsNone(self.row(seen)["viewer_verdict"])

    def test_a_new_revision_is_open_to_the_same_reviewer_again(self):
        entity = self.make()
        self.decide(entity, "request_changes")
        self.assertEqual(self.row(entity)["viewer_verdict"], "request_changes")
        entity.refresh_from_db()
        entity.create_revision(self.author, {"name": "Record", "source_citation": "B"})
        row = self.row(entity)
        self.assertEqual(row["review_state"], "resubmitted")
        self.assertIsNone(row["viewer_verdict"])


class PositionTests(ReviewWorkspaceBase):
    def test_next_open_skips_records_that_are_not_theirs_to_decide(self):
        first = self.make("a", age=9)
        mine = self.make("b", age=8, by=self.r1)
        seen = self.make("c", age=7)
        back = self.make("d", age=6, status="pending_revision")
        last = self.make("e", age=5)
        self.log(back, "changes_requested", 1)
        self.decide(seen, "escalate")

        r = self.client.get(position(first), {"ordering": "created_at"}).data
        self.assertEqual((r["position"], r["count"]), (1, 5))
        self.assertIsNone(r["previous"])
        self.assertEqual(r["next"]["entity_id"], str(mine.entity_id))
        self.assertEqual(r["next_open"]["entity_id"], str(last.entity_id))
        r = self.client.get(position(last), {"ordering": "created_at"}).data
        self.assertIsNone(r["next"])
        self.assertIsNone(r["next_open"])

    def test_it_keeps_the_filters_and_survives_a_record_that_left_the_queue(self):
        done = self.make("done", status="accepted")
        self.make("plain", age=3)
        flagged = self.make("flagged")
        self.flag(flagged, "other")
        r = self.client.get(position(done), {"queue_type": "flagged"}).data
        self.assertIsNone(r["position"])
        self.assertEqual(r["count"], 1)
        self.assertEqual(r["next_open"]["entity_id"], str(flagged.entity_id))


class DecisionTests(ReviewWorkspaceBase):
    def test_a_stale_tab_cannot_move_a_decided_record(self):
        for verdict in ("request_changes", "escalate", "accept"):
            entity = self.make(verdict, status="accepted")
            r = self.decide(entity, verdict)
            self.assertEqual(r.status_code, 409, (verdict, r.content))
            self.assertIn("already been decided", r.data["error"])
            entity.refresh_from_db()
            self.assertEqual(entity.status, "accepted")
        self.assertFalse(ReviewDecision.objects.exists())
        self.assertFalse(Notification.objects.exists())

    def test_a_curator_can_still_withdraw_or_reverse(self):
        out = self.make("out", status="accepted")
        self.assertEqual(self.decide(out, "reject").status_code, 201)
        back = self.make("back", status="rejected")
        self.assertEqual(self.decide(back, "accept").status_code, 201)

    def test_a_record_waiting_on_its_contributor_can_still_be_decided(self):
        entity = self.make(status="pending_revision")
        self.assertEqual(self.decide(entity, "request_changes").status_code, 201)

    def test_sending_back_or_escalating_leaves_the_contradiction_open(self):
        for verdict in ("request_changes", "escalate"):
            entity = self.make(verdict)
            flag = self.flag(entity)
            r = self.decide(entity, verdict, conflict_handling="supersedes")
            self.assertEqual(r.status_code, 201, r.content)
            flag.refresh_from_db()
            self.assertFalse(flag.is_resolved)
            self.assertEqual(
                entity.review_decisions.get().conflict_handling, "not_applicable"
            )

    def test_accepting_a_contradicted_record_says_how_and_resolves_it(self):
        entity = self.make()
        flag = self.flag(entity)
        self.assertEqual(self.decide(entity, "accept").status_code, 400)
        r = self.decide(entity, "accept", conflict_handling="coexist")
        self.assertEqual(r.status_code, 201, r.content)
        flag.refresh_from_db()
        self.assertTrue(flag.is_resolved)

    def test_feedback_is_required_to_reject_or_request_changes(self):
        entity = self.make()
        for verdict in ("reject", "request_changes"):
            r = self.decide(entity, verdict, feedback="  ")
            self.assertEqual(r.status_code, 400, verdict)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")

    def _sensitive(self):
        entity = self.make("caste", data={"_links": []})
        record = CasteGroup.objects.create(name="caste", source_citation="Notes")
        entity.cidoc_content_type = ContentType.objects.get_for_model(CasteGroup)
        entity.cidoc_object_id = record.pk
        entity.save()
        return entity

    def test_a_first_approval_leaves_the_conflict_for_the_second(self):
        entity = self._sensitive()
        flag = self.flag(entity)
        r = self.decide(entity, "accept", conflict_handling="refines")
        self.assertEqual(r.status_code, 202, r.content)
        flag.refresh_from_db()
        self.assertFalse(flag.is_resolved)
        self.assertTrue(self.row(entity)["awaiting_second_review"])

        self.assertEqual(self.decide(entity, "accept", self.r2).status_code, 400)
        r = self.decide(entity, "accept", self.r2, conflict_handling="refines")
        self.assertEqual(r.status_code, 201, r.content)
        flag.refresh_from_db()
        self.assertTrue(flag.is_resolved)
        self.assertEqual(flag.resolved_by, self.r2)

    def test_repeating_a_first_approval_changes_nothing(self):
        entity = self._sensitive()
        self.assertEqual(self.decide(entity, "accept").status_code, 202)
        before = (
            ReviewDecision.objects.count(),
            Notification.objects.count(),
            Activity.objects.count(),
        )
        r = self.decide(entity, "accept")
        self.assertEqual(r.status_code, 202, r.content)
        self.assertEqual(r.data["approvals"], ["rev1"])
        after = (
            ReviewDecision.objects.count(),
            Notification.objects.count(),
            Activity.objects.count(),
        )
        self.assertEqual(before, after)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")
