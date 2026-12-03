"""Synchronous validation pipeline run at upload.

Each step is a function ``step(ctx)`` that mutates ``ctx.report`` and may set
``ctx.stop = True``. Later tickets append steps to ``STEPS`` (SHACL,
namespace, existing subjects, catalog preview) and fill the reserved report
keys; the report shape is stable.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from pathlib import Path

from django.conf import settings
from django.utils import timezone
from rdflib import BNode, Graph, URIRef
from rdflib.namespace import RDF, SH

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


def new_report() -> dict:
    return {
        "conforms": False,
        "parse": {"ok": False, "error": None, "line": None},
        "counts": {"triples": 0, "subjects": 0},
        "shacl": {"violations": []},
        "namespace_errors": [],
        "existing_subjects": [],
        "catalog_preview": [],
        "generated_at": None,
    }


def parse_step(ctx: ValidationContext) -> None:
    result = parse_turtle(ctx.data)
    ctx.report["parse"] = {"ok": result.ok, "error": result.error, "line": result.line}
    if not result.ok:
        ctx.stop = True
        return
    ctx.graph = result.graph


def count_step(ctx: ValidationContext) -> None:
    ctx.report["counts"] = count_graph(ctx.graph)


def _local_name(iri: str) -> str:
    return re.split(r"[#/]", iri.rstrip("/#"))[-1]


def _shapes_paths() -> list[Path]:
    ontology = getattr(settings, "DATASET_SHAPES_PATH", "") or ONTOLOGY_SHAPES_PATH
    return [Path(ontology), PROFILE_SHAPES_PATH]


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

    shapes = Graph()
    for path in _shapes_paths():
        if not path.is_file():
            raise FileNotFoundError(f"shapes file not found: {path}")
        shapes.parse(str(path), format="turtle")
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


def namespace_step(ctx: ValidationContext) -> None:
    ns = settings.HERITAGE_RESOURCE_NS
    errors = []
    for subject in sorted({s for s in ctx.graph.subjects() if not isinstance(s, BNode)}, key=str):
        iri = str(subject)
        if not isinstance(subject, URIRef):
            message = "Subject is not an IRI"
        elif not iri.startswith(ns) or len(iri) == len(ns):
            message = f"Subject is outside the HeritageGraph resource namespace {ns}"
        elif _BAD_IRI_CHARS.search(iri):
            message = "Subject IRI contains a character that is not allowed (whitespace, control characters, backslash or any of < > \" { } | ^ `)"
        else:
            continue
        errors.append({"subject": iri, "message": message})
    ctx.report["namespace_errors"] = errors


def catalog_preview_step(ctx: ValidationContext) -> None:
    """Which catalog rows approval would create or update (informational, never an error)."""
    from .catalog_sync import catalog_preview

    try:
        ctx.report["catalog_preview"] = catalog_preview(ctx.graph)
    except Exception:  # noqa: BLE001 - a preview problem must not fail validation
        logger.exception("Dataset catalog preview could not be built")
        ctx.report["catalog_preview"] = []


STEPS = [parse_step, count_step, shacl_step, namespace_step, catalog_preview_step]


def _conforms(report: dict) -> bool:
    return (
        report["parse"]["ok"]
        and not report["shacl"]["violations"]
        and not report["namespace_errors"]
    )


def validate_turtle(data: bytes) -> dict:
    ctx = ValidationContext(data=data, report=new_report())
    for step in STEPS:
        step(ctx)
        if ctx.stop:
            break
    ctx.report["conforms"] = _conforms(ctx.report)
    ctx.report["generated_at"] = timezone.now().isoformat()
    return ctx.report
