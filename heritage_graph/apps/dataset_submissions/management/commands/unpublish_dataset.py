"""Unpublish an imported dataset submission (ticket #163, ops only, no HTTP endpoint).

    python manage.py unpublish_dataset <submission_uuid> --dry-run
    python manage.py unpublish_dataset <submission_uuid> --yes

Drops the submission's named graph and provenance graph, takes the catalog rows
that this submission CREATED (tracked in ``DatasetCreatedRow``) out of the
published state, and withdraws the relation assertions it contributed. The
submission, its file and its events are untouched. Safe to run twice.
"""

from __future__ import annotations

import logging
import uuid

from apps.cidoc_data.models import HeritageAssertion
from apps.cidoc_data.publication_policy import is_published_for_rdf
from apps.graph.kg_engine.store import KnowledgeGraphStore
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from ...importer import graph_iri_for, provenance_graph_iri
from ...models import DatasetSubmission
from ...models import SubmissionStatus as S

logger = logging.getLogger(__name__)

WITHDRAWN_ROW_STATUS = "draft"  # withheld by publication_policy; curators can re-publish
WITHDRAWN_EDGE_STATUS = "superseded"


def _created_rows(submission):
    """Rows this submission created and is still the source of (others: leave alone)."""
    pid = graph_iri_for(submission)
    for record in submission.created_rows.select_related("content_type"):
        model = record.content_type.model_class()
        row = model.objects.filter(pk=record.object_id).select_related("source").first()
        if row is None or row.source is None or row.source.pid != pid:
            continue  # gone, or since taken over by another dataset
        yield row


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

        graphs = [graph_iri_for(submission), provenance_graph_iri(submission)]
        rows = [r for r in _created_rows(submission) if is_published_for_rdf(r)]
        edges = list(
            HeritageAssertion.objects.filter(
                contributed_by=f"dataset:{submission.id}", reconciliation_status="accepted"
            )
        )
        verb = "[dry run] Would" if dry_run else "Will"
        for g in graphs:
            self.stdout.write(f"{verb} drop graph {g}")
        for r in rows:
            self.stdout.write(f"{verb} unpublish {type(r).__name__} {r.pk}: {r.name}")
        if dry_run:
            self.stdout.write(f"[dry run] {len(rows)} catalog rows, {len(edges)} assertions.")
            return

        store = KnowledgeGraphStore()
        for g in graphs:
            if not store.update(f"DROP SILENT GRAPH <{g}>"):
                raise CommandError(f"The store could not drop graph {g}.")
        with transaction.atomic():
            for r in rows:
                r.status = WITHDRAWN_ROW_STATUS
                r.save()  # post_save removes the entity from graph/public
            for e in edges:
                e.reconciliation_status = WITHDRAWN_EDGE_STATUS
                e.save()
        # No status in the transition table fits, so the audit trail is the ops log.
        logger.warning(
            "Unpublished dataset submission %s: %d rows, %d assertions, graphs dropped",
            submission.id,
            len(rows),
            len(edges),
        )
        self.stdout.write(
            f"Done: {len(rows)} catalog rows unpublished, {len(edges)} assertions withdrawn."
        )
