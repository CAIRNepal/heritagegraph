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


def _line_at(data: bytes, offset: int) -> int:
    return data[: max(offset, 0)].count(b"\n") + 1


def _describe_error(exc: Exception, data: bytes) -> tuple[str, int | None]:
    """Best-effort ``(message, 1-based line)`` for a parse failure."""
    if isinstance(exc, UnicodeDecodeError):
        return "File is not valid UTF-8 text", _line_at(data, exc.start)
    why = getattr(exc, "_why", None)  # rdflib BadSyntax
    if why is not None:
        offset = getattr(exc, "_i", None)
        if isinstance(offset, int):
            return str(why), _line_at(data, offset)
        lines = getattr(exc, "lines", None)
        return str(why), lines + 1 if isinstance(lines, int) else None
    msg = str(exc)
    if isinstance(exc, IndexError):
        # rdflib runs off the end of input on a truncated statement.
        return "Unexpected end of file", max(data.rstrip().count(b"\n") + 1, 1)
    m = re.search(r"line:?\s*(\d+)", msg, re.IGNORECASE)
    return msg, int(m.group(1)) if m else None


def parse_turtle(data: bytes) -> ParseResult:
    g = Graph()
    try:
        g.parse(data=data, format="turtle")
    except Exception as exc:  # rdflib raises several syntax exception types
        message, line = _describe_error(exc, data)
        return ParseResult(None, message, line)
    return ParseResult(g)


def count_graph(g: Graph) -> dict[str, int]:
    return {"triples": len(g), "subjects": len(set(g.subjects()))}
