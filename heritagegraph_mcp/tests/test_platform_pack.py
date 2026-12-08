"""The platform query pack: valid, and answerable on the platform's data."""

from pathlib import Path

import pytest

from heritagegraph_mcp.config import Settings
from heritagegraph_mcp.nlq import NLQueryEngine
from heritagegraph_mcp.ontology import OntologyIndex
from heritagegraph_mcp.qa_queries import load_query_pack
from heritagegraph_mcp.qa_registry import QARegistry
from heritagegraph_mcp.ratelimit import DailyBudget
from heritagegraph_mcp.sparql_guard import SparqlGuard

ROOT = Path(__file__).resolve().parents[1]
D = ROOT / "data"
HG = "https://cair-nepal.org/heritagegraph/"
CRM = "http://www.cidoc-crm.org/cidoc-crm/"

REG = QARegistry()
load_query_pack(REG, ROOT / "queries" / "platform.rq")
IDS = [q.id for q in REG.all()]


@pytest.fixture(scope="module")
def engine():
    onto = OntologyIndex([str(D / "HeritageGraph.ttl"), str(D / "platform" / "HeritageGraph-platform.ttl")])
    onto.load_profile(str(D / "platform" / "graph-profile.json"))
    guard = SparqlGuard(onto.vocabulary, [HG, CRM], [HG + "resource/"])
    return NLQueryEngine(Settings(), onto, REG, guard, None, DailyBudget(10))


def test_pack_has_queries():
    assert len(IDS) >= 7


@pytest.mark.parametrize("qid", IDS)
def test_query_passes_the_guard(engine, qid):
    q = REG.get(qid)
    engine.guard.check(q.render(q.example or {}))


@pytest.mark.parametrize("qid", IDS)
def test_query_fits_the_platform_data(engine, qid):
    assert engine.missing_terms(REG.get(qid)) == []


@pytest.mark.parametrize("qid", IDS)
def test_required_parameters_have_an_example(qid):
    q = REG.get(qid)
    for p in q.params:
        if p.required:
            assert p.name in (q.example or {}), f"{qid}: no example for {p.name}"


@pytest.fixture(scope="module")
def sample_kg():
    from heritagegraph_mcp.kg import LocalGraphBackend

    return LocalGraphBackend([str(ROOT / "tests" / "fixtures" / "platform-sample.ttl")])


@pytest.mark.parametrize("qid", IDS)
def test_query_returns_rows_on_platform_data(sample_kg, qid):
    """Run on a sample of the platform's public graph, each query finds something."""
    q = REG.get(qid)
    result = sample_kg.query(q.render(q.example or {}))
    assert result.get("rows"), f"{qid} returned no rows"
