"""The platform evaluation, offline: no answer may get worse without notice.

Runs every question in eval/platform/questions.json through the engine the
server builds (same ontology, profile, query packs and guard), against the
exported graph/public, with no LLM, and checks the score has not dropped
below the last recorded run (results/final-no-llm.md: 35 of 40).
"""

import asyncio
import gzip
import json
import sys
from pathlib import Path

import pytest

from heritagegraph_mcp.config import Settings
from heritagegraph_mcp.kg import LocalGraphBackend
from heritagegraph_mcp.learned import LearnedStore
from heritagegraph_mcp.nlq import NLQueryEngine
from heritagegraph_mcp.ontology import OntologyIndex
from heritagegraph_mcp.qa_queries import build_registry
from heritagegraph_mcp.ratelimit import DailyBudget
from heritagegraph_mcp.sparql_guard import SparqlGuard

ROOT = Path(__file__).resolve().parents[1]
EVAL = ROOT / "eval" / "platform"
sys.path.insert(0, str(ROOT / "scripts"))
from eval_platform import score  # noqa: E402
from platform_gold import Graph, entities, resolve  # noqa: E402

RECORDED = 35   # final-no-llm


@pytest.fixture(scope="module")
def engine(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("graph")
    nt = tmp / "graph-public.nt"
    nt.write_bytes(gzip.decompress((EVAL / "graph-public.nt.gz").read_bytes()))
    s = Settings()
    s.llm_provider = "none"
    s.graph_profile = str(ROOT / "data" / "platform" / "graph-profile.json")
    onto = OntologyIndex(s.ontology_files, s.shapes_file)
    onto.load_profile(s.graph_profile)
    reg = build_registry(s.cq_file, s.query_packs)
    dep = {i: onto.terms[i].replaced_by for i in onto.deprecated}
    guard = SparqlGuard(onto.vocabulary, s.checked_namespaces, s.instance_prefixes, s.max_query_chars, dep)
    kg = LocalGraphBackend([str(nt)])
    return NLQueryEngine(s, onto, reg, guard, kg, DailyBudget(0), LearnedStore(str(tmp / "learned.jsonl")))


def test_the_exported_graph_is_the_snapshot_the_gold_answers_use(engine):
    snap = Graph.load(EVAL / "kg-graph.json")
    res = engine.kg.query("SELECT (COUNT(DISTINCT ?s) AS ?n) WHERE { ?s a ?t }")
    assert int(res["rows"][0]["n"]["value"]) >= len(snap.nodes)


def test_the_main_questions_score_no_worse_than_recorded(engine):
    g = Graph.load(EVAL / "kg-graph.json")
    qs = json.loads((EVAL / "questions.json").read_text(encoding="utf-8"))["questions"]
    wrong = []
    for q in qs:
        engine.cache = type(engine.cache)(1, 1)
        out = asyncio.run(engine.ask(q["question"], None, 500, synthesize=False))
        if not score(q["category"], resolve(g, q["gold"]), out, entities(g, q["gold"]))["correct"]:
            wrong.append(q["id"])
    correct = len(qs) - len(wrong)
    assert correct >= RECORDED, f"{correct}/{len(qs)} correct; wrong: {wrong}"
