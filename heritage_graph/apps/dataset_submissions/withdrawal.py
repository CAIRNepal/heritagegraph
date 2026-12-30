"""Taking a published dataset out of the public record, and the requests to do it."""

from __future__ import annotations

import logging

from django.db import transaction
from django.utils import timezone

from apps.cidoc_data.models import HeritageAssertion
from apps.cidoc_data.publication_policy import is_published_for_rdf
from apps.graph import open_data
from apps.graph.kg_engine.store import KnowledgeGraphStore
from apps.search import versioning
from apps.search.signals import batched_reindex

from . import row_support
from .catalog_sync import (
    DATASET_MARKER,
    attribute_edge,
    ensure_data_source,
)
from .exceptions import TransitionConflict
from .importer import graph_iri_for, provenance_graph_iri
from .models import (
    DatasetAssertionSupport,
    DatasetSubmission,
    DatasetWithdrawalRequest,
    WithdrawalStatus,
)

logger = logging.getLogger(__name__)

WITHDRAWN_EDGE_STATUS = "superseded"


class GraphDropFailed(Exception):
    pass


def plan(submission) -> dict:
    """What unpublishing would touch. Changes nothing.

    ``rows`` leave the public catalog. ``kept_rows`` stay: another dataset states
    them, they were a curator's own, or a curator has since given them another
    source (``re_sourced``). ``no_original`` are curator rows matched before
    their text was kept: only the dataset's source comes off them.
    ``kept_edges`` are links another dataset also states.
    """
    return _plan(submission)[0]


def _plan(submission):
    edges = list(
        HeritageAssertion.objects.filter(
            contributed_by=f"dataset:{submission.id}",
            reconciliation_status="accepted",
        )
    )
    kept = set(
        DatasetAssertionSupport.objects.filter(assertion__in=edges, withdrawn_at__isnull=True)
        .exclude(submission=submission)
        .values_list("assertion_id", flat=True)
    )
    found, book = row_support.rows_of(submission)
    by_action: dict[str, list] = {}
    for row, _others, _state, action in found:
        by_action.setdefault(action, []).append(row)
    return (
        {
            "graphs": [graph_iri_for(submission), provenance_graph_iri(submission)],
            "rows": [
                r for r in by_action.get(row_support.UNPUBLISH, []) if is_published_for_rdf(r)
            ],
            "kept_rows": [
                r
                for action, rows in by_action.items()
                if action != row_support.UNPUBLISH
                for r in rows
            ],
            "re_sourced": by_action.get(row_support.RESOURCED, []),
            "no_original": by_action.get(row_support.NO_ORIGINAL, []),
            "edges": [e for e in edges if e.pk not in kept],
            "kept_edges": [e for e in edges if e.pk in kept],
        },
        (found, book),
    )


def _hand_over(edge, submission) -> None:
    """Attribute a link to the next dataset that states it."""
    support = edge.dataset_supports.filter(withdrawn_at__isnull=True).exclude(submission=submission)[0]
    other = DatasetSubmission.objects.defer("validation_report").get(pk=support.submission_id)
    attribute_edge(
        edge, f"{DATASET_MARKER}{other.id}", other, ensure_data_source(other)
    )
    edge.save()


def _retire(edges, submission) -> None:
    for edge in edges:
        edge.reconciliation_status = WITHDRAWN_EDGE_STATUS
        edge.save()
    supports = DatasetAssertionSupport.objects.filter(submission=submission, assertion__in=edges)
    known = set(supports.values_list("assertion_id", flat=True))
    supports.update(retired_assertion=True, updated_at=timezone.now())
    DatasetAssertionSupport.objects.bulk_create(
        [
            DatasetAssertionSupport(submission=submission, assertion=e, retired_assertion=True)
            for e in edges
            if e.pk not in known
        ],
        batch_size=500,
    )


def unpublish(submission) -> dict:
    """Withdraw the dataset's rows and edges, then drop its graphs. Safe to run twice.

    The submission, its file and its events are untouched. The graphs and the
    cached public snapshot go only once the database changes are committed; a
    store that cannot be written is refused before anything changes, and one that
    fails later is named in ``drop_failed``.
    """
    store = KnowledgeGraphStore()
    if not store.update("DROP SILENT GRAPH <urn:heritagegraph:probe>"):
        raise GraphDropFailed("The graph store cannot be written.")
    with transaction.atomic(), batched_reindex():
        # First to run after commit: cached results must not show withdrawn names.
        transaction.on_commit(versioning.bump)
        found, (rows, book) = _plan(submission)
        row_support.withdraw(submission, rows, book)
        _retire(found["edges"], submission)
        for edge in found["kept_edges"]:
            _hand_over(edge, submission)
        DatasetAssertionSupport.objects.filter(
            submission=submission, withdrawn_at__isnull=True
        ).update(withdrawn_at=timezone.now())
        found["drop_failed"] = []

        def drop() -> None:
            for graph in found["graphs"]:
                if not store.update(f"DROP SILENT GRAPH <{graph}>"):
                    logger.error(
                        "Graph %s was not dropped; run unpublish_dataset %s --yes again",
                        graph,
                        submission.id,
                    )
                    found["drop_failed"].append(graph)
            open_data.discard_snapshot()

        transaction.on_commit(drop)
    logger.warning(
        "Unpublished dataset submission %s: %d rows, %d assertions",
        submission.id,
        len(found["rows"]),
        len(found["edges"]),
    )
    return found


def decide(request_id, *, moderator, approve: bool, note: str) -> DatasetWithdrawalRequest:
    """Approve (unpublishes) or refuse a pending request. The row lock stops two decisions."""
    with transaction.atomic():
        found = (
            DatasetWithdrawalRequest.objects.select_for_update()
            .select_related("submission")
            .get(pk=request_id)
        )
        if found.status != WithdrawalStatus.PENDING:
            raise TransitionConflict(
                f"This request was already {found.status}.", details={"status": found.status}
            )
        if approve:
            unpublish(found.submission)
        found.status = WithdrawalStatus.APPROVED if approve else WithdrawalStatus.REFUSED
        found.decided_by = moderator
        found.decided_at = timezone.now()
        found.decision_note = note
        found.save()
    return found
