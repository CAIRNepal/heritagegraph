"""Static checks applied to every SPARQL string before it reaches the KG.

Used for caller-written queries (hg_sparql) and, more importantly, for
LLM-generated ones, where the checks double as the feedback signal of the
generate -> validate -> repair loop:

* parses as a SPARQL 1.1 *query* (updates never parse here, so INSERT/DELETE/
  LOAD/CLEAR/DROP are rejected by construction);
* no SERVICE clauses (federation would turn the server into an SSRF proxy);
* query form is allowed (generated queries: SELECT / ASK only);
* every IRI in a checked namespace (hg:, crm: by default) is a term the
  ontology actually declares - catches hallucinated classes/properties and
  returns close matches so the model can repair itself;
* a top-level LIMIT is enforced and clamped.
"""

from __future__ import annotations

import difflib
import re
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Set

from rdflib import URIRef
from rdflib.paths import AlternativePath, InvPath, MulPath, NegatedPath, SequencePath
from rdflib.plugins.sparql.algebra import translateQuery
from rdflib.plugins.sparql.parser import parseQuery

_STR_OR_COMMENT = re.compile(r'"""[\s\S]*?"""|\'\'\'[\s\S]*?\'\'\'|"(?:[^"\\\n]|\\.)*"|'
                             r"'(?:[^'\\\n]|\\.)*'|<[^<>\s]*>|#[^\n]*")
_SERVICE = re.compile(r"\bSERVICE\b", re.I)
_LIMIT = re.compile(r"\bLIMIT\s+(\d+)", re.I)
_OFFSET = re.compile(r"\bOFFSET\s+(\d+)", re.I)


class QueryRejected(ValueError):
    """The query failed a static check. `hints` help an LLM repair it."""

    def __init__(self, message: str, hints: Optional[List[str]] = None):
        super().__init__(message)
        self.hints = hints or []


@dataclass
class CheckedQuery:
    sparql: str
    form: str                      # SELECT | ASK | CONSTRUCT | DESCRIBE
    terms: Set[str] = field(default_factory=set)   # vocabulary IRIs used
    warnings: List[str] = field(default_factory=list)


def _strip_strings(q: str) -> str:
    return _STR_OR_COMMENT.sub(" ", q)


def _collect_iris(node, out: Set[str], seen: Set[int]) -> None:
    if id(node) in seen:
        return
    if isinstance(node, URIRef):
        out.add(str(node))
        return
    if isinstance(node, (str, bytes, int, float)) or node is None:
        return
    seen.add(id(node))
    if isinstance(node, (SequencePath, AlternativePath)):
        for a in node.args:
            _collect_iris(a, out, seen)
        return
    if isinstance(node, (InvPath, NegatedPath)):
        for a in getattr(node, "args", [getattr(node, "arg", None)]):
            _collect_iris(a, out, seen)
        return
    if isinstance(node, MulPath):
        _collect_iris(node.path, out, seen)
        return
    if isinstance(node, dict):
        for v in node.values():
            _collect_iris(v, out, seen)
    elif isinstance(node, (list, tuple, set, frozenset)):
        for v in node:
            _collect_iris(v, out, seen)


def _form(algebra) -> str:
    name = getattr(algebra, "name", "")
    return {"SelectQuery": "SELECT", "AskQuery": "ASK", "ConstructQuery": "CONSTRUCT",
            "DescribeQuery": "DESCRIBE"}.get(name, name or "UNKNOWN")


def _top_has_limit(q: str) -> Optional[re.Match]:
    """LIMIT at the outermost level, i.e. after the last closing brace."""
    body = _strip_strings(q)
    tail = body[body.rfind("}") + 1:] if "}" in body else body
    return _LIMIT.search(tail)


def enforce_limit(q: str, limit: int, offset: int = 0) -> str:
    q = q.rstrip().rstrip(";")
    m = _top_has_limit(q)
    if m:
        if int(m.group(1)) > limit:
            # rewrite the last LIMIT occurrence in the real text
            idx = [x for x in _LIMIT.finditer(q)][-1]
            q = q[:idx.start()] + f"LIMIT {limit}" + q[idx.end():]
        return q
    stripped = _strip_strings(q)
    tail = stripped[stripped.rfind("}") + 1:]
    if re.search(r"\bVALUES\b", tail, re.I):
        # A trailing VALUES block must come after solution modifiers; wrap instead.
        raise QueryRejected("Add an explicit LIMIT before the trailing VALUES clause.")
    q = f"{q}\nLIMIT {limit}"
    if offset and not _OFFSET.search(tail):
        q += f"\nOFFSET {offset}"
    return q


def _dataset_clauses(parsed) -> list:
    """The query's FROM / FROM NAMED clauses (rdflib parse tree)."""
    value = parsed[1].get("datasetClause")
    try:
        items = list(value) if value is not None else []
    except TypeError:
        return []
    return [d for d in items if hasattr(d, "get") and (d.get("default") is not None or d.get("named") is not None)]


class SparqlGuard:
    def __init__(self, vocabulary: Set[str], checked_namespaces: Iterable[str],
                 instance_prefixes: Iterable[str], max_chars: int = 20000,
                 deprecated: Optional[dict] = None, forbid_dataset: bool = False):
        # When the server pins the graph a query may read, a caller's own FROM /
        # FROM NAMED could widen it again, so they are refused.
        self.forbid_dataset = forbid_dataset
        self.vocab = vocabulary
        # deprecated IRI -> list of replacement IRIs (may be empty)
        self.deprecated = deprecated or {}
        self.checked = tuple(checked_namespaces)
        self.instances = tuple(instance_prefixes)
        self.max_chars = max_chars
        # Index local names for suggestion lookup.
        self._by_ns = {}
        for iri in vocabulary:
            for ns in self.checked:
                if iri.startswith(ns) and iri not in self.deprecated:
                    self._by_ns.setdefault(ns, []).append(iri[len(ns):])

    def suggest(self, iri: str, n: int = 4) -> List[str]:
        for ns in self.checked:
            if iri.startswith(ns):
                local = iri[len(ns):]
                pool = self._by_ns.get(ns, [])
                close = difflib.get_close_matches(local, pool, n=n, cutoff=0.5)
                if not close:  # substring fallback (e.g. "enshrined" -> enshrinedDeity)
                    low = local.lower()
                    close = [p for p in pool if low[:6] and low[:6] in p.lower()][:n]
                return [ns + c for c in close]
        return []

    def check(self, q: str, allowed_forms=("SELECT", "ASK", "CONSTRUCT", "DESCRIBE"),
              limit: Optional[int] = None, offset: int = 0) -> CheckedQuery:
        if not q or not q.strip():
            raise QueryRejected("Empty query.")
        if len(q) > self.max_chars:
            raise QueryRejected(f"Query longer than {self.max_chars} characters.")
        if _SERVICE.search(_strip_strings(q)):
            raise QueryRejected("SERVICE (federated) queries are not allowed.")
        try:
            parsed = parseQuery(q)
            algebra = translateQuery(parsed).algebra
        except Exception as e:  # pyparsing / rdflib errors are heterogeneous
            msg = str(e).split("\n")[0][:300]
            raise QueryRejected(f"SPARQL syntax error: {msg}",
                                ["Only read queries are allowed (SELECT/ASK/CONSTRUCT/DESCRIBE).",
                                 "Declare every prefix you use."])
        if self.forbid_dataset and _dataset_clauses(parsed):
            raise QueryRejected(
                "FROM and FROM NAMED are set by the server: this endpoint reads one graph.",
                ["Remove the FROM / FROM NAMED clauses; queries already read the published graph."])
        form = _form(algebra)
        if form not in allowed_forms:
            raise QueryRejected(f"{form} queries are not allowed here; use {'/'.join(allowed_forms)}.")

        iris: Set[str] = set()
        _collect_iris(algebra, iris, set())
        terms, unknown = set(), []
        for iri in iris:
            if not iri.startswith(self.checked) or iri.startswith(self.instances):
                continue
            if iri in self.vocab:
                terms.add(iri)
            else:
                unknown.append(iri)
        if unknown:
            hints = []
            for u in sorted(unknown):
                s = self.suggest(u)
                hints.append(f"<{u}> is not declared in the ontology"
                             + (f"; did you mean {', '.join('<'+x+'>' for x in s)}?" if s else "."))
            raise QueryRejected(f"Unknown ontology term(s): {', '.join(sorted(unknown))}", hints)

        dep = sorted(t for t in terms if t in self.deprecated)
        if dep and "SELECT" in allowed_forms and allowed_forms == ("SELECT", "ASK"):
            # Generated queries must not use deprecated terms (data rarely carries them).
            hints = [f"<{d}> is deprecated" + (f"; use {', '.join('<'+r+'>' for r in self.deprecated[d])}"
                                                 if self.deprecated[d] else "; avoid it") for d in dep]
            raise QueryRejected(f"Deprecated ontology term(s): {', '.join(dep)}", hints)
        warnings = [f"{d} is deprecated in the ontology" for d in dep]
        out = q
        if limit is not None and form == "SELECT":
            out = enforce_limit(q, limit, offset)
        return CheckedQuery(out, form, terms, warnings)


# --------------------------------------------------------------------------- #
# Is the answer tied to the question?
# --------------------------------------------------------------------------- #

def _required(node, out_vars: Set[str], out_terms: Set[str]) -> None:
    """Variables and constants that every result must match: everything except
    the optional side of OPTIONAL (LeftJoin.p2) and the subtracted side of MINUS."""
    from rdflib import Literal, URIRef, Variable

    name = getattr(node, "name", None)
    if name is None:
        return
    if name == "LeftJoin":
        _required(node.p1, out_vars, out_terms)
        return
    if name == "Minus":
        _required(node.p1, out_vars, out_terms)
        return
    if name == "BGP":
        for triple in node.triples:
            for t in triple:
                if isinstance(t, Variable):
                    out_vars.add(str(t))
                elif isinstance(t, (URIRef, Literal)):
                    out_terms.add(str(t))
        return
    if name == "ToMultiSet" or name == "values":      # VALUES
        res = node.get("res") if name == "values" else None
        if name == "ToMultiSet":
            _required(node.p, out_vars, out_terms)
            return
        for row in res or ():
            for k, v in row.items():
                out_vars.add(str(k))
                if v is not None:
                    out_terms.add(str(v))
        return
    if name == "Extend":                              # BIND(... AS ?v)
        out_vars.add(str(node.var))
    if name == "Filter":
        _constants(node.expr, out_terms)
    if name in ("AggregateJoin", "Group"):
        # Aggregates (COUNT ...) are answers computed from the required part.
        for a in node.get("A") or ():
            if getattr(a, "res", None) is not None:
                out_vars.add(str(a.res))
    for key in ("p", "p1", "p2"):
        if key in node and node[key] is not None:
            _required(node[key], out_vars, out_terms)


def _constants(expr, out_terms: Set[str]) -> None:
    from rdflib import Literal, URIRef
    if isinstance(expr, (URIRef, Literal)):
        out_terms.add(str(expr))
        return
    if isinstance(expr, dict):
        for v in expr.values():
            _constants(v, out_terms)
    elif isinstance(expr, (list, tuple)):
        for v in expr:
            _constants(v, out_terms)


def answer_problems(sparql: str, named: Optional[List[Dict[str, str]]] = None) -> List[str]:
    """Why a SELECT query's answer may not be about the question, or [].

    * No projected variable is bound outside OPTIONAL: every row matches, and
      the query returns whatever exists ("Who founded Boudhanath?" -> 10
      unrelated temples).
    * An entity the question names (``named``: iri and label) appears only
      inside OPTIONAL: the answer ignores it ("Which temples did Araniko
      design?" -> 100 temples).
    """
    from rdflib.plugins.sparql import prepareQuery

    try:
        query = prepareQuery(sparql)
    except Exception:
        return []   # the guard reports parse errors
    alg = query.algebra
    if alg.name != "SelectQuery":
        return []
    projected = [str(v) for v in (alg.get("PV") or [])]
    req_vars: Set[str] = set()
    req_terms: Set[str] = set()
    _required(alg.p, req_vars, req_terms)
    problems = []
    if projected and not any(v in req_vars for v in projected):
        problems.append(
            "None of the answer variables (" + ", ".join("?" + v for v in projected) + ") is bound "
            "outside OPTIONAL, so every row matches and the result is not about the question. Bind "
            "the answer in the required part of the query; use OPTIONAL only for extra details "
            "such as labels.")
    folded = {t.lower() for t in req_terms}
    for e in named or ():
        if e["iri"] not in req_terms and not any(e["label"].lower() in t for t in folded):
            problems.append(
                f"The question is about {e['label']} <{e['iri']}>, but the query uses it only inside "
                "OPTIONAL (or not at all), so the answer ignores it. Use it in the required part.")
    return problems
