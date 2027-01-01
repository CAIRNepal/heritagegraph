"""What a contributor's fork or revision turns into once it is reviewed."""

import tempfile

from apps.heritage_data.models import (
    Activity,
    CulturalEntity,
    Fork,
    ReviewerRole,
)
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase

User = get_user_model()
DATA = "/api/v1/data"
_TMP = tempfile.mkdtemp(prefix="hg_fork_flow_")


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class ForkContributionFlowTests(APITestCase):
    def setUp(self):
        def mk(name):
            return User.objects.create_user(username=name, email=f"{name}@example.com")

        self.author, self.forker, self.other = mk("author"), mk("forker"), mk("other")
        self.reviewer = mk("reviewer")
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.parent = CulturalEntity.objects.create(
            name="Shrine",
            description="old",
            category="other",
            contributor=self.author,
            status="draft",
        )
        first = self.parent.create_revision(
            self.author,
            {
                "name": "Shrine",
                "note": "old",
                "_change": "photos",
                "_photos": [{"media_id": 1}],
                "_change_summary": "Added 1 photograph",
            },
        )
        self.parent.current_revision = self.parent.accepted_revision = first
        self.parent.status = "accepted"
        self.parent.save()

    def fork(self, **body):
        self.client.force_authenticate(self.forker)
        resp = self.client.post(
            f"{DATA}/forks/",
            {"entity_id": str(self.parent.pk), "fork_reason_tag": "correction", **body},
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        return Fork.objects.get(pk=resp.json()["id"])

    def my_work(self, user, entity):
        self.client.force_authenticate(user)
        return self.client.get(f"{DATA}/my-work/entity/{entity.pk}/").json()

    def test_fork_records_only_the_proposed_changes(self):
        fork = self.fork(changes={"note": "new"})
        self.assertEqual(fork.diff_summary, {"note": {"old": "old", "new": "new"}})
        data = fork.forked_entity.get_latest_revision().data
        self.assertEqual(data, {"name": "Shrine", "note": "new"})

    def test_new_fork_is_in_review_not_waiting_for_its_author(self):
        fork = self.fork(changes={"note": "new"})
        item = self.my_work(self.forker, fork.forked_entity)
        self.assertEqual(item["stage"], "in_review")
        self.assertIsNone(item["links"]["revise"])

    def test_revising_answers_a_change_request_and_is_what_gets_published(self):
        fork = self.fork(changes={"note": "new"})
        entity = fork.forked_entity
        Activity.objects.create(
            entity=entity,
            user=self.reviewer,
            activity_type="changes_requested",
            comment="Say more",
        )
        self.assertEqual(self.my_work(self.forker, entity)["stage"], "needs_you")
        resp = self.client.post(
            f"{DATA}/cultural-entities/{entity.pk}/create_revision/",
            {"data": {"name": "Shrine", "note": "better"}},
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual(self.my_work(self.forker, entity)["stage"], "in_review")
        entity.refresh_from_db()
        entity.accept_contribution(self.reviewer, "ok")
        entity.refresh_from_db()
        self.assertEqual(entity.accepted_revision.data["note"], "better")

    def test_accepting_a_merged_fork_publishes_the_forks_change(self):
        fork = self.fork(changes={"note": "new"})
        self.client.force_authenticate(self.reviewer)
        resp = self.client.post(f"{DATA}/forks/{fork.pk}/merge/", {}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.parent.refresh_from_db()
        self.parent.accept_contribution(self.reviewer, "ok")
        self.parent.refresh_from_db()
        data = self.parent.accepted_revision.data
        self.assertEqual(data["note"], "new")
        # A text change is not a photo change: it must face the evidence rule.
        self.assertNotIn("_change", data)

    def test_lineage_lists_only_forks_the_caller_may_read(self):
        fork = self.fork(changes={"note": "new"})
        url = f"{DATA}/cultural-entities/{self.parent.pk}/lineage/"
        for who, count in (
            (None, 0),
            (self.other, 0),
            (self.forker, 1),
            (self.reviewer, 1),
        ):
            self.client.force_authenticate(who)
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, 200, resp.content)
            self.assertEqual(len(resp.json()["children"]), count, who)
        # From the fork itself, when the original is not readable.
        CulturalEntity.objects.filter(pk=self.parent.pk).update(status="draft")
        self.client.force_authenticate(self.forker)
        resp = self.client.get(
            f"{DATA}/cultural-entities/{fork.forked_entity_id}/lineage/"
        )
        self.assertEqual(resp.json()["entity_id"], str(fork.forked_entity_id))
