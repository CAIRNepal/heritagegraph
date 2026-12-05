"""Record-level visibility (#94): policy, API authority, audit, backfill, importers.

A record is publicly visible only when its visibility is ``public`` AND its status
is published AND its access tier is public. ``restricted`` and ``private`` are
visible only to the owner and authorised reviewers/curators (temporary policy until
ownership and project/org membership are modelled). Only a reviewer can make a
record public; every change is audited.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.cidoc_data.test_record_visibility
"""

from __future__ import annotations

import json
import tempfile
from itertools import product
from pathlib import Path

from apps.cidoc_data.import_visibility import publish_imported_row
from apps.cidoc_data.list_visibility import published_metadata_q
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Location,
    VisibilityAuditEvent,
)
from apps.cidoc_data.publication_policy import (
    is_published_for_rdf,
    publication_blockers,
)
from apps.heritage_data.models import ReviewerRole
from django.contrib.auth import get_user_model
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient

User = get_user_model()

NEW_LOCATION = {
    "name": "Visibility Temple",
    "type": "temple",
    "current_status": "preserved",
}


def _user(username, **kwargs):
    return User.objects.create_user(
        username=username, email=f"{username}@example.com", password="x", **kwargs
    )


def _location(name, **kwargs):
    kwargs.setdefault("type", "temple")
    kwargs.setdefault("current_status", "preserved")
    return Location.objects.create(name=name, **kwargs)


class PolicyMatrixTests(TestCase):
    def test_only_public_published_public_tier_is_publishable(self):
        for vis, status, tier in product(
            ("private", "restricted", "public"),
            ("accepted", "pending_review", None),
            ("public", "restricted"),
        ):
            with self.subTest(visibility=vis, status=status, tier=tier):
                row = _location(
                    f"Row {vis} {status} {tier}",
                    visibility=vis,
                    status=status,
                    access_tier=tier,
                )
                expected = (
                    vis == "public"
                    and status in ("accepted", None)
                    and tier == "public"
                )
                self.assertEqual(is_published_for_rdf(row), expected)
                self.assertEqual(
                    Location.objects.filter(published_metadata_q(), pk=row.pk).exists(),
                    expected,
                    "list filter must agree with the RDF publication gate",
                )

    def test_blockers_and_the_publication_gate_never_disagree(self):
        """Public visibility publishes exactly when no other blocker remains."""
        for status, tier in product(
            ("accepted", "pending_review", None, "rejected"),
            ("public", "restricted", "sensitive_indigenous"),
        ):
            with self.subTest(status=status, tier=tier):
                row = _location(
                    f"Gate {status} {tier}",
                    visibility="public",
                    status=status,
                    access_tier=tier,
                )
                self.assertEqual(
                    is_published_for_rdf(row), not publication_blockers(row)
                )

    def test_a_record_without_an_identifying_name_is_blocked(self):
        nameless = _location("x", visibility="public", status="accepted")
        self.assertTrue(publication_blockers(nameless))
        self.assertFalse(is_published_for_rdf(nameless))

    def test_new_records_default_to_private(self):
        self.assertEqual(_location("Fresh").visibility, "private")


class VisibilityApiBase(TestCase):
    def setUp(self):
        self.anon = APIClient()
        self.owner = _user("contrib_a")
        self.other = _user("contrib_b")
        self.reviewer = _user("rev_user")
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.staff = _user("staff_user", is_staff=True)
        mk = lambda name, vis, **kw: _location(  # noqa: E731
            name, visibility=vis, contributor="contrib_a", status="accepted", **kw
        )
        self.public = mk("Public Temple", "public")
        self.private = mk("Private Temple", "private")
        self.restricted = mk("Restricted Temple", "restricted")

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def ids(self, client, **params):
        resp = client.get("/cidoc/locations/", params)
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        return {row["id"] for row in resp.json()["results"]}


class ReadAccessTests(VisibilityApiBase):
    def test_anonymous_sees_only_public(self):
        self.assertEqual(self.ids(self.anon), {self.public.id})
        self.assertEqual(self.ids(self.anon, status="accepted"), {self.public.id})
        for hidden in (self.private, self.restricted):
            self.assertEqual(
                self.anon.get(f"/cidoc/locations/{hidden.id}/").status_code, 404
            )

    def test_another_contributor_cannot_see_private_or_restricted(self):
        client = self.client_for(self.other)
        self.assertEqual(self.ids(client), {self.public.id})
        self.assertEqual(self.ids(client, status="accepted"), {self.public.id})
        self.assertEqual(
            client.get(f"/cidoc/locations/{self.private.id}/").status_code, 404
        )

    def test_null_contributor_private_row_is_never_matched_as_owned(self):
        # A missing username must not turn into `contributor IS NULL`.
        orphan = _location(
            "Orphan", visibility="private", status="accepted", contributor=None
        )
        self.assertNotIn(orphan.id, self.ids(self.anon, status="accepted"))
        self.assertEqual(
            self.anon.get(f"/cidoc/locations/{orphan.id}/").status_code, 404
        )

    def test_owner_sees_own_private_and_restricted(self):
        client = self.client_for(self.owner)
        self.assertEqual(
            self.ids(client, mine="1"),
            {self.public.id, self.private.id, self.restricted.id},
        )
        self.assertEqual(
            client.get(f"/cidoc/locations/{self.private.id}/").status_code, 200
        )

    def test_reviewer_and_staff_can_see_non_public_records(self):
        for user in (self.reviewer, self.staff):
            client = self.client_for(user)
            self.assertEqual(
                client.get(f"/cidoc/locations/{self.private.id}/").status_code, 200
            )
            self.assertEqual(
                self.ids(client, all="1"),
                {self.public.id, self.private.id, self.restricted.id},
            )


class CreateAuthorityTests(VisibilityApiBase):
    def _post(self, user, **extra):
        return self.client_for(user).post(
            "/cidoc/locations/", {**NEW_LOCATION, **extra}, format="json"
        )

    def test_new_contribution_is_private_and_audited(self):
        resp = self._post(self.owner)
        self.assertEqual(resp.status_code, 201, resp.content[:400])
        row = Location.objects.get(pk=resp.json()["id"])
        self.assertEqual(row.visibility, "private")
        event = VisibilityAuditEvent.objects.get(object_id=str(row.pk))
        self.assertEqual((event.old_visibility, event.new_visibility), ("", "private"))
        self.assertEqual(event.actor, self.owner)

    def test_owner_may_start_restricted_but_not_public(self):
        self.assertEqual(
            self._post(self.owner, visibility="restricted").status_code, 201
        )
        resp = self._post(self.owner, name="Wants Public", visibility="public")
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(Location.objects.filter(name="Wants Public").exists())

    def test_reviewer_may_create_public(self):
        resp = self._post(self.reviewer, name="Reviewer Public", visibility="public")
        self.assertEqual(resp.status_code, 201, resp.content[:400])
        self.assertEqual(
            Location.objects.get(name="Reviewer Public").visibility, "public"
        )

    def test_generic_edit_cannot_change_visibility(self):
        draft = _location(
            "Draft",
            visibility="private",
            status="pending_review",
            contributor="contrib_a",
        )
        resp = self.client_for(self.owner).patch(
            f"/cidoc/locations/{draft.id}/",
            {"description": "edited", "visibility": "public"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.content[:400])
        draft.refresh_from_db()
        self.assertEqual(draft.visibility, "private")


class SetVisibilityTests(VisibilityApiBase):
    def _set(self, user, record, value, **extra):
        client = self.anon if user is None else self.client_for(user)
        return client.post(
            f"/cidoc/locations/{record.id}/set-visibility/",
            {"visibility": value, **extra},
            format="json",
        )

    def test_owner_can_restrict_and_audit_is_written(self):
        resp = self._set(
            self.owner, self.private, "restricted", reason="sensitive site"
        )
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        self.private.refresh_from_db()
        self.assertEqual(self.private.visibility, "restricted")
        event = VisibilityAuditEvent.objects.get(object_id=str(self.private.pk))
        self.assertEqual(
            (event.old_visibility, event.new_visibility, event.reason, event.actor),
            ("private", "restricted", "sensitive site", self.owner),
        )

    def test_owner_cannot_make_public(self):
        resp = self._set(self.owner, self.private, "public")
        self.assertEqual(resp.status_code, 403)
        self.private.refresh_from_db()
        self.assertEqual(self.private.visibility, "private")
        self.assertFalse(VisibilityAuditEvent.objects.exists())

    def test_reviewer_can_make_public_and_confirming_clears_audit_flag(self):
        self.private.visibility_review_needed = True
        self.private.save(update_fields=["visibility_review_needed"])
        resp = self._set(self.reviewer, self.private, "public")
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        self.private.refresh_from_db()
        self.assertEqual(self.private.visibility, "public")
        self.assertFalse(self.private.visibility_review_needed)
        self.assertTrue(is_published_for_rdf(self.private))

    def test_publishing_is_refused_with_reasons_when_the_policy_blocks_it(self):
        draft = _location(
            "Pending",
            visibility="private",
            status="pending_review",
            contributor="contrib_a",
        )
        resp = self._set(self.reviewer, draft, "public")
        self.assertEqual(resp.status_code, 400, resp.content[:300])
        self.assertTrue(resp.json()["blockers"])
        draft.refresh_from_db()
        self.assertEqual(draft.visibility, "private")
        self.assertFalse(
            VisibilityAuditEvent.objects.exists(), "no publish was recorded"
        )
        self.assertEqual(
            self.anon.get(f"/cidoc/locations/{draft.id}/").status_code, 404
        )

    def test_publishing_is_refused_for_a_protected_access_tier(self):
        sacred = _location(
            "Sacred",
            visibility="private",
            status="accepted",
            access_tier="sensitive_indigenous",
            contributor="contrib_a",
        )
        resp = self._set(self.reviewer, sacred, "public")
        self.assertEqual(resp.status_code, 400)
        self.assertTrue(any("access tier" in b for b in resp.json()["blockers"]))

    def test_unpublishing_goes_through_the_same_audited_action(self):
        resp = self._set(
            self.reviewer, self.public, "private", reason="community request"
        )
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        self.public.refresh_from_db()
        self.assertFalse(is_published_for_rdf(self.public))
        event = VisibilityAuditEvent.objects.get(object_id=str(self.public.pk))
        self.assertEqual(
            (event.old_visibility, event.new_visibility, event.actor, event.reason),
            ("public", "private", self.reviewer, "community request"),
        )

    def test_strangers_and_anonymous_are_refused_without_leaking_existence(self):
        self.assertEqual(
            self._set(self.other, self.private, "restricted").status_code, 404
        )
        self.assertEqual(self._set(self.other, self.public, "private").status_code, 403)
        self.assertIn(
            self._set(None, self.private, "restricted").status_code, (401, 403)
        )
        self.private.refresh_from_db()
        self.assertEqual(self.private.visibility, "private")

    def test_unknown_value_is_rejected(self):
        self.assertEqual(
            self._set(self.owner, self.private, "everyone").status_code, 400
        )

    def test_reverting_to_private_withdraws_from_the_public_surface(self):
        self.assertEqual(self._set(self.owner, self.public, "private").status_code, 200)
        self.assertNotIn(self.public.id, self.ids(self.anon))


class AcceptDoesNotChangeVisibilityTests(VisibilityApiBase):
    """Accepting a contribution is not publishing, and never undoes a decision."""

    def _wrapper(self, row):
        from apps.heritage_data.models import CulturalEntity
        from django.contrib.contenttypes.models import ContentType

        return CulturalEntity.objects.get(
            cidoc_content_type=ContentType.objects.get_for_model(type(row)),
            cidoc_object_id=row.pk,
        )

    def _create(self, user, **extra):
        resp = self.client_for(user).post(
            "/cidoc/locations/",
            {**NEW_LOCATION, "source_citation": "Field note.", **extra},
            format="json",
        )
        self.assertEqual(resp.status_code, 201, resp.content[:400])
        return Location.objects.get(pk=resp.json()["id"])

    def test_accepting_keeps_a_private_record_private(self):
        row = self._create(self.owner)
        self._wrapper(row).accept_contribution(self.reviewer, "ok")
        row.refresh_from_db()
        self.assertEqual((row.status, row.visibility), ("accepted", "private"))
        self.assertFalse(is_published_for_rdf(row))

    def test_accepting_keeps_a_restricted_record_restricted(self):
        row = self._create(self.owner, visibility="restricted")
        self._wrapper(row).accept_contribution(self.reviewer, "ok")
        row.refresh_from_db()
        self.assertEqual((row.status, row.visibility), ("accepted", "restricted"))

    def test_review_workspace_tells_the_screen_how_to_publish_and_why_not(self):
        row = self._create(self.owner)
        wrapper = self._wrapper(row)
        url = f"/api/v1/data/api/review-workspace/{wrapper.entity_id}/"
        reviewer = self.client_for(self.reviewer)

        before = reviewer.get(url).json()["publication"]
        self.assertEqual(before["visibility"], "private")
        self.assertFalse(before["is_public"])
        self.assertTrue(before["blockers"], "an unaccepted record has blockers")

        wrapper.accept_contribution(self.reviewer, "ok")
        accepted = reviewer.get(url).json()["publication"]
        self.assertEqual(
            (accepted["visibility"], accepted["blockers"]), ("private", [])
        )

        # The advertised path is the audited authority, and it works.
        resp = reviewer.post(
            accepted["set_visibility_path"], {"visibility": "public"}, format="json"
        )
        self.assertEqual(resp.status_code, 200, resp.content[:300])
        after = reviewer.get(url).json()["publication"]
        self.assertTrue(after["is_public"])

    def test_a_stale_revision_cannot_republish_an_unpublished_record(self):
        # Created public by a reviewer, so the stored revision says "public".
        row = self._create(self.reviewer, visibility="public")
        wrapper = self._wrapper(row)
        self.assertEqual(wrapper.current_revision.data.get("visibility"), "public")
        reviewer = self.client_for(self.reviewer)
        reviewer.post(
            f"/cidoc/locations/{row.id}/set-visibility/",
            {"visibility": "private", "reason": "withdrawn"},
            format="json",
        )

        wrapper.accept_contribution(self.reviewer, "ok")

        row.refresh_from_db()
        self.assertEqual(row.visibility, "private")
        self.assertFalse(is_published_for_rdf(row))

    def test_a_stale_revision_cannot_unpublish_a_published_record(self):
        row = self._create(self.owner)  # revision snapshot says "private"
        wrapper = self._wrapper(row)
        wrapper.accept_contribution(self.reviewer, "ok")
        self.client_for(self.reviewer).post(
            f"/cidoc/locations/{row.id}/set-visibility/",
            {"visibility": "public"},
            format="json",
        )

        wrapper.refresh_from_db()
        wrapper.accept_contribution(self.reviewer, "re-confirm")

        row.refresh_from_db()
        self.assertEqual(row.visibility, "public")


class BackfillMigrationTests(TransactionTestCase):
    """Existing rows keep exactly today's public surface; everything else is private."""

    before = [("cidoc_data", "0025_field_sources")]
    after = [("cidoc_data", "0027_backfill_record_visibility")]

    def _migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def tearDown(self):
        self._migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())

    def test_backfill_preserves_the_public_surface_and_flags_it(self):
        old = self._migrate(self.before)
        OldLocation = old.get_model("cidoc_data", "Location")
        base = {"type": "temple", "current_status": "preserved"}
        rows = {
            "published": OldLocation.objects.create(
                name="Published", status="accepted", **base
            ),
            "legacy_null": OldLocation.objects.create(
                name="Legacy", status=None, **base
            ),
            "legacy_empty": OldLocation.objects.create(name="Empty", status="", **base),
            "pending": OldLocation.objects.create(
                name="Pending", status="pending_review", **base
            ),
            "rejected": OldLocation.objects.create(
                name="Rejected", status="rejected", **base
            ),
            "tiered": OldLocation.objects.create(
                name="Tiered",
                status="accepted",
                access_tier="sensitive_indigenous",
                **base,
            ),
        }
        pks = {key: row.pk for key, row in rows.items()}

        new = self._migrate(self.after)
        NewLocation = new.get_model("cidoc_data", "Location")
        got = {
            key: (r.visibility, r.visibility_review_needed)
            for key, r in ((k, NewLocation.objects.get(pk=pk)) for k, pk in pks.items())
        }
        self.assertEqual(
            got,
            {
                "published": ("public", True),
                "legacy_null": ("public", True),
                "legacy_empty": ("public", True),
                "pending": ("private", False),
                "rejected": ("private", False),
                "tiered": ("private", False),
            },
        )

    def test_backfill_is_reversible_without_touching_other_columns(self):
        old = self._migrate(self.before)
        OldLocation = old.get_model("cidoc_data", "Location")
        pk = OldLocation.objects.create(
            name="Kept", status="accepted", type="temple", current_status="preserved"
        ).pk
        self._migrate(self.after)
        old = self._migrate(self.before)
        kept = old.get_model("cidoc_data", "Location").objects.get(pk=pk)
        self.assertEqual((kept.name, kept.status), ("Kept", "accepted"))


class ImportVisibilityTests(TestCase):
    """Imports that intend public data say so explicitly, and never undo a human."""

    def _human_restricts(self, row):
        row.visibility = "restricted"
        row.save(update_fields=["visibility"])
        VisibilityAuditEvent.objects.create(
            model_label=row._meta.label,
            object_id=str(row.pk),
            old_visibility="public",
            new_visibility="restricted",
            actor=_user("curator"),
        )

    def test_helper_publishes_untouched_rows_and_audits_without_a_human_actor(self):
        row = _location("Imported", visibility="private", status="accepted")
        self.assertTrue(publish_imported_row(row, "some_import"))
        row.refresh_from_db()
        self.assertEqual(row.visibility, "public")
        event = VisibilityAuditEvent.objects.get(object_id=str(row.pk))
        self.assertIsNone(event.actor)
        self.assertEqual(event.actor_label, "some_import")

    def test_helper_leaves_a_human_decision_alone(self):
        row = _location("Curated", visibility="public", status="accepted")
        self._human_restricts(row)
        self.assertFalse(publish_imported_row(row, "some_import"))
        row.refresh_from_db()
        self.assertEqual(row.visibility, "restricted")

    def test_helper_does_not_count_pipeline_events_as_human_decisions(self):
        row = _location("Piped", visibility="private", status="accepted")
        VisibilityAuditEvent.objects.create(
            model_label=row._meta.label,
            object_id=str(row.pk),
            new_visibility="private",
            actor=None,
            actor_label="earlier_import",
        )
        self.assertTrue(publish_imported_row(row, "some_import"))

    @override_settings(RDF_SYNC_ENABLED=False)
    def test_wikidata_import_creates_public_rows_and_keeps_a_curators_restriction(self):
        from apps.cidoc_data.test_wikidata_import import SNAPSHOT
        from apps.cidoc_data.wikidata_import import run_import

        def run():
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
                json.dump(SNAPSHOT, fh)
            return run_import(Path(fh.name), seeds={})

        run()
        temple = ArchitecturalStructure.objects.get(name="Nyatapola Temple")
        self.assertEqual(temple.visibility, "public")
        self.assertTrue(is_published_for_rdf(temple))

        self._human_restricts(temple)
        run()
        temple.refresh_from_db()
        self.assertEqual(temple.visibility, "restricted")

    @override_settings(RDF_SYNC_ENABLED=False)
    def test_danam_import_creates_public_rows_and_keeps_a_curators_restriction(self):
        from apps.cidoc_data.danam_import.materialize import run_import

        hg = "https://cair-nepal.org/heritagegraph/"
        with tempfile.TemporaryDirectory() as tmp:
            nq = Path(tmp) / "sample.nq"
            nq.write_text(
                "\n".join(
                    [
                        f"<http://ex/a> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <{hg}ArchitecturalStructure> <http://ex/g> .",
                        '<http://ex/a> <http://www.w3.org/2000/01/rdf-schema#label> "Test Temple"@en <http://ex/g> .',
                        "",
                    ]
                ),
                encoding="utf-8",
            )
            run_import(nq, pass_name="structures", dry_run=False)
            temple = ArchitecturalStructure.objects.get(name="Test Temple")
            self.assertEqual(temple.visibility, "public")

            self._human_restricts(temple)
            run_import(nq, pass_name="structures", dry_run=False)
        temple.refresh_from_db()
        self.assertEqual(temple.visibility, "restricted")
