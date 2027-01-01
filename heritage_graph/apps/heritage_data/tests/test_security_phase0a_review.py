"""Phase 0A: self-approval, merge requests and public contribution privacy."""

from types import SimpleNamespace
from unittest.mock import patch

from apps.cidoc_data.models import DataSource, RelationshipPredicate
from apps.heritage_data.models import (
    EntityProposal,
    MergeRequest,
    Project,
    PublicContribution,
    RelationshipProposal,
    ReviewDecision,
    Revision,
    SchemaExtensionProposal,
)
from apps.heritage_data.tests.test_security_phase0a import (
    _TMP,
    CLEAN,
    DATA,
    Phase0ABase,
    find_keys,
    rows,
)
from apps.heritage_data.views import PublicContributionViewSet
from django.contrib.auth.models import Group
from django.test import override_settings
from rest_framework.test import APIRequestFactory


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class SelfApprovalTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        self.staff2 = self.owner
        self.staff2.is_staff = True
        self.staff2.save()

    def _decide(self, user, entity, verdict):
        self.as_(user)
        return self.client.post(
            f"{DATA}/review-workspace/{entity.pk}/decide/",
            {
                "verdict": verdict,
                "conflict_handling": "not_applicable",
                "feedback": "because",
            },
            format="json",
        )

    def test_reviewer_cannot_decide_their_own_contribution(self):
        for verdict in ("accept", "reject", "request_changes"):
            entity = self.make_entity(self.reviewer, "pending_review", verdict)
            resp = self._decide(self.reviewer, entity, verdict)
            self.assertEqual(resp.status_code, 403, (verdict, resp.content))
            entity.refresh_from_db()
            self.assertEqual(entity.status, "pending_review")
            self.assertFalse(ReviewDecision.objects.filter(entity=entity).exists())

    def test_reviewer_may_ask_an_expert_about_their_own_contribution(self):
        entity = self.make_entity(self.reviewer, "pending_review", "mine")
        resp = self._decide(self.reviewer, entity, "escalate")
        self.assertEqual(resp.status_code, 201, resp.content)

    def test_accept_with_edits_is_retired(self):
        entity = self.make_entity(self.contributor, "pending_review", "old")
        resp = self._decide(self.reviewer, entity, "accept_with_edits")
        self.assertEqual(resp.status_code, 400, resp.content)
        self.assertIn("no longer available", str(resp.content))
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")

    def test_reviewer_cannot_approve_a_revision_they_authored(self):
        entity = self.make_entity(self.contributor, "pending_review", "merged-in")
        rev = Revision.objects.create(
            entity=entity,
            data={"name": "x"},
            revision_number=2,
            created_by=self.reviewer,
        )
        entity.current_revision = rev
        entity.save()
        resp = self._decide(self.reviewer, entity, "accept")
        self.assertEqual(resp.status_code, 403, resp.content)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "pending_review")

    def test_another_reviewer_can_still_decide(self):
        entity = self.make_entity(self.reviewer, "pending_review", "theirs")
        resp = self._decide(self.reviewer2, entity, "accept")
        self.assertEqual(resp.status_code, 201, resp.content)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "accepted")

    def test_reviewer_may_still_request_changes_on_others_work(self):
        entity = self.make_entity(self.contributor, "pending_review", "other")
        resp = self._decide(self.reviewer, entity, "request_changes")
        self.assertEqual(resp.status_code, 201, resp.content)

    def test_queue_moderate_blocks_staff_on_own_contribution(self):
        for action in ("accept", "reject"):
            entity = self.make_entity(self.staff, "pending_review", action)
            self.as_(self.staff)
            resp = self.client.post(
                f"{CLEAN}/contribution-queue/{entity.pk}/moderate/",
                {"action": action, "comment": "c"},
                format="json",
            )
            self.assertEqual(resp.status_code, 403, (action, resp.content))
            entity.refresh_from_db()
            self.assertEqual(entity.status, "pending_review")
            self.assertEqual(entity.activities.count(), 0)

    def test_queue_moderate_allows_independent_staff_and_blocks_non_staff(self):
        entity = self.make_entity(self.staff, "pending_review", "theirs")
        self.as_(self.staff2)
        resp = self.client.post(
            f"{CLEAN}/contribution-queue/{entity.pk}/moderate/",
            {"action": "accept"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        entity.refresh_from_db()
        self.assertEqual(entity.status, "accepted")
        other = self.make_entity(self.contributor, "pending_review", "o")
        self.as_(self.reviewer)  # reviewer but not staff
        resp = self.client.post(
            f"{CLEAN}/contribution-queue/{other.pk}/moderate/",
            {"action": "accept"},
            format="json",
        )
        self.assertEqual(resp.status_code, 403)

    def _moderators(self):
        group, _ = Group.objects.get_or_create(name="Moderators")
        mod_a = self.reviewer
        mod_b = self.reviewer2
        mod_a.groups.add(group)
        mod_b.groups.add(group)
        return mod_a, mod_b

    def test_schema_proposal_author_cannot_decide_own_proposal(self):
        mod_a, mod_b = self._moderators()
        for action in ("approve", "reject"):
            proposal = SchemaExtensionProposal.objects.create(
                title="t",
                author=mod_a,
                status=SchemaExtensionProposal.STATUS_SUBMITTED,
                proposed_yaml="x: 1",
            )
            self.as_(mod_a)
            resp = self.client.post(
                f"{CLEAN}/schema-extension-proposals/{proposal.pk}/{action}/",
                {"comment": "c"},
                format="json",
            )
            self.assertEqual(resp.status_code, 403, (action, resp.content))
            proposal.refresh_from_db()
            self.assertEqual(proposal.status, SchemaExtensionProposal.STATUS_SUBMITTED)
        self.as_(mod_b)
        resp = self.client.post(
            f"{CLEAN}/schema-extension-proposals/{proposal.pk}/approve/",
            {"comment": "ok"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)

    def test_entity_proposal_author_cannot_decide_own_proposal(self):
        mod_a, mod_b = self._moderators()
        proposal = EntityProposal.objects.create(
            author=mod_a,
            status=EntityProposal.STATUS_SUBMITTED,
            canonical_label="L",
            type_scope="person",
            anchor_records=[],
        )
        self.as_(mod_a)
        for action in ("approve", "reject"):
            resp = self.client.post(
                f"{CLEAN}/entity-proposals/{proposal.pk}/{action}/",
                {"comment": "c"},
                format="json",
            )
            self.assertEqual(resp.status_code, 403, (action, resp.content))
        proposal.refresh_from_db()
        self.assertEqual(proposal.status, EntityProposal.STATUS_SUBMITTED)
        self.as_(mod_b)
        resp = self.client.post(
            f"{CLEAN}/entity-proposals/{proposal.pk}/reject/",
            {"comment": "no"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)

    def test_relationship_proposal_author_cannot_decide_own_proposal(self):
        mod_a, mod_b = self._moderators()
        predicate = RelationshipPredicate.objects.create(code="p", label="P")
        source = DataSource.objects.create(name="S", source_type="archival")
        proposal = RelationshipProposal.objects.create(
            author=mod_a,
            status=RelationshipProposal.STATUS_SUBMITTED,
            predicate=predicate,
            subject_entity_type="person",
            subject_entity_id=1,
            object_entity_type="person",
            object_entity_id=2,
            primary_source=source,
        )
        self.as_(mod_a)
        for action in ("approve", "reject"):
            resp = self.client.post(
                f"{CLEAN}/relationship-proposals/{proposal.pk}/{action}/",
                {"comment": "c"},
                format="json",
            )
            self.assertEqual(resp.status_code, 403, (action, resp.content))
        proposal.refresh_from_db()
        self.assertEqual(proposal.status, RelationshipProposal.STATUS_SUBMITTED)
        self.as_(mod_b)
        resp = self.client.post(
            f"{CLEAN}/relationship-proposals/{proposal.pk}/reject/",
            {"comment": "no"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)


def _preflight_ok():
    """Patches for the SHACL / diff pre-flight so create can be exercised."""
    report = SimpleNamespace(
        conforms=True, as_dict=lambda: {"conforms": True, "violations": []}
    )
    diff = SimpleNamespace(as_dict=lambda: {"added": 0, "removed": 0, "conflicts": 0})
    return (
        patch("apps.graph.shacl_validate.validate_project_graph", return_value=report),
        patch("apps.graph.shacl_validate.check_pid_uniqueness", return_value=[]),
        patch("apps.graph.conflict_diff.compute_diff", return_value=diff),
    )


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class MergeRequestScopingTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        self.project, _ = self.make_project()
        self.mr = MergeRequest.objects.create(
            project=self.project, summary="s", opened_by=self.editor
        )
        self.moderator = self.reviewer
        self.moderator.groups.add(Group.objects.get_or_create(name="Moderators")[0])
        self.url = f"{DATA}/merge-requests/"

    def test_list_and_detail_are_scoped_to_the_project_audience(self):
        for who in (self.editor, self.owner, self.viewer, self.moderator, self.staff):
            self.as_(who)
            ids = {r["id"] for r in rows(self.client.get(self.url))}
            self.assertIn(str(self.mr.pk), ids, who.username)
            self.assertEqual(
                self.client.get(f"{self.url}{self.mr.pk}/").status_code,
                200,
                who.username,
            )
        self.as_(self.outsider)
        self.assertEqual(rows(self.client.get(self.url)), [])
        self.assertIn(
            self.client.get(f"{self.url}{self.mr.pk}/").status_code, (403, 404)
        )
        self.assertIn(
            self.client.get(f"{self.url}{self.mr.pk}/rdf-diff/").status_code, (403, 404)
        )
        self.anon()
        self.assertIn(self.client.get(self.url).status_code, (401, 403))

    def test_public_project_requests_are_visible_to_signed_in_users(self):
        pub, _ = self.make_project(Project.VISIBILITY_PUBLIC, slug="pub")
        mr = MergeRequest.objects.create(
            project=pub, summary="s", opened_by=self.editor
        )
        self.as_(self.outsider)
        ids = {r["id"] for r in rows(self.client.get(self.url))}
        self.assertEqual(ids, {str(mr.pk)})

    def test_create_requires_edit_rights_on_the_named_project(self):
        before = MergeRequest.objects.count()
        for who in (self.outsider, self.viewer, self.contributor):
            self.as_(who)
            resp = self.client.post(
                self.url,
                {"project": str(self.project.pk), "summary": "mine"},
                format="json",
            )
            self.assertEqual(resp.status_code, 403, (who.username, resp.content))
        self.assertEqual(MergeRequest.objects.count(), before)
        a, b, c = _preflight_ok()
        with a, b, c:
            for who in (self.editor, self.owner):
                self.as_(who)
                resp = self.client.post(
                    self.url,
                    {"project": str(self.project.pk), "summary": "mine"},
                    format="json",
                )
                self.assertEqual(resp.status_code, 201, (who.username, resp.content))
        self.assertEqual(MergeRequest.objects.count(), before + 2)

    def test_create_refused_for_merged_or_withdrawn_projects(self):
        a, b, c = _preflight_ok()
        for state in (Project.STATE_MERGED, Project.STATE_WITHDRAWN):
            Project.objects.filter(pk=self.project.pk).update(state=state)
            self.as_(self.owner)
            with a, b, c:
                resp = self.client.post(
                    self.url,
                    {"project": str(self.project.pk), "summary": "again"},
                    format="json",
                )
            self.assertIn(resp.status_code, (400, 409), (state, resp.content))

    def test_project_cannot_be_reassigned_on_update(self):
        other = Project.objects.create(
            slug="other",
            title="O",
            owner=self.owner,
            visibility=Project.VISIBILITY_PUBLIC,
        )
        self.as_(self.editor)
        resp = self.client.patch(
            f"{self.url}{self.mr.pk}/", {"project": str(other.pk)}, format="json"
        )
        self.assertIn(resp.status_code, (400, 403), resp.content)
        self.mr.refresh_from_db()
        self.assertEqual(self.mr.project_id, self.project.pk)

    def test_opener_can_edit_while_pending_but_not_after_approval_or_merge(self):
        self.as_(self.editor)
        resp = self.client.patch(
            f"{self.url}{self.mr.pk}/", {"summary": "better"}, format="json"
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        for state in (MergeRequest.STATUS_APPROVED, MergeRequest.STATUS_MERGED):
            MergeRequest.objects.filter(pk=self.mr.pk).update(status=state)
            for field in ("summary", "justification", "scope"):
                value = "subset" if field == "scope" else "changed"
                resp = self.client.patch(
                    f"{self.url}{self.mr.pk}/", {field: value}, format="json"
                )
                self.assertIn(resp.status_code, (400, 403, 409), (state, field))
            self.mr.refresh_from_db()
            self.assertEqual(self.mr.summary, "better")
            self.assertEqual(self.mr.scope, MergeRequest.SCOPE_WHOLE)

    def test_delete_refused_after_merge(self):
        MergeRequest.objects.filter(pk=self.mr.pk).update(
            status=MergeRequest.STATUS_MERGED
        )
        self.as_(self.editor)
        resp = self.client.delete(f"{self.url}{self.mr.pk}/")
        self.assertIn(resp.status_code, (400, 403, 409), resp.content)
        self.assertTrue(MergeRequest.objects.filter(pk=self.mr.pk).exists())

    def test_approve_needs_an_approved_project(self):
        self.as_(self.moderator)
        with patch("apps.graph.merge.execute_merge") as merge:
            for state in (
                Project.STATE_DRAFT,
                Project.STATE_IN_REVIEW,
                Project.STATE_NEEDS_REVISION,
                Project.STATE_WITHDRAWN,
                Project.STATE_MERGED,
            ):
                Project.objects.filter(pk=self.project.pk).update(state=state)
                resp = self.client.post(
                    f"{self.url}{self.mr.pk}/approve/", {}, format="json"
                )
                self.assertEqual(resp.status_code, 409, (state, resp.content))
                self.mr.refresh_from_db()
                self.assertEqual(self.mr.status, MergeRequest.STATUS_PENDING, state)
            merge.assert_not_called()

            Project.objects.filter(pk=self.project.pk).update(
                state=Project.STATE_APPROVED
            )
            resp = self.client.post(
                f"{self.url}{self.mr.pk}/approve/", {}, format="json"
            )
            self.assertEqual(resp.status_code, 200, resp.content)
            merge.assert_called_once()
        self.mr.refresh_from_db()
        self.assertEqual(self.mr.status, MergeRequest.STATUS_APPROVED)
        self.assertEqual(self.mr.reviewed_by_id, self.moderator.pk)

    def test_opener_cannot_approve_own_request(self):
        Project.objects.filter(pk=self.project.pk).update(state=Project.STATE_APPROVED)
        MergeRequest.objects.filter(pk=self.mr.pk).update(opened_by=self.moderator)
        self.as_(self.moderator)
        with patch("apps.graph.merge.execute_merge") as merge:
            resp = self.client.post(
                f"{self.url}{self.mr.pk}/approve/", {}, format="json"
            )
        self.assertEqual(resp.status_code, 403, resp.content)
        merge.assert_not_called()

    def test_reject_still_works_in_any_project_state(self):
        self.as_(self.moderator)
        resp = self.client.post(f"{self.url}{self.mr.pk}/reject/", {}, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class PublicContributionPrivacyTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        self.pc = PublicContribution.objects.create(
            entity_name="Stupa",
            content="story",
            contributor_name="Real Name",
            contributor_email="visitor@example.com",
            contributor_phone="9800000000",
        )
        self.base = f"{CLEAN}/public-contributions/"

    def test_anonymous_cannot_list_or_retrieve(self):
        self.client.force_authenticate(user=None)
        for url in (self.base, f"{self.base}{self.pc.pk}/", f"{self.base}stats/"):
            resp = self.client.get(url)
            self.assertIn(resp.status_code, (401, 403), url)
            self.assertNotIn("visitor@example.com", resp.content.decode())

    def test_signed_in_users_read_notes_without_contact_details(self):
        self.pc.latitude, self.pc.longitude = "27.700000", "85.300000"
        self.pc.save()
        PublicContribution.objects.create(
            entity_name="Stupa", content="spam", status="rejected"
        )
        for who in (self.outsider, self.contributor):
            self.as_(who)
            listing = self.client.get(self.base)
            self.assertEqual(listing.status_code, 200)
            body = listing.content.decode()
            self.assertNotIn("visitor@example.com", body)
            self.assertNotIn("9800000000", body)
            self.assertNotIn("spam", body)  # rejected notes stay with curators
            row = rows(listing)[0]
            self.assertEqual(row["content"], "story")
            for hidden in ("contributor_email", "latitude", "longitude", "reviewed_by"):
                self.assertNotIn(hidden, row)
            detail = self.client.get(f"{self.base}{self.pc.pk}/")
            self.assertEqual(detail.status_code, 200)
            self.assertNotIn("visitor@example.com", detail.content.decode())
            stats = self.client.get(f"{self.base}stats/").json()
            self.assertFalse(stats["can_review"])
            self.assertEqual(stats["rejected"], 0)
            self.assertEqual(stats["total"], 1)

    def test_moderators_group_can_review(self):
        from django.contrib.auth.models import Group

        self.outsider.groups.add(Group.objects.get_or_create(name="Moderators")[0])
        self.as_(self.outsider)
        self.assertTrue(self.client.get(f"{self.base}stats/").json()["can_review"])
        resp = self.client.post(
            f"{self.base}{self.pc.pk}/review/", {"status": "approved"}, format="json"
        )
        self.assertEqual(resp.status_code, 200, resp.content)

    def test_reviewers_and_staff_can_see_contributor_details(self):
        for who in (self.reviewer, self.staff):
            self.as_(who)
            listing = self.client.get(self.base)
            self.assertEqual(listing.status_code, 200)
            row = rows(listing)[0]
            self.assertEqual(row["contributor_email"], "visitor@example.com")
            self.assertEqual(row["contributor_name"], "Real Name")
            self.assertEqual(
                self.client.get(f"{self.base}{self.pc.pk}/").status_code, 200
            )
            stats = self.client.get(f"{self.base}stats/")
            self.assertEqual(stats.status_code, 200)
            self.assertTrue(stats.json()["can_review"])

    def test_review_is_reviewer_only(self):
        for who in (self.outsider, self.contributor):
            self.as_(who)
            resp = self.client.post(
                f"{self.base}{self.pc.pk}/review/",
                {"status": "rejected"},
                format="json",
            )
            self.assertEqual(resp.status_code, 403)
        self.pc.refresh_from_db()
        self.assertEqual(self.pc.status, "pending")

    def test_anonymous_can_still_submit_and_response_leaks_nothing(self):
        self.anon()
        resp = self.client.post(
            self.base,
            {
                "entity_name": "Temple",
                "content": "I remember",
                "contributor_email": "x@example.com",
                "contributor_phone": "123",
                "accepts_terms": True,
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual(find_keys(resp.json()), [])
        self.assertNotIn("x@example.com", resp.content.decode())

    def test_default_throttling_applies_to_every_action(self):
        factory = APIRequestFactory()
        for action in ("list", "retrieve", "review", "stats", "create"):
            view = PublicContributionViewSet()
            view.action = action
            view.request = factory.get("/")
            throttles = view.get_throttles()
            self.assertTrue(throttles, f"{action} has no throttle")
