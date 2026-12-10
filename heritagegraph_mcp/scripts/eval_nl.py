#!/usr/bin/env python3
"""Evaluate natural-language answering beyond the predefined queries.

Suites
  blind-cq   Ask each of the 32 competency questions with the CQ queries REMOVED
             from the library (generation only sees the ontology, SHACL shapes and
             the starter pack), and score the returned values against the frozen
             expected answers (tests/cq_expected.json): value recall, and exact
             match of the answer set.
  held-out   Ask the expert questions in data/held_out_cqs.csv (bundled) and write
             answers next to the gold answers for manual grading (a/b/c).

Needs an LLM (HG_LLM_PROVIDER etc.). Example:
  HG_LLM_PROVIDER=anthropic HG_LLM_API_KEY=... python scripts/eval_nl.py blind-cq
  python scripts/eval_nl.py held-out
"""

import argparse
import asyncio
import csv
import json
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from heritagegraph_mcp.config import Settings  # noqa: E402
from heritagegraph_mcp.kg import make_backend  # noqa: E402
from heritagegraph_mcp.learned import LearnedStore  # noqa: E402
from heritagegraph_mcp.llm import make_llm  # noqa: E402
from heritagegraph_mcp.nlq import NLQueryEngine  # noqa: E402
from heritagegraph_mcp.ontology import OntologyIndex  # noqa: E402
from heritagegraph_mcp.qa_queries import build_registry, load_competency_questions  # noqa: E402
from heritagegraph_mcp.qa_registry import QARegistry  # noqa: E402
from heritagegraph_mcp.ratelimit import DailyBudget  # noqa: E402
from heritagegraph_mcp.sparql_guard import SparqlGuard  # noqa: E402


def short(v) -> str:
    if isinstance(v, dict):
        v = v["iri"]
    v = str(v)
    if v.startswith("http"):
        v = re.split(r"/(?=[^/]*$)", v)[-1]
    return v


def engine(s: Settings, with_cqs: bool):
    onto = OntologyIndex(s.ontology_files, s.shapes_file)
    reg = build_registry(s.cq_file if with_cqs else "", s.query_packs)
    dep = {i: onto.terms[i].replaced_by for i in onto.deprecated}
    guard = SparqlGuard(onto.vocabulary, s.checked_namespaces, s.instance_prefixes, deprecated=dep)
    store = LearnedStore(str(Path(tempfile.mkdtemp()) / "eval.jsonl"))
    return NLQueryEngine(s, onto, reg, guard, make_backend(s), DailyBudget(0), store)


async def blind_cq(s: Settings, out: Path) -> None:
    s.nl_mode, s.auto_learn = "generate", False
    eng = engine(s, with_cqs=False)
    llm = make_llm(s)
    cqs = QARegistry()
    cqs.register_category("competency", "x")
    load_competency_questions(cqs, s.cq_file)
    expected = json.loads((ROOT / "data" / "cq_expected.json").read_text())
    rows_out, exact, recall_sum = [], 0, 0.0
    for q in sorted(cqs.all(), key=lambda q: int(q.id[2:])):
        exp = {short(v) for row in expected[q.id.upper()]["expected"] for v in row if v is not None}
        res = await eng.ask(q.question, llm, 500, synthesize=False)
        got = {short(v) for r in res.get("rows", []) for v in r.values()} if res.get("ok") else set()
        rec = len(exp & got) / len(exp) if exp else (1.0 if not got else 0.0)
        ok = exp <= got and (bool(exp) or not got)
        exact += ok
        recall_sum += rec
        rows_out.append({"cq": q.id, "question": q.question, "ok": res.get("ok"), "value_recall": round(rec, 3),
                         "covers_expected": ok, "rows": res.get("row_count", 0),
                         "attempts": res.get("generation_attempts", ""), "sparql": res.get("sparql", ""),
                         "detail": res.get("detail", "")})
        print(f"{q.id:5} recall={rec:.2f} covers={ok} rows={res.get('row_count', 0)}")
    n = len(rows_out)
    print(f"\nblind-cq: {exact}/{n} cover the expected answer set; mean value recall {recall_sum / n:.3f}")
    _write(out, rows_out)


async def held_out(s: Settings, path: Path, out: Path) -> None:
    eng = engine(s, with_cqs=True)
    llm = make_llm(s)
    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    if not rows:
        print(f"{path} has no questions yet (header only).")
        return
    res_rows = []
    for r in rows:
        res = await eng.ask(r["question"], llm, 200)
        res_rows.append({"cq_id": r["cq_id"], "question": r["question"], "gold_answer": r.get("gold_answer", ""),
                         "answer": res.get("answer") or res.get("detail"), "source": res.get("source", ""),
                         "sparql": res.get("sparql", ""), "grade": ""})
        print(r["cq_id"], res.get("source", res.get("detail", ""))[:80])
    _write(out, res_rows)


def _write(path: Path, rows) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(f"wrote {path}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("suite", choices=["blind-cq", "held-out"])
    ap.add_argument("--csv", type=Path, default=ROOT / "data" / "held_out_cqs.csv",
                    help="questions for the held-out suite (default: bundled data/held_out_cqs.csv)")
    ap.add_argument("--out", type=Path, default=None)
    a = ap.parse_args()
    s = Settings()
    if not s.llm_enabled() or s.llm_provider == "sampling":
        sys.exit("Set HG_LLM_PROVIDER (anthropic or openai) to evaluate generation.")
    if a.suite == "blind-cq":
        asyncio.run(blind_cq(s, a.out or Path("eval_blind_cq.csv")))
    else:
        asyncio.run(held_out(s, a.csv, a.out or Path("eval_held_out.csv")))


if __name__ == "__main__":
    main()
