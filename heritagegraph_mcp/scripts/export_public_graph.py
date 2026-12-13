#!/usr/bin/env python3
"""Export the platform's published graph as gzipped N-Triples, for offline tests.

    python scripts/export_public_graph.py http://127.0.0.1:8000/api/v1/sparql/ eval/platform/graph-public.nt.gz

Reads graph/public through the CARE proxy (what anonymous visitors see), so
the export holds only published, public records. Take it together with
snapshot_platform_graph.py: the gold answers and the graph the questions run
on must come from the same store.
"""

from __future__ import annotations

import argparse
import gzip
import sys
from pathlib import Path

import httpx

GRAPH = "https://cair-nepal.org/heritagegraph/graph/public"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("endpoint", help="the platform's SPARQL proxy, e.g. http://127.0.0.1:8000/api/v1/sparql/")
    ap.add_argument("out", type=Path)
    ap.add_argument("--graph", default=GRAPH)
    args = ap.parse_args(argv)
    query = f"CONSTRUCT {{ ?s ?p ?o }} WHERE {{ GRAPH <{args.graph}> {{ ?s ?p ?o }} }}"
    r = httpx.post(args.endpoint, content=query.encode(), timeout=300,
                   headers={"Content-Type": "application/sparql-query", "Accept": "application/n-triples"})
    r.raise_for_status()
    lines = sorted({ln for ln in r.text.splitlines() if ln.strip()})
    args.out.parent.mkdir(parents=True, exist_ok=True)
    # mtime=0 keeps the file byte-identical when the graph has not changed.
    with gzip.GzipFile(args.out, "wb", mtime=0) as f:
        f.write(("\n".join(lines) + "\n").encode("utf-8"))
    print(f"{len(lines)} triples -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
