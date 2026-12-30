"""Taking a published dataset out of the public record, and the requests to do it."""

from __future__ import annotations

import logging

from django.db import transaction
from django.utils import timezone

from apps.cidoc_data.models import HeritageAssertion
from apps.cidoc_data.publication_policy import is_published_for_rdf
from apps.graph.kg_engine.store import KnowledgeGraphStore

from .catalog_sync import (
    DATASET_MARKER,
    attribute_edge,
    ensure_data_source,
)
from .exceptions import TransitionConflict
from .importer import graph_iri_for, provenance_graph_iri
from .models import (
    DatasetAssertionSupport,
    DatasetWithdrawalRequest,
    WithdrawalStatus,
)

logger = logging.getLogger(__name__)

WITHDRAWN_ROW_STATUS = "draft"  # withheld by publication_policy; curators can re-publish
WITHDRAWN_EDGE_STATUS = "superseded"


class GraphDropFailed(Exception):
    pass


def _created_rows(submission):
    """Rows this submission created and is still the source of (others: leave alone)."""
    pid = graph_iri_for(submission)
    for record in submission.created_rows.select_related("content_type"):
        model = record.content_type.model_class()
        row = model.objects.filter(pk=record.object_id).select_related("source").first()
        if row is None or row.source is None or row.source.pid != pid:
            continue  # gone, or since taken over by another dataset
        yield row


def plan(submission) -> dict:
    """What unpublishing would touch. Changes nothing.

    ``kept_edges`` are links another dataset also states: they stay, under it.
    """
    edges = list(
        HeritageAssertion.objects.filter(
            contributed_by=f"dataset:{submission.id}",
            reconciliation_status="accepted",
        )
    )
    kept = {
        edge.pk
        for edge in edges
        if _other_supports(edge, submission).exists()
    }
    return {
        "graphs": [graph_iri_for(submission), provenance_graph_iri(submission)],
        "rows": [r for r in _created_rows(submission) if is_published_for_rdf(r)],
        "edges": [e for e in edges if e.pk not in kept],
        "kept_edges": [e for e in edges if e.pk in kept],
    }


def _other_supports(edge, submission):
    return edge.dataset_supports.filter(withdrawn_at__isnull=True).exclude(
        submission=submission
    )


def _hand_over(edge, submission) -> None:
    """Attribute a link to the next dataset that states it."""
    other = _other_supports(edge, submission).select_related("submission")[0].submission
    attribute_edge(
        edge, f"{DATASET_MARKER}{other.id}", other, ensure_data_source(other)
    )
    edge.save()


def unpublish(submission) -> dict:
    """Drop the dataset's graphs, withdraw its rows and edges. Safe to run twice.

    The submission, its file and its events are untouched.
    """
    found = plan(submission)
    store = KnowledgeGraphStore()
    for graph in found["graphs"]:
        if not store.update(f"DROP SILENT GRAPH <{graph}>"):
            raise GraphDropFailed(f"The store could not drop graph {graph}.")
    with transaction.atomic():
        for row in found["rows"]:
            row.status = WITHDRAWN_ROW_STATUS
            row.save()  # post_save removes the entity from graph/public
        for edge in found["edges"]:
            edge.reconciliation_status = WITHDRAWN_EDGE_STATUS
            edge.save()
            DatasetAssertionSupport.objects.update_or_create(
                submission=submission,
                assertion=edge,
                defaults={"retired_assertion": True},
            )
        for edge in found["kept_edges"]:
            _hand_over(edge, submission)
        DatasetAssertionSupport.objects.filter(
            submission=submission, withdrawn_at__isnull=True
        ).update(withdrawn_at=timezone.now())
    logger.warning(
        "Unpublished dataset submission %s: %d rows, %d assertions, graphs dropped",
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
