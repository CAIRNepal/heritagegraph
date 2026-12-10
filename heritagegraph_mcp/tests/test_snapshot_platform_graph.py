"""The graph snapshot keeps ids, types, labels and edges, in a stable order."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from snapshot_platform_graph import slim  # noqa: E402

RAW = {
    "graph": "g", "scope": "reviewed",
    "nodes": [
        {"id": "urn:b", "types": ["T2", "T1"], "label": "B", "imageUrl": "x"},
        {"id": "urn:a", "types": ["T1"], "label": "A", "labels": {"en": "A", "ne": "ए"}},
        {"label": "no id"},
    ],
    "edges": [
        {"source": "urn:b", "predicate": "p", "target": "urn:a", "provenance": {"citation": "..."}},
        {"source": "urn:a", "predicate": "p", "target": "urn:b"},
        {"source": "", "predicate": "p", "target": "urn:a"},
    ],
}


def test_slim_keeps_what_gold_answers_need_in_order():
    s = slim(RAW, "http://api/kg/graph/", "2026-12-08")
    assert [n["id"] for n in s["nodes"]] == ["urn:a", "urn:b"]
    assert s["nodes"][1] == {"id": "urn:b", "types": ["T1", "T2"], "labels": {"en": "B"}}
    assert s["nodes"][0]["labels"]["ne"] == "ए"
    assert s["edges"] == [{"source": "urn:a", "predicate": "p", "target": "urn:b"},
                          {"source": "urn:b", "predicate": "p", "target": "urn:a"}]
    assert s["taken_on"] == "2026-12-08" and s["graph"] == "g"
