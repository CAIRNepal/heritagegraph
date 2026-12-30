"""Synchronous validation pipeline run at upload.

Each step is a function ``step(ctx)`` that mutates ``ctx.report`` and may set
``ctx.stop = True``. Later tickets append steps to ``STEPS`` (SHACL,
namespace, existing subjects, catalog preview) and fill the reserved report
keys; the report shape is stable.
"""

from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass, field
from pathlib import Path

from apps.cidoc_data.publication_policy import private_file_subjects
from apps.graph.kg_engine.engine import without_private_triples
from django.conf import settings
from django.utils import timezone
from rdflib import BNode, Graph, URIRef
from rdflib.namespace import RDF, SH

from .exceptions import ValidationTimeout
from .turtle import count_graph, parse_turtle

logger = logging.getLogger(__name__)

_SHAPES_DIR = Path(__file__).resolve().parents[3] / "ontology" / "shapes"
# Deliberately not apps.graph.rdf_publish.default_shapes_path(): that depends
# on settings.BASE_DIR, which differs between base.py and development.py.
ONTOLOGY_SHAPES_PATH = _SHAPES_DIR / "generated-heritagegraph-minimal-shacl.ttl"
PROFILE_SHAPES_PATH = _SHAPES_DIR / "dataset-profile-shacl.ttl"

# Characters never allowed in a subject IRI (whitespace, controls, and the
# RFC 3987 "unwise" set).
_BAD_IRI_CHARS = re.compile(r'[\s\x00-\x1f\x7f<>"{}|\\^`]')


@dataclass
class ValidationContext:
    data: bytes
    graph: Graph | None = None
    report: dict = field(default_factory=dict)
    stop: bool = False
    own_graph: str | None = None  # the submission's own graph: never an existing hit
    deadline: float | None = None  # time.monotonic() value; checked between steps
    budget: float | None = None  # seconds; None = DATASET_PARSE_TIMEOUT_SECONDS


def new_report() -> dict:
    return {
        "conforms": False,
        "parse": {"ok": False, "error": None, "line": None},
        "counts": {"triples": 0, "subjects": 0},
        "shacl": {"violations": []},
        "namespace_errors": [],
        "existing_subjects": [],
        "existing_check": {"ok": True, "error": None},
        "catalog_preview": [],
        "private_left_out": {"subjects": 0, "reason": ""},
        "generated_at": None,
    }


def parse_step(ctx: ValidationContext) -> None:
    result = parse_turtle(ctx.data, timeout=ctx.budget)
    ctx.report["parse"] = {"ok": result.ok, "error": result.error, "line": result.line}
    if not result.ok:
        ctx.stop = True
        return
    ctx.graph = result.graph


def count_step(ctx: ValidationContext) -> None:
    ctx.report["counts"] = count_graph(ctx.graph)


def left_out_step(ctx: ValidationContext) -> None:
    """For the reviewer: how many triples the import will not put in the graph."""
    ctx.report["left_out_triples"] = len(ctx.graph) - len(
        without_private_triples(ctx.graph)
    )


PRIVATE_REASON = (
    "Kumari records and the people they name can identify living children; "
    "they are not checked, published or loaded."
)


def private_step(ctx: ValidationContext) -> None:
    """Leave private records, and the people they name, out of every later step.

    Only a count is reported: their addresses and labels may hold names.
    """
    private = private_file_subjects(ctx.graph)
    if not private:
        return
    kept = Graph()
    for s, p, o in ctx.graph:
        if s not in private and o not in private:
            kept.add((s, p, o))
    ctx.graph = kept
    ctx.report["private_left_out"] = {"subjects": len(private), "reason": PRIVATE_REASON}


def _local_name(iri: str) -> str:
    return re.split(r"[#/]", iri.rstrip("/#"))[-1]


def shapes_paths() -> list[Path]:
    ontology = getattr(settings, "DATASET_SHAPES_PATH", "") or ONTOLOGY_SHAPES_PATH
    return [Path(ontology), PROFILE_SHAPES_PATH]


#: Constraints of the ontology shapes an upload is not held to: a list of guthis
#: often does not say what kind each one is, and none is made up.
UPLOAD_OPTIONAL = (("Guthi", "guthiType"),)


def upload_shapes() -> Graph:
    """The shapes an upload is checked against; raises when a file is missing."""
    shapes = Graph()
    for path in shapes_paths():
        if not path.is_file():
            raise FileNotFoundError(f"shapes file not found: {path}")
        shapes.parse(str(path), format="turtle")
    hg = "https://cair-nepal.org/heritagegraph/"
    for cls, slot in UPLOAD_OPTIONAL:
        for shape in shapes.subjects(SH.targetClass, URIRef(hg + cls)):
            for prop in shapes.objects(shape, SH.property):
                if (prop, SH.path, URIRef(hg + slot)) in shapes:
                    shapes.remove((prop, SH.minCount, None))
    return shapes


def _shacl_failure(reason: str) -> dict:
    return {
        "focus_node": None,
        "path": None,
        "message": f"SHACL validation could not run: {reason}",
        "severity": "Violation",
        "value": None,
    }


def _run_shacl(data_graph: Graph) -> list[dict]:
    """Return every SHACL violation; raise on any problem running pyshacl."""
    import pyshacl  # lazy: a missing install must fail closed, not at import

    shapes = upload_shapes()
    conforms, results, _text = pyshacl.validate(
        data_graph,
        shacl_graph=shapes,
        inference="none",
        do_owl_imports=False,
        abort_on_first=False,
        advanced=False,
        inplace=False,
    )
    violations: dict[tuple, dict] = {}
    for node in results.subjects(RDF.type, SH.ValidationResult):
        focus = results.value(node, SH.focusNode)
        path = results.value(node, SH.resultPath)
        component = results.value(node, SH.sourceConstraintComponent)
        value = results.value(node, SH.value)
        severity = results.value(node, SH.resultSeverity)
        message = results.value(node, SH.resultMessage)
        if component == SH.MinCountConstraintComponent and path is not None:
            text = f"Missing required property {_local_name(str(path))}"
        else:
            text = str(message) if message is not None else "Constraint violated"
        key = (str(focus), str(path), str(component))
        violations.setdefault(
            key,
            {
                "focus_node": str(focus) if focus is not None else None,
                "path": str(path) if path is not None else None,
                "message": text,
                "severity": _local_name(str(severity)) if severity is not None else "Violation",
                "value": str(value) if value is not None else None,
            },
        )
    found = sorted(violations.values(), key=lambda v: (v["focus_node"] or "", v["path"] or ""))
    if not conforms and not found:
        raise RuntimeError("pyshacl reported non-conformance without any result")
    return found


def shacl_step(ctx: ValidationContext) -> None:
    """Fail closed: any error running SHACL is itself a violation."""
    try:
        violations = _run_shacl(ctx.graph)
    except BaseException as exc:  # noqa: BLE001 - includes ImportError
        logger.exception("Dataset SHACL validation could not run")
        violations = [_shacl_failure(f"{type(exc).__name__}: {exc}")]
    ctx.report["shacl"] = {"violations": violations}


def _subject_iri_problem(subject) -> str | None:
    """Why a subject is not an acceptable HeritageGraph resource IRI, else ``None``."""
    ns = settings.HERITAGE_RESOURCE_NS
    iri = str(subject)
    if not isinstance(subject, URIRef):
        return "Subject is not an IRI"
    if not iri.startswith(ns) or len(iri) == len(ns):
        return f"Subject is outside the HeritageGraph resource namespace {ns}"
    if _BAD_IRI_CHARS.search(iri):
        return "Subject IRI contains a character that is not allowed (whitespace, control characters, backslash or any of < > \" { } | ^ `)"
    return None


def namespace_step(ctx: ValidationContext) -> None:
    errors = []
    for subject in sorted({s for s in ctx.graph.subjects() if not isinstance(s, BNode)}, key=str):
        message = _subject_iri_problem(subject)
        if message:
            errors.append({"subject": str(subject), "message": message})
    ctx.report["namespace_errors"] = errors


EXISTING_CHUNK = 50


def _graph_hits(iris: list[str], own_graph: str | None) -> dict[str, list[str]]:
    """``{subject: [graph, ...]}`` for subjects already present in any other named graph.

    Only ever called with IRIs that passed ``_subject_iri_problem``, so they are
    safe to interpolate into the query.
    """
    from apps.graph.kg_engine.store import KnowledgeGraphStore

    store = KnowledgeGraphStore()
    hits: dict[str, set[str]] = {}
    for i in range(0, len(iris), EXISTING_CHUNK):
        values = " ".join(f"<{iri}>" for iri in iris[i : i + EXISTING_CHUNK])
        exclude = f"FILTER(?g != <{own_graph}>) " if own_graph else ""
        rows = store.select(
            f"SELECT DISTINCT ?s ?g WHERE {{ VALUES ?s {{ {values} }} "
            f"GRAPH ?g {{ ?s ?p ?o }} {exclude}}}"
        )
        for row in rows:
            hits.setdefault(row["s"], set()).add(row["g"])
    return {s: sorted(g) for s, g in hits.items()}


def existing_subjects_step(ctx: ValidationContext) -> None:
    """Warn about subjects that already exist as catalog rows or in another graph.

    Warnings only: never affects ``conforms``. A store that cannot be queried
    is recorded in ``existing_check`` (graph check unknown), not an error.
    """
    from .catalog_sync import find_row, plan_catalog

    valid = sorted(
        {
            str(s)
            for s in ctx.graph.subjects()
            if isinstance(s, URIRef) and _subject_iri_problem(s) is None
        }
    )
    valid_set = set(valid)  # membership per planned subject: a list would be quadratic
    found: list[dict] = []
    try:
        for p in plan_catalog(ctx.graph).subjects:
            if p.iri not in valid_set:
                continue
            row = find_row(p.key, p.iri, p.token, p.labels)
            if row is not None:
                found.append(
                    {
                        "subject": p.iri,
                        "source": "catalog",
                        "detail": f"Existing {p.key} catalog record (id {row.pk}) will be updated",
                    }
                )
    except Exception:  # noqa: BLE001 - never fail validation
        logger.exception("Dataset existing-catalog check failed")
        ctx.report["existing_check"] = {"ok": False, "error": "catalog lookup failed"}
    try:
        for subject, graphs in _graph_hits(valid, ctx.own_graph).items():
            found.append(
                {
                    "subject": subject,
                    "source": "graph",
                    "detail": "Already present in graph " + ", ".join(graphs),
                }
            )
    except Exception as exc:  # noqa: BLE001 - store down: unknown, not a failure
        logger.exception("Dataset existing-subject graph check failed")
        ctx.report["existing_check"] = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
    ctx.report["existing_subjects"] = sorted(found, key=lambda e: (e["subject"], e["source"]))


def catalog_preview_step(ctx: ValidationContext) -> None:
    """Which catalog rows approval would create or update (informational, never an error)."""
    from .catalog_sync import catalog_preview

    try:
        ctx.report["catalog_preview"] = catalog_preview(ctx.graph)
    except Exception:  # noqa: BLE001 - a preview problem must not fail validation
        logger.exception("Dataset catalog preview could not be built")
        ctx.report["catalog_preview"] = []


STEPS = [
    parse_step,
    count_step,
    left_out_step,
    private_step,
    shacl_step,
    namespace_step,
    existing_subjects_step,
    catalog_preview_step,
]


def _conforms(report: dict) -> bool:
    return (
        report["parse"]["ok"]
        and not report["shacl"]["violations"]
        and not report["namespace_errors"]
    )


def validate_turtle(
    data: bytes, own_graph: str | None = None, budget: float | None = None
) -> dict:
    """Run every step; raise ``ValidationTimeout`` once the time budget is spent.

    The budget (``DATASET_PARSE_TIMEOUT_SECONDS``) is enforced cooperatively: the
    parser checks it per triple, and it is checked again before each later step
    starts. pyshacl cannot be interrupted mid-run, so one very large file can
    still overrun it inside the SHACL step; the triple cap bounds that.
    ``budget`` overrides the setting (background validation allows longer).
    """
    if budget is None:
        budget = settings.DATASET_PARSE_TIMEOUT_SECONDS
    ctx = ValidationContext(
        data=data,
        report=new_report(),
        own_graph=own_graph,
        deadline=time.monotonic() + budget,
        budget=budget,
    )
    for step in STEPS:
        if time.monotonic() > ctx.deadline:
            raise ValidationTimeout(
                f"Validation took longer than {budget:g} seconds.",
                details={"limit_seconds": budget},
            )
        step(ctx)
        if ctx.stop:
            break
    ctx.report["conforms"] = _conforms(ctx.report)
    ctx.report["generated_at"] = timezone.now().isoformat()
    return ctx.report
