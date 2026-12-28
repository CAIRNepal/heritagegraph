"""Turtle parsing and counting (rdflib)."""

from __future__ import annotations

import codecs
import json
import re
import time
from dataclasses import dataclass

from django.conf import settings
from rdflib import Dataset, Graph, URIRef

from .exceptions import NotTurtle, TooManyTriples, ValidationTimeout

# Parsing is local only: rdflib's Turtle parser never dereferences IRIs
# (``@base``/``owl:imports`` are just terms), and JSON-LD, whose remote
# ``@context`` could trigger a fetch, is refused before any parsing.
_RDFXML_START = (b"<?xml", b"<rdf:rdf")


class _LimitedGraph(Graph):
    """Graph that enforces the triple cap and a time budget while parsing.

    rdflib parses synchronously and a running thread cannot be killed
    portably (Windows + Linux), so the budget is checked cooperatively on
    every added triple: work stops as soon as the limits are exceeded
    instead of after the whole file is parsed.
    """

    def __init__(self, *, max_triples: int, timeout: float):
        super().__init__()
        self._max_triples = max_triples
        self._timeout = timeout
        self._deadline = time.monotonic() + timeout
        self.violation: Exception | None = None

    def add(self, triple):
        if self.violation is None:
            if len(self) >= self._max_triples:
                self.violation = TooManyTriples(
                    f"The file has more than {self._max_triples:,} triples.",
                    details={"limit": self._max_triples},
                )
            elif time.monotonic() > self._deadline:
                self.violation = ValidationTimeout(
                    f"Parsing took longer than {self._timeout:g} seconds.",
                    details={"limit_seconds": self._timeout},
                )
        if self.violation is not None:
            raise self.violation
        return super().add(triple)


def sniff_not_turtle(data: bytes) -> str | None:
    """Name the non-Turtle format the content obviously is, else None."""
    head = data[:4096].removeprefix(codecs.BOM_UTF8).lstrip().lower()
    if head.startswith(_RDFXML_START):
        return "RDF/XML"
    if head.startswith(b"{"):
        return "JSON-LD (or TriG)"
    if head.startswith(b"["):
        # ``[`` also opens a Turtle blank-node subject; only JSON is refused.
        try:
            json.loads(data.decode("utf-8-sig"))
        except ValueError:
            return None
        return "JSON-LD"
    return None


def _other_rdf_format(data: bytes) -> str | None:
    """Called only after Turtle parsing failed: is it N-Quads or TriG?"""
    for fmt, name in (("nquads", "N-Quads"), ("trig", "TriG")):
        try:
            if len(Dataset().parse(data=data, format=fmt)):  # local, no fetching
                return name
        except Exception:  # noqa: BLE001
            continue
    return None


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


def parse_turtle(data: bytes, timeout: float | None = None) -> ParseResult:
    """Parse Turtle within the configured triple limit and a time budget.

    ``timeout`` defaults to ``DATASET_PARSE_TIMEOUT_SECONDS``; background
    validation passes its own, longer budget.

    Raises NotTurtle, TooManyTriples or ValidationTimeout (all HTTP 400);
    a plain syntax error is returned in the ParseResult.
    """
    found = sniff_not_turtle(data)
    if found:
        raise NotTurtle(
            f"This looks like {found}. Only Turtle (.ttl) files are accepted.",
            details={"detected": found},
        )
    g = _LimitedGraph(
        max_triples=settings.DATASET_MAX_TRIPLES,
        timeout=settings.DATASET_PARSE_TIMEOUT_SECONDS if timeout is None else timeout,
    )
    try:
        g.parse(data=data, format="turtle")
    except Exception as exc:  # rdflib raises several syntax exception types
        if g.violation is not None:
            raise g.violation from None
        found = _other_rdf_format(data)
        if found:
            raise NotTurtle(
                f"This looks like {found}. Only Turtle (.ttl) files are accepted.",
                details={"detected": found},
            ) from None
        message, line = _describe_error(exc, data)
        return ParseResult(None, message, line)
    if g.violation is not None:
        raise g.violation
    return ParseResult(apply_namespace_aliases(g))


def apply_namespace_aliases(g: Graph) -> Graph:
    """Rewrite alias namespaces to the platform's own, in every term."""
    aliases = tuple(getattr(settings, "HERITAGE_NAMESPACE_ALIASES", ()))
    canonical = settings.HERITAGE_NAMESPACE

    def rename(term):
        if isinstance(term, URIRef):
            for alias in aliases:
                if term.startswith(alias):
                    return URIRef(canonical + term[len(alias):])
        return term

    changes = []
    for triple in g:
        renamed = tuple(rename(t) for t in triple)
        if renamed != triple:
            changes.append((triple, renamed))
    if changes:
        for old, _ in changes:
            g.remove(old)
        for _, new in changes:
            Graph.add(g, new)  # already counted against the limit
    return g


def count_graph(g: Graph) -> dict[str, int]:
    return {"triples": len(g), "subjects": len(set(g.subjects()))}
