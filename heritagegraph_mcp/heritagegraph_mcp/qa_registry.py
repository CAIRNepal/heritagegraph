"""Registry of predefined ("canned") SPARQL queries.

Design follows BrainKB MCP's qa_registry.py: a query is a natural-language
question plus a SPARQL template with {{name}} placeholders (never $name,
which SPARQL itself uses for variables). Values are validated and escaped per
declared type, so a caller can never splice raw text into a query. Adding a
query never needs a new MCP tool: hg_qa_list / hg_qa_run serve them all, and
the NL router (nlq.py) can pick them by matching the question text.

Two sources populate it (see qa_queries.py):
  * competency  - the 32 competency questions, parsed straight from the
                  ontology repo's examples/queries/cq-abox-32.rq, so the MCP
                  stays in lockstep with the ontology's own evaluation suite;
  * lookup      - parameterised entity lookups (search by label, describe an
                  entity, list instances of a class, ...).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set, Tuple

from .ontology import tokenize

_PLACEHOLDER = re.compile(r"\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}")
_ID_RE = re.compile(r"^[a-z][a-z0-9_]*$")
_IRI_BAD = re.compile(r'[\x00-\x20<>"{}|^`\\]')
PARAM_TYPES = ("iri", "string", "int")
_PREFIX_DECL = re.compile(r"PREFIX\s+([A-Za-z][\w-]*)?:\s*<([^>]*)>", re.IGNORECASE)
_FULL_IRI = re.compile(r"<(https?://[^>\s]+)>")
_PNAME = re.compile(r"(?<![\w:<?$])([A-Za-z][\w-]*):([A-Za-z_][\w.\-]*[\w-]|[A-Za-z_])")


def query_terms(sparql: str) -> Set[str]:
    """Full IRIs a query mentions, from its <...> IRIs and its prefixed names.

    Works on the query text, so a template whose {{placeholders}} are not yet
    filled in can still be inspected. String literals are skipped."""
    text = re.sub(r'"(?:[^"\\]|\\.)*"', '""', sparql)
    prefixes = {(m.group(1) or ""): m.group(2) for m in _PREFIX_DECL.finditer(text)}
    body = _PREFIX_DECL.sub("", text)
    # Pull full IRIs out before dropping comments: an IRI can contain "#".
    terms = {m.group(1) for m in _FULL_IRI.finditer(body)}
    body = re.sub(r"#[^\n]*", "", _FULL_IRI.sub("<>", body))
    for m in _PNAME.finditer(body):
        ns = prefixes.get(m.group(1))
        if ns:
            terms.add(ns + m.group(2))
    return terms


_ALT_TERM = r"(?:<https?://[^>\s]+>|(?<![\w:<?$])[A-Za-z][\w-]*:[A-Za-z_][\w.\-]*[\w-]|(?<![\w:<?$])[A-Za-z][\w-]*:[A-Za-z_])"
_ALT_RUN = re.compile(_ALT_TERM + r"(?:\s*\|\s*" + _ALT_TERM + r")+")


def query_alternatives(sparql: str) -> List[Set[str]]:
    """The property-path alternatives (a|b) a query mentions, as sets of full IRIs.

    A query that matches either branch is answerable when any one of them is
    in the data, so a data-fit check should not require all of them."""
    text = re.sub(r'"(?:[^"\\]|\\.)*"', '""', sparql)
    prefixes = {(m.group(1) or ""): m.group(2) for m in _PREFIX_DECL.finditer(text)}
    body = _PREFIX_DECL.sub("", text)
    groups: List[Set[str]] = []
    for run in _ALT_RUN.finditer(body):
        group: Set[str] = set()
        for part in run.group(0).split("|"):
            part = part.strip()
            if part.startswith("<"):
                group.add(part[1:-1])
                continue
            pfx, _, local = part.partition(":")
            ns = prefixes.get(pfx)
            if ns:
                group.add(ns + local)
        if len(group) > 1:
            groups.append(group)
    return groups


@dataclass(frozen=True)
class QAParam:
    name: str
    type: str
    description: str
    default: Any = None
    minimum: Optional[int] = None
    maximum: Optional[int] = None
    # For iri params: the classes (compact, e.g. "hg:Deity") a value must have.
    # Lets the NL router fill the param from an entity named in the question.
    range: Tuple[str, ...] = ()

    def __post_init__(self) -> None:
        if self.type not in PARAM_TYPES:
            raise ValueError(f"param {self.name!r}: type must be one of {PARAM_TYPES}")

    @property
    def required(self) -> bool:
        return self.default is None

    def render(self, value: Any) -> str:
        if self.type == "iri":
            v = str(value).strip()
            if v.startswith("<") and v.endswith(">"):
                v = v[1:-1]
            if not v or _IRI_BAD.search(v) or ":" not in v:
                raise ValueError(f"{self.name}: not a valid absolute IRI")
            return f"<{v}>"
        if self.type == "string":
            v = str(value)
            v = (v.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
                 .replace("\r", "\\r").replace("\t", "\\t"))
            return f'"{v}"'
        try:
            n = int(value)
        except (TypeError, ValueError):
            raise ValueError(f"{self.name}: must be an integer")
        if self.minimum is not None:
            n = max(self.minimum, n)
        if self.maximum is not None:
            n = min(self.maximum, n)
        return str(n)


@dataclass(frozen=True)
class QAQuery:
    id: str
    category: str
    question: str
    sparql: str
    params: Tuple[QAParam, ...] = field(default_factory=tuple)
    notes: str = ""
    example: Dict[str, Any] = field(default_factory=dict)
    keywords: Tuple[str, ...] = field(default_factory=tuple)  # extra routing words

    def __post_init__(self) -> None:
        if not _ID_RE.match(self.id):
            raise ValueError(f"query id {self.id!r} must be lowercase snake_case")
        declared = {p.name for p in self.params}
        used = set(_PLACEHOLDER.findall(self.sparql))
        if used - declared:
            raise ValueError(f"{self.id}: placeholders without a param: {sorted(used - declared)}")
        if declared - used:
            raise ValueError(f"{self.id}: params never used: {sorted(declared - used)}")

    def render(self, args: Optional[Dict[str, Any]] = None) -> str:
        args = dict(args or {})
        known = {p.name: p for p in self.params}
        unknown = set(args) - set(known)
        if unknown:
            raise ValueError(f"unknown parameter(s): {sorted(unknown)}")
        values: Dict[str, str] = {}
        for p in self.params:
            if p.name in args and args[p.name] is not None:
                values[p.name] = p.render(args[p.name])
            elif p.required:
                raise ValueError(f"missing required parameter: {p.name}")
            else:
                values[p.name] = p.render(p.default)
        return _PLACEHOLDER.sub(lambda m: values[m.group(1)], self.sparql)

    def describe(self, with_sparql: bool = False) -> Dict[str, Any]:
        d: Dict[str, Any] = {
            "id": self.id, "category": self.category, "question": self.question,
            "notes": self.notes, "example": self.example,
            "params": [{"name": p.name, "type": p.type, "description": p.description,
                        "required": p.required, "default": p.default,
                        **({"range": list(p.range)} if p.range else {})} for p in self.params],
        }
        if with_sparql:
            d["sparql"] = self.sparql
        return d


class QARegistry:
    def __init__(self) -> None:
        self._cats: Dict[str, str] = {}
        self._q: Dict[str, QAQuery] = {}

    def register_category(self, name: str, description: str) -> str:
        if not _ID_RE.match(name):
            raise ValueError(f"category {name!r} must be lowercase snake_case")
        if name in self._cats:
            raise ValueError(f"duplicate category {name!r}")
        self._cats[name] = description.strip()
        return name

    def register(self, q: QAQuery) -> QAQuery:
        if q.category not in self._cats:
            raise ValueError(f"{q.id}: category {q.category!r} not registered")
        if q.id in self._q:
            raise ValueError(f"duplicate query id {q.id!r}")
        self._q[q.id] = q
        return q

    def replace(self, q: QAQuery) -> QAQuery:
        """Register or overwrite (used for learned queries that get re-approved)."""
        if q.category not in self._cats:
            raise ValueError(f"{q.id}: category {q.category!r} not registered")
        self._q[q.id] = q
        return q

    def get(self, qid: str) -> Optional[QAQuery]:
        return self._q.get(qid)

    def all(self) -> List[QAQuery]:
        return list(self._q.values())

    def categories(self) -> List[Dict[str, Any]]:
        counts: Dict[str, int] = {}
        for q in self._q.values():
            counts[q.category] = counts.get(q.category, 0) + 1
        return [{"name": n, "description": d, "query_count": counts.get(n, 0)}
                for n, d in sorted(self._cats.items())]

    def list(self, category: str = "", search: str = "") -> List[Dict[str, Any]]:
        words = search.lower().split()
        out = []
        for q in self._q.values():
            if category and q.category != category:
                continue
            text = f"{q.id} {q.question} {q.notes}".lower()
            if all(w in text for w in words):
                out.append(q.describe())
        return out

    def rank(self, question: str, k: int = 5) -> List[Tuple[float, QAQuery]]:
        """Lexical similarity of `question` to each canned question, in [0, 1].

        Score = |overlap| / |question tokens|, with a small bonus for matching
        the canned question's own coverage. Cheap, deterministic, and good
        enough to (a) answer near-verbatim questions without any LLM call and
        (b) shortlist candidates for the LLM router."""
        qt = set(tokenize(question))
        if not qt:
            return []
        scored = []
        for q in self._q.values():
            ct = set(tokenize(q.question + " " + " ".join(q.keywords)))
            if not ct:
                continue
            inter = len(qt & ct)
            s = 0.7 * inter / len(qt) + 0.3 * inter / len(ct)
            scored.append((round(s, 3), q))
        scored.sort(key=lambda x: -x[0])
        return scored[:k]
