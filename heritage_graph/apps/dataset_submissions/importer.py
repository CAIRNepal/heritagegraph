"""Import an approved submission into its own named graph (never the public graph)."""

from __future__ import annotations

import logging

from django.conf import settings
from django.db import transaction
from rdflib import Graph, Literal, URIRef
from rdflib.namespace import DCTERMS, PROV, RDF, XSD

from apps.graph.kg_engine.engine import without_private_triples
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.store import KnowledgeGraphStore

from . import storage
from .catalog_sync import sync_catalog
from .exceptions import ImportFailure
from .models import DatasetSubmission, DatasetSubmissionEvent
from .models import SubmissionStatus as S
from .transitions import transition

logger = logging.getLogger(__name__)

DEFAULT_GRAPH_NAMESPACE = "https://cair-nepal.org/heritagegraph/graph/submission/"
HG = "https://cair-nepal.org/heritagegraph/"

# Note on the event that marks one background import attempt (APPROVED -> APPROVED).
IMPORT_ATTEMPT_NOTE = "Background import started"


def graph_iri_for(submission: DatasetSubmission) -> str:
    base = getattr(settings, "DATASET_GRAPH_NAMESPACE", DEFAULT_GRAPH_NAMESPACE)
    return f"{base}{submission.id}"


def provenance_graph_iri(submission: DatasetSubmission) -> str:
    return GraphPartition.PROVENANCE.uri(suffix=f"submission-{submission.id}")


def contributor_iri(submission: DatasetSubmission) -> str:
    return f"{HG}resource/agent/user-{submission.contributor_id}"


def _count(store: KnowledgeGraphStore, graph_iri: str) -> int:
    rows = store.select(f"SELECT (COUNT(*) AS ?c) WHERE {{ GRAPH <{graph_iri}> {{ ?s ?p ?o }} }}")
    if not rows:
        raise ImportFailure("Could not read the triple count back from the store.")
    return int(rows[0]["c"])


def _replace(store: KnowledgeGraphStore, graph_iri: str, graph: Graph) -> None:
    """Replace a named graph's contents (clear, then insert) or raise."""
    if not store.clear_named_graph(graph_iri):
        raise ImportFailure(f"Could not clear named graph {graph_iri}.")
    body = graph.serialize(format="nt")
    if isinstance(body, bytes):
        body = body.decode("utf-8")
    if not store.insert_ntriples(body, graph_uri=graph_iri):
        raise ImportFailure(f"The store rejected the insert into {graph_iri}.")


def load_original(submission: DatasetSubmission) -> int:
    """Load the original file into the submission's named graph (replace).

    Private records and withheld claims are left out of the graph; the stored
    file is not changed. Returns the verified triple count; raises
    ``ImportFailure`` on any problem, including a file whose count differs from
    the one stored at validation.
    """
    data = storage.read_original(submission.storage_key)
    if storage.sha256_hex(data) != submission.sha256:
        raise ImportFailure("The stored original no longer matches its recorded SHA-256.")
    graph = Graph().parse(data=data, format="turtle")
    if len(graph) != submission.triple_count:
        raise ImportFailure(
            f"The file has {len(graph)} triples but {submission.triple_count} were validated."
        )
    graph = without_private_triples(graph)
    iri = graph_iri_for(submission)
    store = KnowledgeGraphStore()
    _replace(store, iri, graph)
    actual = _count(store, iri)
    if actual != len(graph):
        raise ImportFailure(f"Graph has {actual} triples but {len(graph)} were loaded.")
    return actual


def _approval_time(submission: DatasetSubmission):
    event = (
        DatasetSubmissionEvent.objects.filter(submission=submission, to_status=S.APPROVED)
        .exclude(from_status=S.APPROVED)  # background attempts are not approvals
        .order_by("-created_at")
        .first()
    )
    return event.created_at


def write_provenance(submission: DatasetSubmission) -> None:
    """Minimal provenance about the import, in the provenance partition."""
    subject = URIRef(graph_iri_for(submission))
    g = Graph()
    g.add((subject, RDF.type, PROV.Entity))
    g.add((subject, DCTERMS.title, Literal(submission.title)))
    # Opaque contributor IRI: no email or username leaks into the graph.
    g.add((subject, PROV.wasAttributedTo, URIRef(contributor_iri(submission))))
    g.add((subject, DCTERMS.publisher, Literal(submission.institution)))
    g.add((subject, DCTERMS.license, URIRef(submission.licence)))
    g.add((subject, DCTERMS.identifier, Literal(str(submission.id))))
    g.add((subject, URIRef(HG + "sha256"), Literal(submission.sha256)))
    g.add(
        (
            subject,
            PROV.generatedAtTime,
            Literal(_approval_time(submission).isoformat(), datatype=XSD.dateTime),
        )
    )
    _replace(KnowledgeGraphStore(), provenance_graph_iri(submission), g)


def import_locked(pk, *, skip_locked: bool = False) -> DatasetSubmission | None:
    """Import submission ``pk`` if it is still APPROVED, holding its row lock.

    Every import goes through here, so two processes never import the same
    submission at once: the second one waits for the lock (or, with
    ``skip_locked``, gives up) and then sees the new status. Returns None when
    there was nothing to import. The database drops the lock if the process dies.
    """
    with transaction.atomic():
        submission = (
            DatasetSubmission.objects.select_for_update(skip_locked=skip_locked)
            .filter(pk=pk)
            .first()
        )
        if submission is None or submission.status != S.APPROVED:
            return None
        return import_submission(submission)


def import_submission(submission: DatasetSubmission) -> DatasetSubmission:
    """APPROVED -> IMPORTED, or IMPORT_FAILED with the error in the event note.

    Never raises for import problems; the caller inspects the final status.
    Call it through ``import_locked``.
    """
    try:
        with transaction.atomic():
            load_original(submission)
            write_provenance(submission)
            sync_catalog(submission)  # hook for ticket #161
            return transition(
                submission, S.IMPORTED, None, "Imported", graph_iri=graph_iri_for(submission)
            )
    except Exception as exc:  # noqa: BLE001 - every failure is recorded, then retryable
        logger.exception("Import of dataset submission %s failed", submission.id)
        message = str(exc) or exc.__class__.__name__
        return transition(submission, S.IMPORT_FAILED, None, f"Import failed: {message}")
