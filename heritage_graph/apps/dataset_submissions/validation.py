"""Synchronous validation pipeline run at upload.

Each step is a function ``step(ctx)`` that mutates ``ctx.report`` and may set
``ctx.stop = True``. Later tickets append steps to ``STEPS`` (SHACL,
namespace, existing subjects, catalog preview) and fill the reserved report
keys; the report shape is stable.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from django.utils import timezone
from rdflib import Graph

from .turtle import count_graph, parse_turtle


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


STEPS = [parse_step, count_step]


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
