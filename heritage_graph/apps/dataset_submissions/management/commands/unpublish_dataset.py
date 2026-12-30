"""Unpublish an imported dataset submission (ticket #163).

Contributors ask through a withdrawal request; this is the operator's direct route.

    python manage.py unpublish_dataset <submission_uuid> --dry-run
    python manage.py unpublish_dataset <submission_uuid> --yes

Drops the submission's named graph and provenance graph, takes this dataset's
statements off the catalog rows it supports (``DatasetRowSupport``; a row it
created that no other dataset states leaves the published state), and withdraws
the relation assertions it contributed. The
submission, its file and its events are untouched. Safe to run twice.
"""

from __future__ import annotations

import uuid

from django.core.management.base import BaseCommand, CommandError

from ... import withdrawal
from ...models import DatasetSubmission
from ...models import SubmissionStatus as S


class Command(BaseCommand):
    help = "Unpublish an imported dataset: drop its graphs, withdraw its rows and edges."

    def add_arguments(self, parser):
        parser.add_argument("submission_id")
        parser.add_argument("--dry-run", action="store_true", help="Print what would happen.")
        parser.add_argument("--yes", action="store_true", help="Confirm the real run.")

    def handle(self, *args, submission_id, dry_run, yes, **options):
        try:
            submission = DatasetSubmission.objects.get(pk=uuid.UUID(submission_id))
        except (ValueError, DatasetSubmission.DoesNotExist) as exc:
            raise CommandError(f"No dataset submission {submission_id}.") from exc
        if submission.status != S.IMPORTED:
            raise CommandError(
                f"Submission is {submission.status}; only IMPORTED can be unpublished."
            )
        if not dry_run and not yes:
            raise CommandError("Refusing to unpublish without --yes (or use --dry-run).")

        found = withdrawal.plan(submission)
        verb = "[dry run] Would" if dry_run else "Will"
        for g in found["graphs"]:
            self.stdout.write(f"{verb} drop graph {g}")
        for r in found["rows"]:
            self.stdout.write(f"{verb} unpublish {type(r).__name__} {r.pk}: {r.name}")
        if found["kept_rows"]:
            self.stdout.write(
                f"{len(found['kept_rows'])} catalog rows stay: another dataset states them "
                "or they were a curator's own."
            )
        if found["kept_edges"]:
            self.stdout.write(
                f"{len(found['kept_edges'])} assertions stay: another dataset states them."
            )
        if dry_run:
            self.stdout.write(
                f"[dry run] {len(found['rows'])} catalog rows, {len(found['edges'])} assertions."
            )
            return

        try:
            done = withdrawal.unpublish(submission)
        except withdrawal.GraphDropFailed as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(
            f"Done: {len(done['rows'])} catalog rows unpublished, "
            f"{len(done['edges'])} assertions withdrawn."
        )
