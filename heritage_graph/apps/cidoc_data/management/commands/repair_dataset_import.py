"""Finish a dataset import that stopped after its commit.

    python manage.py repair_dataset_import <submission_uuid> [--dry-run]

An import commits its rows and claims, then projects them to the graph and
indexes them for search. A process stopped in between (a restart, a timeout, out
of memory) leaves published rows that the graph and search do not have. This
runs both again for the rows the submission is the source of. Each is read as it
is now, so a record withdrawn since is taken out, not put back. Safe to run
again, and while the site is in use.
"""

from __future__ import annotations

import uuid

from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.models import HeritageAssertion, Location
from apps.cidoc_data.rdf_publish import resource_uri_for_instance
from apps.cidoc_data.rdf_signals import _project_entity_now, rdf_sync_enabled
from apps.dataset_submissions.importer import graph_iri_for
from apps.dataset_submissions.models import DatasetSubmission, SubmissionStatus
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.store import KnowledgeGraphStore
from apps.search import indexing, versioning
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q

#: Rows locked, written and checked together.
BATCH = 100


class Command(BaseCommand):
    help = "Project and index the records of an imported dataset again."

    def add_arguments(self, parser):
        parser.add_argument("submission_id")
        parser.add_argument(
            "--dry-run", action="store_true", help="Count, write nothing."
        )

    def handle(self, *args, submission_id, dry_run, **options):
        try:
            submission = DatasetSubmission.objects.get(pk=uuid.UUID(submission_id))
        except (ValueError, DatasetSubmission.DoesNotExist) as exc:
            raise CommandError(f"No dataset submission {submission_id}.") from exc
        if submission.status != SubmissionStatus.IMPORTED:
            raise CommandError(
                f"Submission is {submission.status}; only IMPORTED can be repaired."
            )
        graph = rdf_sync_enabled()
        if not graph:
            self.stdout.write("Graph projection is off: repairing search only.")

        pid = graph_iri_for(submission)
        unprojected = 0
        for kind in cat.KINDS:
            pks = list(
                kind.model.objects.filter(source__pid=pid)
                .order_by("pk")
                .values_list("pk", flat=True)
            )
            if not pks:
                continue
            self.stdout.write(f"{kind.key}: {len(pks)} records")
            if dry_run:
                continue
            for start in range(0, len(pks), BATCH):
                chunk = pks[start : start + BATCH]
                indexing.index_records(
                    kind, list(kind.model.objects.filter(pk__in=chunk))
                )
                self._reindex_places(kind, chunk)
                if graph:
                    unprojected += self._project(kind, chunk)
        if dry_run:
            return
        versioning.bump()
        if unprojected:
            raise CommandError(
                f"{unprojected} published records are still not in the graph. "
                "Check that the graph store is up, then run this again."
            )
        self.stdout.write("Done.")

    def _reindex_places(self, kind, pks) -> None:
        """A place's listing depends on the structures there."""
        if "has_current_location" not in {f.name for f in kind.model._meta.fields}:
            return
        places = Location.objects.filter(
            pk__in=kind.model.objects.filter(pk__in=pks).values("has_current_location")
        )
        indexing.index_records(cat.KIND_BY_KEY["location"], list(places))

    def _project(self, kind, pks) -> int:
        """Project a batch; returns how many published rows the graph lacks.

        The rows and their claims stay locked while they are written, so a
        withdrawal waits and then removes what was written, never the reverse.
        """
        ct = cat._content_type(kind.model)
        with transaction.atomic():
            rows = list(kind.model.objects.select_for_update().filter(pk__in=pks))
            # Read to lock them: projecting a row also writes its claims.
            list(
                HeritageAssertion.objects.select_for_update()
                .filter(
                    Q(content_type=ct, object_id__in=pks)
                    | Q(object_content_type=ct, object_object_id__in=pks)
                )
                .values_list("pk", flat=True)
            )
            for row in rows:
                _project_entity_now(row)
            live = set(
                cat.published(kind).filter(pk__in=pks).values_list("pk", flat=True)
            )
            return self._missing([row for row in rows if row.pk in live])

    def _missing(self, rows) -> int:
        """How many of ``rows`` have no type in the public graph."""
        uris = {resource_uri_for_instance(row) for row in rows}
        if not uris:
            return 0
        values = " ".join(f"<{uri}>" for uri in uris)
        found = KnowledgeGraphStore().select(
            f"SELECT DISTINCT ?s WHERE {{ VALUES ?s {{ {values} }} "
            f"GRAPH <{GraphPartition.PUBLIC.uri()}> {{ ?s a ?type }} }}"
        )
        return len(uris - {row["s"] for row in found})
