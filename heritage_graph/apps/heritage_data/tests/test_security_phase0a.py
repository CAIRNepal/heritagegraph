"""Phase 0A security containment: memberships, forks, read scoping, PII.

Companion file: ``test_security_phase0a_review.py`` (self-approval, merge
requests, public contributions).
"""

import json
import tempfile

from apps.heritage_data.models import (
    Activity,
    ActivityLog,
    Comments,
    CulturalEntity,
    Fork,
    Project,
    ProjectEntity,
    ProjectMembership,
    ReviewDecision,
    ReviewerRole,
    Revision,
    UserProfile,
)
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework.test import APITestCase

User = get_user_model()
DATA = "/api/v1/data/api"
CLEAN = "/api/v1/data"
_TMP = tempfile.mkdtemp(prefix="hg_phase0a_")

SENSITIVE = ("email", "phone", "contributor_email", "contributor_phone")


def find_keys(obj, names=SENSITIVE):
    """Every occurrence of a sensitive key anywhere in a JSON document."""
    found = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in names:
                found.append(k)
            found.extend(find_keys(v, names))
    elif isinstance(obj, list):
        for item in obj:
            found.extend(find_keys(item, names))
    return found


def rows(resp):
    body = resp.json()
    return body["results"] if isinstance(body, dict) and "results" in body else body


class Phase0ABase(APITestCase):
    def setUp(self):
        def mk(name):
            return User.objects.create_user(
                username=name, email=f"{name}@example.com", password="pw"
            )

        self.owner = mk("owner")
        self.editor = mk("editor")
        self.viewer = mk("viewer")
        self.outsider = mk("outsider")
        self.contributor = mk("contributor")
        self.reviewer = mk("reviewer")
        self.reviewer2 = mk("reviewer2")
        self.staff = mk("staffer")
        self.staff.is_staff = True
        self.staff.save()
        for r in (self.reviewer, self.reviewer2):
            ReviewerRole.objects.create(user=r, role="community_reviewer")

    def as_(self, user):
        self.client.force_authenticate(user=user)

    def anon(self):
        self.client.force_authenticate(user=None)

    def make_project(self, visibility=Project.VISIBILITY_PRIVATE, slug="proj"):
        project = Project.objects.create(
            slug=slug, title="P", owner=self.owner, visibility=visibility
        )
        mems = {}
        for user, role in (
            (self.owner, ProjectMembership.ROLE_OWNER),
            (self.editor, ProjectMembership.ROLE_EDITOR),
            (self.viewer, ProjectMembership.ROLE_VIEWER),
        ):
            mems[user.username] = ProjectMembership.objects.create(
                project=project, user=user, role=role, invited_by=self.owner
            )
        return project, mems

    def make_entity(self, contributor=None, status_="accepted", name="Entity"):
        entity = CulturalEntity.objects.create(
            name=name,
            description="d",
            category="monument",
            status=status_,
            contributor=contributor or self.contributor,
        )
        rev = Revision.objects.create(
            entity=entity,
            data={"name": name},
            revision_number=1,
            created_by=entity.contributor,
        )
        entity.current_revision = rev
        if status_ == "accepted":
            entity.accepted_revision = rev
        entity.save()
        return entity


class ProjectMembershipEscalationTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        self.project, self.mems = self.make_project()
        self.base = f"{CLEAN}/projects/{self.project.slug}/memberships/"

    def _patch(self, user, membership, body):
        self.as_(user)
        return self.client.patch(f"{self.base}{membership.pk}/", body, format="json")

    def test_editor_cannot_promote_themselves(self):
        resp = self._patch(self.editor, self.mems["editor"], {"role": "owner"})
        self.assertIn(resp.status_code, (400, 403), resp.content)
        self.mems["editor"].refresh_from_db()
        self.assertEqual(self.mems["editor"].role, ProjectMembership.ROLE_EDITOR)

    def test_editor_cannot_escalate_with_the_full_payload(self):
        # The shape the unfixed endpoint actually accepted: user_id present.
        for role in ("owner", "domain_expert"):
            resp = self._patch(
                self.editor,
                self.mems["editor"],
                {"role": role, "user_id": str(self.editor.pk)},
            )
            self.assertIn(resp.status_code, (400, 403), (role, resp.content))
        self.mems["editor"].refresh_from_db()
        self.assertEqual(self.mems["editor"].role, ProjectMembership.ROLE_EDITOR)

    def test_viewer_cannot_promote_themselves(self):
        resp = self._patch(self.viewer, self.mems["viewer"], {"role": "editor"})
        self.assertEqual(resp.status_code, 403, resp.content)
        self.mems["viewer"].refresh_from_db()
        self.assertEqual(self.mems["viewer"].role, ProjectMembership.ROLE_VIEWER)

    def test_editor_cannot_change_someone_elses_role(self):
        resp = self._patch(self.editor, self.mems["viewer"], {"role": "editor"})
        self.assertEqual(resp.status_code, 403, resp.content)
        self.mems["viewer"].refresh_from_db()
        self.assertEqual(self.mems["viewer"].role, ProjectMembership.ROLE_VIEWER)

    def test_editor_cannot_demote_the_owner(self):
        resp = self._patch(self.editor, self.mems["owner"], {"role": "viewer"})
        self.assertEqual(resp.status_code, 403, resp.content)
        self.mems["owner"].refresh_from_db()
        self.assertEqual(self.mems["owner"].role, ProjectMembership.ROLE_OWNER)

    def test_editor_and_viewer_cannot_add_members(self):
        for user in (self.editor, self.viewer):
            self.as_(user)
            resp = self.client.post(
                self.base,
                {"user_id": str(self.outsider.pk), "role": "editor"},
                format="json",
            )
            self.assertEqual(resp.status_code, 403, (user.username, resp.content))
        self.assertFalse(
            ProjectMembership.objects.filter(
                project=self.project, user=self.outsider
            ).exists()
        )

    def test_editor_cannot_remove_a_member(self):
        self.as_(self.editor)
        resp = self.client.delete(f"{self.base}{self.mems['viewer'].pk}/")
        self.assertEqual(resp.status_code, 403, resp.content)
        self.assertTrue(
            ProjectMembership.objects.filter(pk=self.mems["viewer"].pk).exists()
        )

    def test_outsider_and_anonymous_cannot_touch_memberships(self):
        resp = self._patch(self.outsider, self.mems["viewer"], {"role": "editor"})
        self.assertEqual(resp.status_code, 403, resp.content)
        self.anon()
        resp = self.client.patch(
            f"{self.base}{self.mems['viewer'].pk}/", {"role": "editor"}, format="json"
        )
        self.assertIn(resp.status_code, (401, 403))
        self.mems["viewer"].refresh_from_db()
        self.assertEqual(self.mems["viewer"].role, ProjectMembership.ROLE_VIEWER)

    def test_owner_can_change_a_members_role(self):
        resp = self._patch(self.owner, self.mems["viewer"], {"role": "editor"})
        self.assertEqual(resp.status_code, 200, resp.content)
        self.mems["viewer"].refresh_from_db()
        self.assertEqual(self.mems["viewer"].role, ProjectMembership.ROLE_EDITOR)

    def test_owner_can_add_and_remove_members(self):
        self.as_(self.owner)
        resp = self.client.post(
            self.base,
            {"user_id": str(self.outsider.pk), "role": "viewer"},
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        membership = ProjectMembership.objects.get(
            project=self.project, user=self.outsider
        )
        self.assertEqual(membership.role, ProjectMembership.ROLE_VIEWER)
        resp = self.client.delete(f"{self.base}{membership.pk}/")
        self.assertEqual(resp.status_code, 204, resp.content)

    def test_owner_cannot_change_own_role(self):
        resp = self._patch(self.owner, self.mems["owner"], {"role": "viewer"})
        self.assertIn(resp.status_code, (400, 403), resp.content)
        self.mems["owner"].refresh_from_db()
        self.assertEqual(self.mems["owner"].role, ProjectMembership.ROLE_OWNER)

    def test_role_owner_cannot_be_granted_through_the_api(self):
        self.as_(self.owner)
        resp = self.client.post(
            self.base,
            {"user_id": str(self.outsider.pk), "role": "owner"},
            format="json",
        )
        self.assertEqual(resp.status_code, 400, resp.content)
        resp = self._patch(self.owner, self.mems["viewer"], {"role": "owner"})
        self.assertEqual(resp.status_code, 400, resp.content)
        self.mems["viewer"].refresh_from_db()
        self.assertEqual(self.mems["viewer"].role, ProjectMembership.ROLE_VIEWER)

    def test_membership_user_cannot_be_reassigned(self):
        self._patch(self.owner, self.mems["viewer"], {"user_id": str(self.outsider.pk)})
        self.mems["viewer"].refresh_from_db()
        self.assertEqual(self.mems["viewer"].user_id, self.viewer.pk)

    def test_membership_project_cannot_be_reassigned(self):
        other = Project.objects.create(slug="other", title="O", owner=self.owner)
        self._patch(self.owner, self.mems["viewer"], {"project": str(other.pk)})
        self.mems["viewer"].refresh_from_db()
        self.assertEqual(self.mems["viewer"].project_id, self.project.pk)

    def test_owner_membership_cannot_be_removed(self):
        self.as_(self.owner)
        resp = self.client.delete(f"{self.base}{self.mems['owner'].pk}/")
        self.assertIn(resp.status_code, (400, 403), resp.content)
        self.assertTrue(
            ProjectMembership.objects.filter(pk=self.mems["owner"].pk).exists()
        )

    def test_staff_can_manage_members(self):
        resp = self._patch(self.staff, self.mems["viewer"], {"role": "editor"})
        self.assertEqual(resp.status_code, 200, resp.content)


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class ForkWorkflowTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        self.parent = self.make_entity(self.contributor, "accepted", "Parent")
        self.fork_author = self.owner  # an ordinary user who forks
        self.forked = self.make_entity(self.fork_author, "pending_revision", "Forked")
        self.forked.parent_entity = self.parent
        self.forked.root_entity = self.parent
        self.forked.fork_depth = 1
        self.forked.save()
        self.fork = Fork.objects.create(
            original_entity=self.parent,
            forked_entity=self.forked,
            forked_by=self.fork_author,
            reason="fix",
        )

    def _post(self, user, action, body=None):
        self.as_(user)
        return self.client.post(
            f"{DATA}/forks/{self.fork.pk}/{action}/", body or {}, format="json"
        )

    def test_non_reviewer_cannot_promote_merge_or_reject(self):
        for action in ("promote", "merge", "reject"):
            resp = self._post(self.outsider, action, {"reason": "x"})
            self.assertEqual(resp.status_code, 403, (action, resp.content))
        self.fork.refresh_from_db()
        self.assertEqual(self.fork.fork_status, "active")

    def test_fork_author_cannot_promote_merge_or_reject_own_fork(self):
        ReviewerRole.objects.create(user=self.fork_author, role="expert_curator")
        for action in ("promote", "merge", "reject"):
            resp = self._post(self.fork_author, action, {"reason": "x"})
            self.assertEqual(resp.status_code, 403, (action, resp.content))
        self.fork.refresh_from_db()
        self.forked.refresh_from_db()
        self.parent.refresh_from_db()
        self.assertEqual(self.fork.fork_status, "active")
        self.assertEqual(self.forked.status, "pending_revision")
        self.assertEqual(self.parent.status, "accepted")

    def test_promote_goes_through_accept_transitions(self):
        # A superseded record cannot be accepted: the accept path refuses it,
        # the old direct status write published it anyway.
        self.forked.status = "superseded"
        self.forked.save()
        resp = self._post(self.reviewer, "promote")
        self.assertIn(resp.status_code, (400, 409), resp.content)
        self.forked.refresh_from_db()
        self.parent.refresh_from_db()
        self.fork.refresh_from_db()
        self.assertEqual(self.forked.status, "superseded")
        self.assertEqual(self.parent.status, "accepted")
        self.assertEqual(self.fork.fork_status, "active")

    def test_promote_refuses_when_parent_cannot_be_superseded(self):
        self.parent.status = "rejected"
        self.parent.save()
        resp = self._post(self.reviewer, "promote")
        self.assertIn(resp.status_code, (400, 409), resp.content)
        self.forked.refresh_from_db()
        self.assertEqual(self.forked.status, "pending_revision")

    def test_promote_then_second_promote_is_rejected(self):
        resp = self._post(self.reviewer, "promote")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.forked.refresh_from_db()
        self.parent.refresh_from_db()
        self.fork.refresh_from_db()
        self.assertEqual(self.forked.status, "accepted")
        self.assertEqual(self.parent.status, "superseded")
        self.assertEqual(self.fork.fork_status, "promoted")
        self.assertEqual(self.fork.merged_by_id, self.reviewer.pk)
        again = self._post(self.reviewer2, "promote")
        self.assertIn(again.status_code, (400, 409), again.content)
        self.assertEqual(
            Activity.objects.filter(
                entity=self.forked, activity_type="accepted"
            ).count(),
            1,
        )

    def test_merge_does_not_publish_the_fork_and_stages_parent_revision(self):
        resp = self._post(self.reviewer, "merge")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.forked.refresh_from_db()
        self.parent.refresh_from_db()
        self.fork.refresh_from_db()
        # "merged" is canonically a published status; the unreviewed fork must
        # not be published by a merge.
        self.assertNotEqual(self.forked.status, "merged")
        self.assertNotEqual(self.forked.status, "accepted")
        # Parent change is staged for the normal review, not applied.
        self.assertEqual(self.parent.status, "pending_revision")
        self.assertEqual(self.parent.revisions.count(), 2)
        self.assertEqual(self.parent.accepted_revision.revision_number, 1)
        self.assertEqual(self.fork.fork_status, "merged")
        again = self._post(self.reviewer2, "merge")
        self.assertIn(again.status_code, (400, 409), again.content)
        self.assertEqual(self.parent.revisions.count(), 2)

    def test_merge_refused_when_parent_is_superseded(self):
        self.parent.status = "superseded"
        self.parent.save()
        resp = self._post(self.reviewer, "merge")
        self.assertIn(resp.status_code, (400, 409), resp.content)
        self.assertEqual(self.parent.revisions.count(), 1)

    def test_reject_uses_the_guarded_transition(self):
        self.forked.status = "superseded"
        self.forked.save()
        resp = self._post(self.reviewer, "reject", {"reason": "no"})
        self.assertIn(resp.status_code, (400, 409), resp.content)
        self.forked.refresh_from_db()
        self.assertEqual(self.forked.status, "superseded")

    def test_reject_pending_fork_works_for_a_reviewer(self):
        resp = self._post(self.reviewer, "reject", {"reason": "no"})
        self.assertEqual(resp.status_code, 200, resp.content)
        self.forked.refresh_from_db()
        self.fork.refresh_from_db()
        self.assertEqual(self.forked.status, "rejected")
        self.assertEqual(self.fork.fork_status, "rejected")

    def test_promoting_a_sensitive_fork_needs_two_reviewers(self):
        self.client.force_authenticate(user=self.contributor)
        resp = self.client.post(
            "/api/v1/cidoc/caste_groups/",
            {"name": "Caste", "source_citation": "Field notes, 2026."},
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        caste = CulturalEntity.objects.get(entity_id=resp.json()["cultural_entity_id"])
        CulturalEntity.objects.filter(pk=caste.pk).update(status="accepted")
        self.as_(self.outsider)
        fresp = self.client.post(
            f"{DATA}/forks/",
            {"entity_id": str(caste.entity_id), "reason": "r"},
            format="json",
        )
        self.assertEqual(fresp.status_code, 201, fresp.content)
        fork = Fork.objects.get(pk=fresp.json()["id"])
        self.as_(self.reviewer)
        resp = self.client.post(f"{DATA}/forks/{fork.pk}/promote/", {}, format="json")
        self.assertEqual(resp.status_code, 409, resp.content)
        fork.refresh_from_db()
        fork.forked_entity.refresh_from_db()
        caste.refresh_from_db()
        self.assertEqual(fork.fork_status, "active")
        self.assertNotEqual(fork.forked_entity.status, "accepted")
        self.assertEqual(caste.status, "accepted")


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class ReadScopingTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        self.accepted = self.make_entity(self.contributor, "accepted", "Public one")
        self.pending = self.make_entity(
            self.contributor, "pending_review", "Pending one"
        )
        self.draft = self.make_entity(self.contributor, "draft", "Draft one")
        for e in (self.accepted, self.pending):
            Activity.objects.create(
                entity=e, user=self.contributor, activity_type="submitted", comment="c"
            )
        Revision.objects.create(
            entity=self.pending,
            data={"name": "v2"},
            revision_number=2,
            created_by=self.contributor,
        )

    def _ids(self, resp, key="entity_id"):
        return {str(r[key]) for r in rows(resp)}

    # --- revisions ------------------------------------------------------
    def test_revisions_hidden_from_anonymous_and_outsiders(self):
        pending_rev = self.pending.revisions.first()
        for who in (None, self.outsider):
            self.client.force_authenticate(user=who)
            resp = self.client.get(f"{DATA}/revisions/")
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(len(rows(resp)), 1, who)  # only the accepted revision
            one = self.client.get(f"{DATA}/revisions/{pending_rev.pk}/")
            self.assertEqual(one.status_code, 404, who)
            hist = self.client.get(f"{DATA}/revisions/{pending_rev.pk}/entity_history/")
            self.assertEqual(hist.status_code, 404, who)

    def test_revisions_visible_to_owner_reviewer_and_staff(self):
        for who in (self.contributor, self.reviewer, self.staff):
            self.as_(who)
            resp = self.client.get(
                f"{DATA}/revisions/", {"entity": str(self.pending.pk)}
            )
            self.assertEqual(len(rows(resp)), 2, who.username)

    def test_revision_diff_is_scoped(self):
        url = f"{DATA}/entities/{self.pending.pk}/diff/"
        for who in (None, self.outsider):
            self.client.force_authenticate(user=who)
            resp = self.client.get(url, {"from": 1, "to": 2})
            self.assertEqual(resp.status_code, 404, who)
        for who in (self.contributor, self.reviewer, self.staff):
            self.as_(who)
            resp = self.client.get(url, {"from": 1, "to": 2})
            self.assertEqual(resp.status_code, 200, who.username)
        self.anon()
        resp = self.client.get(
            f"{DATA}/entities/{self.accepted.pk}/diff/", {"from": 1, "to": 1}
        )
        self.assertEqual(resp.status_code, 200)

    # --- contribution queue --------------------------------------------
    def test_queue_requires_authentication(self):
        self.anon()
        for path in ("contribution-queue/", "contribution-queue/queue-counts/"):
            resp = self.client.get(f"{CLEAN}/{path}")
            self.assertIn(resp.status_code, (401, 403), path)
        resp = self.client.get(f"{CLEAN}/contribution-queue/{self.pending.pk}/")
        self.assertIn(resp.status_code, (401, 403))

    def test_queue_only_shows_a_non_reviewer_their_own_work(self):
        self.as_(self.outsider)
        resp = self.client.get(f"{CLEAN}/contribution-queue/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(rows(resp), [])
        self.assertEqual(
            self.client.get(
                f"{CLEAN}/contribution-queue/{self.pending.pk}/"
            ).status_code,
            404,
        )
        counts = self.client.get(f"{CLEAN}/contribution-queue/queue-counts/").json()
        self.assertEqual(counts["all"], 0)
        self.as_(self.contributor)
        self.assertEqual(
            self._ids(self.client.get(f"{CLEAN}/contribution-queue/")),
            {str(self.pending.pk)},
        )

    def test_queue_shows_reviewers_and_staff_everything_pending(self):
        for who in (self.reviewer, self.staff):
            self.as_(who)
            resp = self.client.get(f"{CLEAN}/contribution-queue/")
            self.assertEqual(self._ids(resp), {str(self.pending.pk)}, who.username)

    # --- activities -----------------------------------------------------
    def test_activities_are_scoped_to_visible_entities(self):
        self.anon()
        resp = self.client.get(f"{DATA}/activities/")
        self.assertEqual({a["entity_id"] for a in rows(resp)}, {str(self.accepted.pk)})
        # A signed-in non-staff user without ?username= sees only their own.
        self.as_(self.outsider)
        self.assertEqual(rows(self.client.get(f"{DATA}/activities/")), [])
        for who in (None, self.outsider):
            self.client.force_authenticate(user=who)
            named = self.client.get(
                f"{DATA}/activities/", {"username": self.contributor.username}
            )
            self.assertEqual(
                {a["entity_id"] for a in rows(named)}, {str(self.accepted.pk)}, who
            )
        self.as_(self.staff)
        self.assertEqual(len(rows(self.client.get(f"{DATA}/activities/"))), 2)

    def test_activity_log_requires_auth_and_is_per_user(self):
        ActivityLog.objects.create(user=self.contributor, action="add", description="a")
        ActivityLog.objects.create(user=self.outsider, action="add", description="b")
        self.anon()
        self.assertIn(
            self.client.get(f"{CLEAN}/activity-logs/").status_code, (401, 403)
        )
        self.as_(self.outsider)
        resp = self.client.get(f"{CLEAN}/activity-logs/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual([r["description"] for r in rows(resp)], ["b"])
        self.as_(self.staff)
        self.assertEqual(len(rows(self.client.get(f"{CLEAN}/activity-logs/"))), 2)

    # --- entity retrieve -------------------------------------------------
    def test_entity_detail_status_scoping(self):
        def get(entity):
            return self.client.get(
                f"{CLEAN}/cultural-entities/{entity.pk}/"
            ).status_code

        for who in (None, self.outsider):
            self.client.force_authenticate(user=who)
            self.assertEqual(get(self.accepted), 200)
            for hidden in (self.pending, self.draft):
                self.assertEqual(get(hidden), 404, (who, hidden.status))
        self.as_(self.contributor)
        self.assertEqual(get(self.pending), 200)
        self.assertEqual(get(self.draft), 200)
        self.as_(self.reviewer)
        self.assertEqual(get(self.pending), 200)
        self.assertEqual(get(self.draft), 404)
        self.as_(self.staff)
        self.assertEqual(get(self.draft), 200)

    def test_entity_subresources_are_scoped(self):
        self.anon()
        base = f"{CLEAN}/cultural-entities"
        self.assertEqual(
            self.client.get(f"{base}/{self.pending.pk}/lineage/").status_code, 404
        )
        self.assertEqual(
            self.client.get(f"{base}/{self.pending.pk}/child-forks/").status_code, 404
        )
        self.assertEqual(
            self.client.get(
                f"{base}/{self.accepted.pk}/fork-diff/{self.pending.pk}/"
            ).status_code,
            404,
        )
        self.assertIn(
            self.client.get(
                f"{CLEAN}/forks/", {"entity_id": str(self.pending.pk)}
            ).status_code,
            (401, 403),
        )
        self.as_(self.outsider)
        self.assertEqual(
            self.client.get(
                f"{CLEAN}/forks/", {"entity_id": str(self.pending.pk)}
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                f"{CLEAN}/forks/", {"entity_id": str(self.pending.pk)}, format="json"
            ).status_code,
            404,
        )

    def test_review_decisions_profile_only_lists_visible_entities(self):
        for e in (self.accepted, self.pending):
            ReviewDecision.objects.create(
                entity=e, reviewer=self.reviewer, verdict="escalate", feedback="x"
            )
        self.anon()
        params = {"reviewer": str(self.reviewer.pk)}
        resp = self.client.get(f"{CLEAN}/review-decisions-profile/", params)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual({r["entity_id"] for r in rows(resp)}, {str(self.accepted.pk)})
        self.as_(self.staff)
        resp = self.client.get(f"{CLEAN}/review-decisions-profile/", params)
        self.assertEqual(len(rows(resp)), 2)

    def test_entity_comments_follow_entity_visibility(self):
        Comments.objects.create(
            user=self.contributor, submission=self.pending, comment="secret"
        )
        Comments.objects.create(
            user=self.contributor, submission=self.accepted, comment="open"
        )
        self.anon()
        resp = self.client.get(f"{DATA}/entities/{self.pending.pk}/comments/")
        self.assertEqual(rows(resp), [])
        resp = self.client.get(f"{DATA}/entities/{self.accepted.pk}/comments/")
        self.assertEqual([c["comment"] for c in rows(resp)], ["open"])
        self.as_(self.outsider)
        resp = self.client.post(
            f"{DATA}/entities/{self.pending.pk}/comments/",
            {"comment": "hi"},
            format="json",
        )
        self.assertEqual(resp.status_code, 404, resp.content)
        self.assertEqual(Comments.objects.filter(submission=self.pending).count(), 1)
        self.as_(self.contributor)
        resp = self.client.get(f"{DATA}/entities/{self.pending.pk}/comments/")
        self.assertEqual([c["comment"] for c in rows(resp)], ["secret"])

    def test_flat_comments_list_is_scoped_and_filters_by_person(self):
        """GET /comments/ used to list every comment on the site and ignored user_id."""
        Comments.objects.create(
            user=self.contributor, submission=self.pending, comment="secret"
        )
        Comments.objects.create(
            user=self.contributor, submission=self.accepted, comment="open"
        )
        Comments.objects.create(
            user=self.reviewer, submission=self.accepted, comment="theirs"
        )
        flat = f"{CLEAN}/comments/"

        self.anon()
        self.assertEqual(
            sorted(c["comment"] for c in rows(self.client.get(flat))), ["open", "theirs"]
        )
        mine = rows(self.client.get(flat, {"user_id": str(self.contributor.pk)}))
        self.assertEqual([c["comment"] for c in mine], ["open"])  # secret stays hidden
        by_name = rows(self.client.get(flat, {"username": "reviewer"}))
        self.assertEqual([c["comment"] for c in by_name], ["theirs"])

        self.as_(self.contributor)
        mine = rows(self.client.get(flat, {"user_id": str(self.contributor.pk)}))
        self.assertEqual(sorted(c["comment"] for c in mine), ["open", "secret"])

        # A malformed id is an empty list, not a 500.
        resp = self.client.get(flat, {"user_id": "not-a-uuid"})
        self.assertEqual((resp.status_code, rows(resp)), (200, []))
        # The legacy submission filter used a field that does not exist.
        resp = self.client.get(flat, {"submission_id": str(self.accepted.pk)})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(rows(resp)), 2)


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class PrivateProjectVisibilityTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        self.project, _ = self.make_project()
        self.entity = self.make_entity(self.contributor, "accepted", "In private")
        ProjectEntity.objects.create(
            project=self.project, entity=self.entity, added_by=self.owner
        )
        self.public_entity = self.make_entity(self.contributor, "accepted", "Open")

    def test_entity_of_private_project_is_hidden_from_non_members(self):
        rev = self.entity.revisions.first()
        for who in (None, self.outsider, self.reviewer):
            self.client.force_authenticate(user=who)
            detail = self.client.get(f"{CLEAN}/cultural-entities/{self.entity.pk}/")
            self.assertEqual(detail.status_code, 404, who)
            listing = self.client.get(f"{CLEAN}/cultural-entities/")
            ids = {r["entity_id"] for r in rows(listing)}
            self.assertNotIn(str(self.entity.pk), ids, who)
            self.assertIn(str(self.public_entity.pk), ids, who)
            revs = self.client.get(
                f"{DATA}/revisions/", {"entity": str(self.entity.pk)}
            )
            self.assertEqual(rows(revs), [], who)
            self.assertEqual(
                self.client.get(f"{DATA}/revisions/{rev.pk}/").status_code, 404, who
            )

    def test_entity_of_private_project_is_visible_to_members_and_staff(self):
        for who in (self.owner, self.editor, self.viewer, self.staff):
            self.as_(who)
            detail = self.client.get(f"{CLEAN}/cultural-entities/{self.entity.pk}/")
            self.assertEqual(detail.status_code, 200, who.username)
            revs = self.client.get(
                f"{DATA}/revisions/", {"entity": str(self.entity.pk)}
            )
            self.assertEqual(len(rows(revs)), 1, who.username)

    def test_entity_in_public_project_stays_public(self):
        pub, _ = self.make_project(Project.VISIBILITY_PUBLIC, slug="pub")
        ent = self.make_entity(self.contributor, "accepted", "Linked public")
        ProjectEntity.objects.create(project=pub, entity=ent, added_by=self.owner)
        self.anon()
        self.assertEqual(
            self.client.get(f"{CLEAN}/cultural-entities/{ent.pk}/").status_code, 200
        )

    def test_project_sub_resources_require_membership(self):
        for path in ("entities/", "assets/", "comments/", "memberships/"):
            for who in (None, self.outsider):
                self.client.force_authenticate(user=who)
                resp = self.client.get(f"{CLEAN}/projects/{self.project.slug}/{path}")
                self.assertIn(resp.status_code, (401, 403), (path, who))
        for who in (self.viewer, self.editor, self.owner):
            self.as_(who)
            resp = self.client.get(f"{CLEAN}/projects/{self.project.slug}/entities/")
            self.assertEqual(resp.status_code, 200)

    def test_assertion_history_checks_membership(self):
        url = f"{CLEAN}/project-assertion-history/"
        self.anon()
        self.assertIn(
            self.client.get(url, {"project_slug": self.project.slug}).status_code,
            (401, 403),
        )
        self.as_(self.outsider)
        self.assertEqual(
            self.client.get(url, {"project_slug": self.project.slug}).status_code, 403
        )
        for who in (self.viewer, self.editor, self.owner, self.staff):
            self.as_(who)
            resp = self.client.get(url, {"project_slug": self.project.slug})
            self.assertEqual(resp.status_code, 200, (who.username, resp.content))
            self.assertEqual(resp.json()["count"], 0)


@override_settings(OXIGRAPH_STORE_PATH=_TMP, RDF_SYNC_ENABLED=False)
class PiiExposureTests(Phase0ABase):
    def setUp(self):
        super().setUp()
        self.accepted = self.make_entity(self.contributor, "accepted", "Public one")
        self.pending = self.make_entity(
            self.contributor, "pending_review", "Pending one"
        )
        Activity.objects.create(
            entity=self.accepted, user=self.contributor, activity_type="submitted"
        )
        Revision.objects.create(
            entity=self.accepted,
            data={"name": "v2"},
            revision_number=2,
            created_by=self.contributor,
        )
        self.profile, _ = UserProfile.objects.get_or_create(user=self.contributor)
        self.profile.email = "contributor@example.com"
        self.profile.save()

    def _assert_clean(self, resp, label):
        self.assertEqual(resp.status_code, 200, (label, resp.content))
        self.assertEqual(find_keys(resp.json()), [], label)
        self.assertNotIn("contributor@example.com", json.dumps(resp.json()), label)

    def test_nested_user_output_has_no_email(self):
        urls = [
            (f"{DATA}/revisions/", None),
            (f"{CLEAN}/cultural-entities/", None),
            (f"{CLEAN}/cultural-entities/{self.accepted.pk}/", None),
            (f"{DATA}/activities/", None),
            (f"{DATA}/entities/{self.accepted.pk}/diff/", {"from": 1, "to": 2}),
        ]
        for who in (None, self.outsider, self.reviewer):
            self.client.force_authenticate(user=who)
            for url, params in urls:
                self._assert_clean(self.client.get(url, params), (who, url))

    def test_queue_has_no_email_for_reviewers(self):
        self.as_(self.reviewer)
        resp = self.client.get(f"{CLEAN}/contribution-queue/")
        self.assertEqual(len(rows(resp)), 1)
        self._assert_clean(resp, "queue")

    def test_public_profile_hides_email_but_owner_and_staff_see_it(self):
        url = f"{CLEAN}/user/{self.profile.slug}/"
        by_name = f"{CLEAN}/user/by-username/{self.contributor.username}/"
        for who in (None, self.outsider, self.reviewer):
            self.client.force_authenticate(user=who)
            for u in (url, by_name):
                self._assert_clean(self.client.get(u), (who, u))
        self.as_(self.contributor)
        self.assertEqual(
            self.client.get(url).json()["email"], "contributor@example.com"
        )
        self.assertEqual(
            self.client.get(f"{CLEAN}/user/me/").json()["email"],
            "contributor@example.com",
        )
        self.as_(self.staff)
        self.assertEqual(
            self.client.get(url).json()["email"], "contributor@example.com"
        )

    def test_profile_score_is_read_only(self):
        self.profile.score = 7
        self.profile.save()
        self.as_(self.contributor)
        resp = self.client.post(
            f"{CLEAN}/user/{self.profile.slug}/",
            {"score": 100, "biography": "hello"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.score, 7)
        self.assertEqual(self.profile.biography, "hello")
