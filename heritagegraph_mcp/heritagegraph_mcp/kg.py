"""Knowledge-graph backends behind one small interface.

    LocalGraphBackend   - rdflib Graph in-process, loaded from Turtle/RDF files.
                          Zero infrastructure; right for dev, tests and small KGs.
    SparqlEndpointBackend - any SPARQL 1.1 Protocol endpoint (GraphDB, Fuseki,
                          Oxigraph, Virtuoso, Blazegraph, BrainKB query_service...).
                          Right for production: the store does the heavy lifting
                          and enforces its own timeouts.

Both return results in one normalised shape:

    {"form": "SELECT", "vars": [...], "rows": [{var: {"type", "value", ...}}]}
    {"form": "ASK", "boolean": true}
    {"form": "CONSTRUCT", "triples": [[s, p, o], ...]}
"""

from __future__ import annotations

import threading
from typing import Any, Dict, List, Protocol

import httpx
from rdflib import BNode, Graph, Literal, URIRef


class KGError(RuntimeError):
    pass


def _term(t) -> Dict[str, Any]:
    if t is None:
        return {}
    if isinstance(t, URIRef):
        return {"type": "uri", "value": str(t)}
    if isinstance(t, BNode):
        return {"type": "bnode", "value": str(t)}
    if isinstance(t, Literal):
        d: Dict[str, Any] = {"type": "literal", "value": str(t)}
        if t.language:
            d["lang"] = t.language
        if t.datatype:
            d["datatype"] = str(t.datatype)
        return d
    return {"type": "literal", "value": str(t)}


class KGBackend(Protocol):
    name: str

    def query(self, sparql: str) -> Dict[str, Any]: ...

    def triple_count(self) -> int: ...


class LocalGraphBackend:
    name = "local-rdflib"

    def __init__(self, files: List[str], reasoning: str = "none"):
        self.graph = Graph()
        self.files = files
        for f in files:
            self.graph.parse(f)
        self.reasoning = "none"
        if reasoning == "owlrl":
            try:
                from owlrl import DeductiveClosure, OWLRL_Semantics
            except ImportError as e:
                raise RuntimeError("HG_REASONING=owlrl needs `pip install owlrl`") from e
            DeductiveClosure(OWLRL_Semantics).expand(self.graph)
            self.reasoning = "owlrl"
        # rdflib's SPARQL engine is not safe for concurrent evaluation over one graph.
        self._lock = threading.Lock()

    def query(self, sparql: str) -> Dict[str, Any]:
        try:
            with self._lock:
                res = self.graph.query(sparql)
                if res.type == "ASK":
                    return {"form": "ASK", "boolean": bool(res.askAnswer)}
                if res.type in ("CONSTRUCT", "DESCRIBE"):
                    return {"form": res.type,
                            "triples": [[_term(s), _term(p), _term(o)] for s, p, o in res.graph]}
                vars_ = [str(v) for v in res.vars]
                rows = []
                for r in res:
                    rows.append({v: _term(r[v]) for v in vars_ if r[v] is not None})
                return {"form": "SELECT", "vars": vars_, "rows": rows}
        except Exception as e:
            raise KGError(f"Query failed: {str(e).splitlines()[0][:300]}") from e

    def triple_count(self) -> int:
        return len(self.graph)


class SparqlEndpointBackend:
    name = "sparql-endpoint"

    def __init__(self, endpoint: str, timeout_s: float = 30.0, user: str = "", password: str = "",
                 bearer: str = ""):
        if not endpoint:
            raise ValueError("HG_SPARQL_ENDPOINT is required for the sparql backend")
        self.endpoint = endpoint
        headers = {"Accept": "application/sparql-results+json, application/n-triples;q=0.9"}
        if bearer:
            headers["Authorization"] = f"Bearer {bearer}"
        auth = (user, password) if user else None
        self._client = httpx.Client(timeout=httpx.Timeout(timeout_s, connect=10.0),
                                    headers=headers, auth=auth)

    def query(self, sparql: str) -> Dict[str, Any]:
        try:
            r = self._client.post(self.endpoint, content=sparql.encode("utf-8"),
                                  headers={"Content-Type": "application/sparql-query"})
        except httpx.TimeoutException as e:
            raise KGError("The knowledge graph timed out on this query; narrow it or add a LIMIT.") from e
        except httpx.HTTPError as e:
            raise KGError(f"Could not reach the knowledge graph: {e.__class__.__name__}") from e
        if r.status_code >= 400:
            raise KGError(f"Endpoint returned HTTP {r.status_code}: {r.text[:300]}")
        ctype = r.headers.get("content-type", "")
        if "json" in ctype:
            data = r.json()
            if "boolean" in data:
                return {"form": "ASK", "boolean": bool(data["boolean"])}
            vars_ = data.get("head", {}).get("vars", [])
            rows = []
            for b in data.get("results", {}).get("bindings", []):
                row = {}
                for k, v in b.items():
                    t = dict(v)
                    if t.get("type") == "typed-literal":
                        t["type"] = "literal"
                    if "xml:lang" in t:
                        t["lang"] = t.pop("xml:lang")
                    row[k] = t
                rows.append(row)
            return {"form": "SELECT", "vars": vars_, "rows": rows}
        g = Graph()
        fmt = "nt" if "n-triples" in ctype else "turtle"
        g.parse(data=r.text, format=fmt)
        return {"form": "CONSTRUCT", "triples": [[_term(s), _term(p), _term(o)] for s, p, o in g]}

    def triple_count(self) -> int:
        try:
            res = self.query("SELECT (COUNT(*) AS ?n) WHERE { ?s ?p ?o }")
            return int(res["rows"][0]["n"]["value"])
        except Exception:
            return -1


def make_backend(settings) -> KGBackend:
    if settings.kg_backend == "sparql":
        return SparqlEndpointBackend(settings.sparql_endpoint, settings.sparql_timeout_s,
                                     settings.sparql_user, settings.sparql_password,
                                     settings.sparql_bearer)
    return LocalGraphBackend(settings.data_files, settings.reasoning)
