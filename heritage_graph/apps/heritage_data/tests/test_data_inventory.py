"""Issue #62: read-only inventory and legacy submission export.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.heritage_data.tests.test_data_inventory
"""

import io
import json
import tempfile
from pathlib import Path

from apps.heritage_data.models import (
    CulturalEntity,
    Moderation,
    Project,
    PublicContribution,
    Revision,
    Submission,
    SubmissionEditSuggestion,
)
from apps.heritage_data.services.data_inventory import (
    WriteAttempted,
    build_inventory,
    read_only_guard,
)
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection, transaction
from django.test import TestCase

User = get_user_model()


def _seed():
    user = User.objects.create_user("curator", password="x", is_staff=True)
    other = User.objects.create_user("other", password="x")
    root = CulturalEntity.objects.create(
        name="Root",
        description="d",
        category="monument",
        status="accepted",
        contributor=user,
    )
    child = CulturalEntity.objects.create(
        name="Child",
        description="d",
        category="monument",
        status="draft",
        contributor=other,
        parent_entity=root,
        root_entity=root,
        fork_depth=1,
    )
    Revision.objects.create(entity=root, data={"a": 1}, created_by=user)
    PublicContribution.objects.create(
        entity_name="Temple", content="x", status="pending"
    )
    PublicContribution.objects.create(
        entity_name="Temple2", content="y", status="pending"
    )
    PublicContribution.objects.create(
        entity_name="Temple3", content="z", status="approved"
    )
    sub = Submission.objects.create(
        title="Old",
        description="d",
        contributor=user,
        contribution_type="t",
        status="pending",
    )
    sub.title = "Old v2"
    sub.save()  # creates a SubmissionVersion
    Moderation.objects.create(submission=sub, moderator=user)
    SubmissionEditSuggestion.objects.create(
        submission=sub, suggested_by=other, title="s", description="s"
    )
    Project.objects.create(slug="p1", title="P1", owner=user, state="draft")
    Project.objects.create(slug="p2", title="P2", owner=user, state="merged")
    return user, root, child, sub


def _all_counts():
    from django.apps import apps

    return {
        m._meta.db_table: m._base_manager.count()
        for m in apps.get_models(include_auto_created=True)
        if not m._meta.proxy
    }


class InventoryTests(TestCase):
    def setUp(self):
        _seed()

    def test_counts_on_seeded_fixture(self):
        inv = build_inventory()
        self.assertEqual(inv["legacy"]["rows"]["Submission"], 1)
        self.assertEqual(inv["legacy"]["rows"]["SubmissionVersion"], 1)
        self.assertEqual(inv["legacy"]["rows"]["Moderation"], 1)
        self.assertEqual(inv["legacy"]["rows"]["SubmissionEditSuggestion"], 1)
        self.assertEqual(
            inv["public_contributions_by_status"], {"approved": 1, "pending": 2}
        )
        self.assertEqual(
            inv["cultural_entities_by_status"], {"accepted": 1, "draft": 1}
        )
        self.assertEqual(inv["revisions"]["total"], 1)
        self.assertEqual(inv["revisions"]["entities_without_revision"], 1)
        self.assertEqual(inv["projects_by_state"], {"draft": 1, "merged": 1})
        self.assertEqual(inv["forks"]["entities_with_parent"], 1)
        self.assertEqual(inv["users"]["total"], 2)
        self.assertEqual(inv["users"]["staff"], 1)
        self.assertEqual(inv["tables"]["cultural_entities"], 2)
        self.assertEqual(
            inv["null_or_blank"]["cultural_entities"]["null_contributor"], 0
        )

    def test_command_json_is_valid(self):
        out = io.StringIO()
        call_command("data_inventory", "--json", stdout=out)
        self.assertEqual(json.loads(out.getvalue())["tables"]["cultural_entities"], 2)

    def test_command_text_flags_sections(self):
        out = io.StringIO()
        call_command("data_inventory", stdout=out)
        text = out.getvalue()
        self.assertIn("Legacy submission data", text)
        self.assertIn("PublicContribution", text)

    def test_inventory_issues_no_write_statements(self):
        statements = []

        def spy(execute, sql, params, many, context):
            statements.append(str(sql).lstrip().upper())
            return execute(sql, params, many, context)

        with connection.execute_wrapper(spy):
            call_command("data_inventory", "--json", stdout=io.StringIO())
        self.assertTrue(statements)
        writes = [
            s
            for s in statements
            if s.startswith(
                ("INSERT", "UPDATE", "DELETE", "REPLACE", "DROP", "ALTER", "CREATE")
            )
        ]
        self.assertEqual(writes, [])

    def test_inventory_leaves_all_row_counts_unchanged(self):
        before = _all_counts()
        call_command("data_inventory", stdout=io.StringIO())
        self.assertEqual(before, _all_counts())

    def test_guard_blocks_writes(self):
        with read_only_guard(), self.assertRaises(WriteAttempted):
            with transaction.atomic():
                User.objects.create_user("nope", password="x")
        self.assertFalse(User.objects.filter(username="nope").exists())


class ExportTests(TestCase):
    def setUp(self):
        _seed()
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.out = Path(self._tmp.name) / "archive"

    def _export(self):
        call_command(
            "export_legacy_submissions",
            "export",
            "--output-dir",
            str(self.out),
            stdout=io.StringIO(),
        )

    def test_manifest_counts_match_files_and_db(self):
        before = _all_counts()
        self._export()
        manifest = json.loads((self.out / "manifest.json").read_text())
        self.assertEqual(manifest["tables"]["heritage_data_submission"]["rows"], 1)
        self.assertEqual(
            manifest["tables"]["heritage_data_submissionversion"]["rows"], 1
        )
        self.assertEqual(len(manifest["checksum_sha256"]), 64)
        for info in manifest["tables"].values():
            lines = (self.out / info["file"]).read_text().splitlines()
            self.assertEqual(len(lines), info["rows"])
            for line in lines:
                json.loads(line)
        self.assertEqual(before, _all_counts())
        out = io.StringIO()
        call_command(
            "export_legacy_submissions",
            "verify",
            "--output-dir",
            str(self.out),
            stdout=out,
        )
        self.assertIn("Verification OK", out.getvalue())

    def test_verify_detects_count_mismatch(self):
        self._export()
        Submission.objects.create(
            title="late",
            description="d",
            contributor=User.objects.first(),
            contribution_type="t",
        )
        with self.assertRaises(CommandError) as ctx:
            call_command(
                "export_legacy_submissions",
                "verify",
                "--output-dir",
                str(self.out),
                stdout=io.StringIO(),
            )
        self.assertIn("live DB has 2 rows", str(ctx.exception))

    def test_verify_detects_tampered_file(self):
        self._export()
        path = self.out / "heritage_data_submission.jsonl"
        path.write_text(path.read_text() + "\n{}\n")
        with self.assertRaises(CommandError):
            call_command(
                "export_legacy_submissions",
                "verify",
                "--output-dir",
                str(self.out),
                stdout=io.StringIO(),
            )

    def test_refuses_output_inside_repo(self):
        inside = Path(__file__).resolve().parent / "_should_not_exist"
        with self.assertRaises(CommandError):
            call_command(
                "export_legacy_submissions",
                "export",
                "--output-dir",
                str(inside),
                stdout=io.StringIO(),
            )
        self.assertFalse(inside.exists())

    def test_refuses_overwrite(self):
        self._export()
        with self.assertRaises(CommandError):
            self._export()
