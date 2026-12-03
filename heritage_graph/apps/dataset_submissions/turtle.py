"""Turtle parsing and counting (rdflib)."""

from __future__ import annotations

import re
from dataclasses import dataclass

from rdflib import Graph


@dataclass
class ParseResult:
    graph: Graph | None
    error: str | None = None
    line: int | None = None

    @property
    def ok(self) -> bool:
        return self.graph is not None


def parse_turtle(data: bytes) -> ParseResult:
    g = Graph()
    try:
        g.parse(data=data, format="turtle")
    except Exception as exc:  # rdflib raises several syntax exception types
        msg = str(exc)
        m = re.search(r"line:?\s*(\d+)", msg, re.IGNORECASE)
        return ParseResult(None, msg, int(m.group(1)) if m else None)
    return ParseResult(g)


def count_graph(g: Graph) -> dict[str, int]:
    return {"triples": len(g), "subjects": len(set(g.subjects()))}
