"""Unpublish an imported dataset submission (ticket #163).

Contributors ask through a withdrawal request; this is the operator's direct route.

    python manage.py unpublish_dataset <submission_uuid> --dry-run
    python manage.py unpublish_dataset <submission_uuid> --yes

Takes this dataset's
statements off the catalog rows it supports (``DatasetRowSupport``; a row it
created that no other dataset states leaves the published state), and withdraws
the relation assertions it contributed, then drops its named and provenance
graphs. Records are counted by kind; ``--names`` also lists them. The
submission, its file and its events are untouched. Safe to run twice.
"""

from __future__ import annotations

import uuid
from collections import Counter

from apps.cidoc_data.publication_policy import is_private_model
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
        parser.add_argument(
            "--names", action="store_true", help="Also print each record's id and name."
        )

    def _list(self, heading, rows, names):
        """``rows`` as counts by kind; a private record is never named."""
        if not rows:
            return
        counts = Counter(type(r).__name__ for r in rows)
        self.stdout.write(f"{heading}: " + ", ".join(f"{k}: {n}" for k, n in sorted(counts.items())))
        for r in rows if names else ():
            if not is_private_model(r):
                self.stdout.write(f"  {type(r).__name__} {r.pk}: {r.name}")

    def handle(self, *args, submission_id, dry_run, yes, names, **options):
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
        self._list(f"{verb} unpublish", found["rows"], names)
        if found["kept_rows"]:
            self.stdout.write(
                f"{len(found['kept_rows'])} catalog rows stay: another dataset states them "
                "or they were a curator's own."
            )
        self._list(
            "Warning: left public, a curator gave them another source", found["re_sourced"], names
        )
        self._list(
            "No earlier text is kept for these curator records; only the source is removed",
            found["no_original"],
            names,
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
        if done["drop_failed"]:
            raise CommandError(
                "The records are withdrawn but the store could not drop "
                f"{', '.join(done['drop_failed'])}. Run the same command again."
            )
        self.stdout.write(
            f"Done: {len(done['rows'])} catalog rows unpublished, "
            f"{len(done['edges'])} assertions withdrawn."
        )
