#!/usr/bin/env python3
"""Profile what a HeritageGraph knowledge graph actually contains.

The ontology says what *can* be expressed; a profile says what the data *does*
use: which classes have instances, which predicates appear and how often, and
which properties each class's instances carry. The server uses it to ground
generated queries in terms that will return rows, and to skip library queries
the data cannot answer.

The profile holds counts and vocabulary IRIs only, never instance data, so it
can be committed and shipped.

Usage::

    # the platform's public graph through its SPARQL endpoint
    python scripts/profile_graph.py --endpoint https://api.example.org/api/v1/cidoc/sparql/ \\
        --graph https://cair-nepal.org/heritagegraph/graph/public

    # a local Oxigraph store directory (read-only), or a Turtle file
    python scripts/profile_graph.py --store ../oxigraph_db --graph https://cair-nepal.org/heritagegraph/graph/public
    python scripts/profile_graph.py --file data/kathmandu-mini-abox.ttl
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path
from typing import Callable, Dict, List

PKG_ROOT = Path(__file__).resolve().parent.parent
OUT = PKG_ROOT / "data" / "platform" / "graph-profile.json"

Rows = List[Dict[str, str]]


def endpoint_runner(url: str, timeout: float = 60.0) -> Callable[[str], Rows]:
    import httpx

    def run(query: str) -> Rows:
        r = httpx.post(url, data={"query": query}, headers={"Accept": "application/sparql-results+json"},
                       timeout=timeout)
        r.raise_for_status()
        return [{k: v["value"] for k, v in b.items()} for b in r.json()["results"]["bindings"]]

    return run


def store_runner(path: str) -> Callable[[str], Rows]:
    import pyoxigraph as ox

    store = ox.Store.read_only(path)

    def run(query: str) -> Rows:
        res = store.query(query)
        names = [v.value for v in res.variables]
        return [{n: sol[n].value for n in names if sol[n] is not None} for sol in res]

    return run


def file_runner(path: str) -> Callable[[str], Rows]:
    from rdflib import Graph

    g = Graph()
    g.parse(path)

    def run(query: str) -> Rows:
        return [{str(k): str(v) for k, v in row.asdict().items()} for row in g.query(query)]

    return run


def scoped(pattern: str, graph: str) -> str:
    """Wrap a triple pattern in GRAPH <graph> when a named graph is given."""
    return f"GRAPH <{graph}> {{ {pattern} }}" if graph else pattern


def class_counts(run: Callable[[str], Rows], graph: str = "") -> Dict[str, int]:
    """Instances per class (rdf:type object)."""
    rows = run(f"SELECT ?c (COUNT(DISTINCT ?s) AS ?n) WHERE {{ {scoped('?s a ?c', graph)} }} GROUP BY ?c")
    return {r["c"]: int(r["n"]) for r in rows if is_vocabulary(r.get("c", ""))}


def predicate_counts(run: Callable[[str], Rows], graph: str = "") -> Dict[str, int]:
    """Triples per predicate."""
    rows = run(f"SELECT ?p (COUNT(*) AS ?n) WHERE {{ {scoped('?s ?p ?o', graph)} }} GROUP BY ?p")
    return {r["p"]: int(r["n"]) for r in rows if r.get("p")}


RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type"
# Instance IRIs never go in a profile: it describes vocabulary use, not records.
INSTANCE_PREFIXES = (
    "https://cair-nepal.org/heritagegraph/resource/",
    "https://cair-nepal.org/heritagegraph/example/",
)


def is_vocabulary(iri: str) -> bool:
    return iri.startswith(("http://", "https://")) and not iri.startswith(INSTANCE_PREFIXES)


def class_usage(run: Callable[[str], Rows], graph: str = "") -> Dict[str, List[Dict[str, object]]]:
    """For each class, the properties its instances carry and what is at the
    other end: the object's class, a literal's datatype, or "iri" for an
    untyped resource. The data-side counterpart of a SHACL node shape."""
    pattern = "?s a ?c ; ?p ?o . OPTIONAL { ?o a ?oc }"
    q = f"""SELECT ?c ?p ?oc ?dt (COUNT(*) AS ?n) WHERE {{
      {scoped(pattern, graph)}
      BIND(IF(isLiteral(?o), STR(DATATYPE(?o)), "") AS ?dt)
    }} GROUP BY ?c ?p ?oc ?dt"""
    usage: Dict[str, Dict[tuple, int]] = {}
    for r in run(q):
        if r.get("p") == RDF_TYPE or not is_vocabulary(r.get("c", "")):
            continue
        value = r.get("oc") if r.get("oc") and is_vocabulary(r["oc"]) else (r.get("dt") or "iri")
        key = (r["p"], value)
        usage.setdefault(r["c"], {})
        usage[r["c"]][key] = usage[r["c"]].get(key, 0) + int(r["n"])
    return {
        cls: [{"predicate": p, "value": v, "count": n}
              for (p, v), n in sorted(rows.items(), key=lambda kv: (-kv[1], kv[0]))]
        for cls, rows in usage.items()
    }


def triple_count(run: Callable[[str], Rows], graph: str = "") -> int:
    rows = run(f"SELECT (COUNT(*) AS ?n) WHERE {{ {scoped('?s ?p ?o', graph)} }}")
    return int(rows[0]["n"]) if rows else 0


def profile(run: Callable[[str], Rows], graph: str = "") -> Dict[str, object]:
    return {
        "profiled_on": date.today().isoformat(),
        "graph": graph or None,
        "triples": triple_count(run, graph),
        "classes": class_counts(run, graph),
        "predicates": predicate_counts(run, graph),
        "class_usage": class_usage(run, graph),
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--endpoint", help="SPARQL 1.1 query endpoint URL")
    src.add_argument("--store", help="Oxigraph store directory (opened read-only)")
    src.add_argument("--file", help="RDF file (Turtle, N-Triples, ...)")
    ap.add_argument("--graph", default="", help="profile only this named graph")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args(argv)

    run = (endpoint_runner(args.endpoint) if args.endpoint
           else store_runner(args.store) if args.store else file_runner(args.file))
    result = profile(run, args.graph)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")
    print(f"wrote {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
