#!/usr/bin/env python3
"""Evaluate hg_ask on the platform's published graph.

    HG_KG_BACKEND=sparql HG_SPARQL_ENDPOINT=http://127.0.0.1:8000/api/v1/sparql/ \\
        python scripts/eval_platform.py --label no-llm

Asks every question in eval/platform/questions.json through the same engine
the server runs (server.State, so the same ontology, profile, query packs,
guard and LLM settings), and scores the answer against gold answers computed
from the graph snapshot by platform_gold.py.

Scoring
  list questions  The answer is the set of record IRIs in the result rows,
                  minus the entities the question names. Precision, recall
                  and exact match against the gold set.
  count           Correct when a number in the rows equals the gold count.
  decline         Correct when the server declines or returns no rows: the
                  graph holds no answer, so any row is invented.

Writes eval/platform/results/<label>.jsonl (one line per question) and
<label>.md (the summary). Needs the platform backend running; an LLM only if
HG_LLM_PROVIDER is set.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Set
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from platform_gold import Graph, entities, resolve  # noqa: E402

RESOURCE = "https://cair-nepal.org/heritagegraph/resource/"
EVAL = ROOT / "eval" / "platform"


# --------------------------------------------------------------------------- #
# scoring (pure functions)
# --------------------------------------------------------------------------- #

def answer_iris(rows: Iterable[Dict[str, Any]], named: Iterable[str] = ()) -> Set[str]:
    """Record IRIs in the result rows, without the entities the question named."""
    out: Set[str] = set()
    for row in rows or ():
        for v in row.values():
            iri = v.get("iri") if isinstance(v, dict) else v
            if isinstance(iri, str) and iri.startswith(RESOURCE):
                out.add(iri)
    return out - set(named)


def numbers(rows: Iterable[Dict[str, Any]]) -> List[float]:
    out = []
    for row in rows or ():
        for v in row.values():
            v = v.get("label", v.get("iri")) if isinstance(v, dict) else v
            try:
                out.append(float(v))
            except (TypeError, ValueError):
                pass
    return out


def score(category: str, gold: Any, result: Dict[str, Any], named: Iterable[str] = ()) -> Dict[str, Any]:
    rows = (result.get("rows") or []) if result.get("ok") else []
    if category == "decline":
        return {"correct": not rows, "invented_rows": len(rows)}
    if category == "count":
        nums = numbers(rows)
        return {"correct": any(n == gold for n in nums), "numbers": nums[:5]}
    got = answer_iris(rows, named)
    hit = len(got & gold)
    p = hit / len(got) if got else 0.0
    r = hit / len(gold) if gold else 0.0
    return {"correct": got == gold, "precision": round(p, 3), "recall": round(r, 3),
            "f1": round(2 * p * r / (p + r), 3) if p + r else 0.0,
            "missing": sorted(gold - got)[:10], "extra": sorted(got - gold)[:10],
            "answer_size": len(got), "gold_size": len(gold)}


_LLM_FAILURE = ("LLM routing unavailable", "LLM error", "LLM timed out", "Could not reach the LLM",
                "LLM gave no answer", "budget")


def llm_failed(result: Dict[str, Any]) -> bool:
    """The LLM was asked and did not answer (rate limit, timeout, error), so the
    question fell back to the no-LLM path: its score does not measure the LLM."""
    text = " ".join([str(result.get("detail") or "")] + [str(n) for n in result.get("notes") or []])
    return any(m in text for m in _LLM_FAILURE)


def summarise(results: List[Dict[str, Any]]) -> Dict[str, Any]:
    by: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for r in results:
        by[r["category"]].append(r)

    def block(rs: List[Dict[str, Any]]) -> Dict[str, Any]:
        lists = [r for r in rs if "precision" in r["score"]]
        out = {"questions": len(rs), "correct": sum(r["score"]["correct"] for r in rs),
               "llm_failures": sum(1 for r in rs if r.get("llm_failed")),
               "answered": sum(1 for r in rs if r["ok"] and r["row_count"]),
               "sources": dict(sorted(_count(r["source"] or "none" for r in rs).items()))}
        if lists:
            out["mean_precision"] = round(sum(r["score"]["precision"] for r in lists) / len(lists), 3)
            out["mean_recall"] = round(sum(r["score"]["recall"] for r in lists) / len(lists), 3)
        return out

    return {"overall": block(results), "by_category": {c: block(rs) for c, rs in sorted(by.items())}}


def _count(xs: Iterable[str]) -> Dict[str, int]:
    out: Dict[str, int] = defaultdict(int)
    for x in xs:
        out[x.split(":")[0] if x.startswith("canned:") else x] += 1
    return dict(out)


def markdown(label: str, meta: Dict[str, Any], summary: Dict[str, Any], results: List[Dict[str, Any]]) -> str:
    o = summary["overall"]
    lines = [f"# Platform evaluation: {label}", "",
             f"- Run on {meta['date']} against `{meta['endpoint']}` ({meta['triples']} triples in "
             f"`{meta['graph']}`); gold from the snapshot taken {meta['snapshot_taken_on']}.",
             f"- LLM: {meta['llm']}. NL mode: {meta['nl_mode']}.",
             f"- **{o['correct']} of {o['questions']} correct**; {o['answered']} answered with rows."
             + (f" The LLM failed on {o['llm_failures']} question(s), which fell back to no LLM."
                if o.get("llm_failures") else ""), "",
             "| Category | Questions | Correct | Answered | Mean precision | Mean recall | Sources |",
             "| --- | --- | --- | --- | --- | --- | --- |"]
    for c, b in summary["by_category"].items():
        src = ", ".join(f"{k} {v}" for k, v in b["sources"].items())
        lines.append(f"| {c} | {b['questions']} | {b['correct']} | {b['answered']} | "
                     f"{b.get('mean_precision', '')} | {b.get('mean_recall', '')} | {src} |")
    lines += ["", "| Id | Question | Source | Rows | Correct | Detail |", "| --- | --- | --- | --- | --- | --- |"]
    for r in results:
        s = r["score"]
        if "precision" in s:
            detail = f"P {s['precision']} R {s['recall']} ({s['answer_size']}/{s['gold_size']})"
        elif r["category"] == "count":
            detail = f"gold {r['gold']}, numbers {s['numbers']}"
        else:
            detail = f"{s['invented_rows']} rows"
        lines.append(f"| {r['id']} | {r['question']} | {r['source'] or 'none'} | {r['row_count']} | "
                     f"{'yes' if s['correct'] else 'no'} | {detail} |")
    return "\n".join(lines) + "\n"


# --------------------------------------------------------------------------- #
# running
# --------------------------------------------------------------------------- #

async def run(label: str, limit: int, only: Optional[str], questions: Path = EVAL / "questions.json") -> int:
    import datetime as dt

    import anyio

    from heritagegraph_mcp import server

    st = server.State()
    graph = Graph.load(EVAL / "kg-graph.json")
    doc = json.loads(Path(questions).read_text(encoding="utf-8"))
    snap = json.loads((EVAL / "kg-graph.json").read_text(encoding="utf-8"))
    results = []
    for q in doc["questions"]:
        if only and not q["id"].startswith(only):
            continue
        gold = resolve(graph, q["gold"])
        named = entities(graph, q["gold"])
        st.engine.cache = type(st.engine.cache)(1, 1)   # route every question afresh
        t0 = time.monotonic()
        try:
            out = await st.engine.ask(q["question"], st.llm, limit, synthesize=False)
        except Exception as e:  # a crash is a wrong answer, and worth seeing
            out = {"ok": False, "detail": f"{e.__class__.__name__}: {e}"}
        sc = score(q["category"], gold, out, named)
        results.append({"id": q["id"], "category": q["category"], "question": q["question"],
                        "gold": gold if isinstance(gold, int) else sorted(gold),
                        "ok": bool(out.get("ok")), "source": out.get("source"),
                        "row_count": len(out.get("rows") or []), "score": sc,
                        "seconds": round(time.monotonic() - t0, 2), "sparql": out.get("sparql"),
                        "detail": out.get("detail"), "notes": out.get("notes", []),
                        "llm_failed": llm_failed(out)})
        print(f"{q['id']:7} {'ok ' if sc['correct'] else 'NO '} {out.get('source') or '-':32} {q['question']}")
    summary = summarise(results)
    meta = {"date": dt.date.today().isoformat(), "endpoint": server.S.sparql_endpoint or "local files",
            "graph": server.S.default_graph or "default graph",
            "triples": await anyio.to_thread.run_sync(st.kg.triple_count),
            "snapshot_taken_on": snap.get("taken_on"),
            "llm": (f"{server.S.llm_provider} {server.S.llm_model}"
                    + (f" via {urlparse(server.S.llm_base_url).netloc}" if server.S.llm_base_url else "")
                    ).strip() if st.llm else "none",
            "nl_mode": server.S.nl_mode}
    outdir = EVAL / "results"
    outdir.mkdir(parents=True, exist_ok=True)
    with open(outdir / f"{label}.jsonl", "w", encoding="utf-8") as f:
        f.write(json.dumps({"meta": meta, "summary": summary}, ensure_ascii=False) + "\n")
        for r in results:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    (outdir / f"{label}.md").write_text(markdown(label, meta, summary, results), encoding="utf-8")
    o = summary["overall"]
    print(f"\n{o['correct']}/{o['questions']} correct -> {outdir / label}.md")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--label", required=True, help="name of this run, e.g. no-llm")
    ap.add_argument("--limit", type=int, default=500, help="row limit per question")
    ap.add_argument("--only", help="run only questions whose id starts with this")
    ap.add_argument("--questions", type=Path, default=EVAL / "questions.json",
                    help="question file (default eval/platform/questions.json)")
    args = ap.parse_args(argv)
    return asyncio.run(run(args.label, args.limit, args.only, args.questions))


if __name__ == "__main__":
    sys.exit(main())
