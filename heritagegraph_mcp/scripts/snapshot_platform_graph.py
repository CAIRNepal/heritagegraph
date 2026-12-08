#!/usr/bin/env python3
"""Freeze the platform's published graph, as its API serves it, for evaluation.

    python scripts/snapshot_platform_graph.py http://127.0.0.1:8000 eval/platform/kg-graph.json

Reads GET /api/v1/cidoc/kg/graph/?scope=reviewed&include_lux=none. That view
is built by the platform's own code from the store, not by this server's
queries, so answers computed from the snapshot are an independent check on
what the server returns. Keeps only what the gold answers need: each node's
id, types and labels, and each edge's source, predicate and target.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path
from typing import Any, Dict

import httpx


def slim(graph: Dict[str, Any], source: str, today: str) -> Dict[str, Any]:
    nodes = sorted(({"id": n["id"], "types": sorted(n.get("types") or []),
                     "labels": n.get("labels") or ({"en": n["label"]} if n.get("label") else {})}
                    for n in graph.get("nodes", []) if n.get("id")), key=lambda n: n["id"])
    edges = sorted(({"source": e["source"], "predicate": e["predicate"], "target": e["target"]}
                    for e in graph.get("edges", []) if e.get("source") and e.get("target")),
                   key=lambda e: (e["source"], e["predicate"], e["target"]))
    return {"source": source, "graph": graph.get("graph"), "scope": graph.get("scope"),
            "taken_on": today, "nodes": nodes, "edges": edges}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("api", help="platform API origin, e.g. http://127.0.0.1:8000")
    ap.add_argument("out", type=Path)
    args = ap.parse_args(argv)
    url = args.api.rstrip("/") + "/api/v1/cidoc/kg/graph/"
    r = httpx.get(url, params={"scope": "reviewed", "include_lux": "none"}, timeout=120)
    r.raise_for_status()
    snap = slim(r.json(), url, dt.date.today().isoformat())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(snap, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(snap['nodes'])} nodes, {len(snap['edges'])} edges -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
