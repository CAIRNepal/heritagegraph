import json
from pathlib import Path

import pytest

from heritagegraph_mcp.kg import LocalGraphBackend
from heritagegraph_mcp.learned import LearnedStore
from heritagegraph_mcp.ontology import OntologyIndex
from heritagegraph_mcp.qa_queries import build_registry
from heritagegraph_mcp.ratelimit import DailyBudget, TokenBucketLimiter, caller_key
from heritagegraph_mcp.sparql_guard import QueryRejected, SparqlGuard

D = Path(__file__).resolve().parents[1] / "data"
HG = "https://cair-nepal.org/heritagegraph/"


@pytest.fixture(scope="module")
def onto():
    return OntologyIndex(str(D / "HeritageGraph.ttl"), str(D / "HeritageGraph.shacl.ttl"))


@pytest.fixture(scope="module")
def guard(onto):
    dep = {i: onto.terms[i].replaced_by for i in onto.deprecated}
    return SparqlGuard(onto.vocabulary, [HG, "http://www.cidoc-crm.org/cidoc-crm/"],
                       [HG + "example/"], deprecated=dep)


@pytest.fixture(scope="module")
def kg():
    return LocalGraphBackend([str(D / "HeritageGraph.ttl"), str(D / "kathmandu-mini-abox.ttl")])


def test_ontology_index(onto):
    st = onto.stats()
    assert st["class"] > 60 and st["classes_with_shapes"] > 50
    assert onto.get("hg:Temple").shape_props
    assert all(not t.deprecated for t in onto.search("kumari tenures", k=20))


def test_guard_rejects_hallucinated_term_with_suggestion(guard):
    with pytest.raises(QueryRejected) as e:
        guard.check(f"PREFIX hg: <{HG}> SELECT ?d WHERE {{ ?e hg:enshrinedDeit ?d }}")
    assert any("enshrinedDeity" in h for h in e.value.hints)


@pytest.mark.parametrize("q", [
    "INSERT DATA { <a:b> <a:c> <a:d> }",
    "DROP ALL",
    "SELECT * WHERE { SERVICE <http://evil.example/sparql> { ?s ?p ?o } }",
])
def test_guard_blocks_writes_and_federation(guard, q):
    with pytest.raises(QueryRejected):
        guard.check(q)


def test_guard_deprecated_rejected_for_generated(guard, onto):
    dep = next(i for i in onto.deprecated if onto.terms[i].kind == "object_property")
    with pytest.raises(QueryRejected):
        guard.check(f"SELECT ?o WHERE {{ ?s <{dep}> ?o }}", allowed_forms=("SELECT", "ASK"))


def test_limit_enforced_and_clamped(guard):
    c = guard.check("SELECT ?s WHERE { ?s ?p ?o }", limit=10)
    assert c.sparql.rstrip().endswith("LIMIT 10")
    c = guard.check("SELECT ?s WHERE { ?s ?p ?o } LIMIT 100000", limit=10)
    assert "LIMIT 10" in c.sparql and "100000" not in c.sparql


def test_all_competency_questions_run(guard, kg):
    reg = build_registry(str(D / "cq-abox-32.rq"))
    expected = json.loads((D / "cq_expected.json").read_text())
    cqs = [q for q in reg.all() if q.category == "competency"]
    assert len(cqs) == 32
    for q in cqs:
        res = kg.query(guard.check(q.render(), limit=500).sparql)
        # The ontology's harness also folds owl:sameAs aliases, so >= not ==.
        assert len(res["rows"]) >= len(expected[q.id.upper()]["expected"]), q.id


def test_query_pack_and_params(tmp_path, guard, kg):
    reg = build_registry(str(D / "cq-abox-32.rq"), [str(Path(__file__).resolve().parents[1] / "queries")])
    q = reg.get("temples_by_deity")
    res = kg.query(guard.check(q.render(q.example), limit=50).sparql)
    assert res["rows"]
    with pytest.raises(ValueError):
        q.render({"deity": "> } DROP ALL #"})


def test_learned_store_roundtrip(tmp_path):
    reg = build_registry(str(D / "cq-abox-32.rq"))
    s = LearnedStore(str(tmp_path / "l.jsonl"))
    rec = s.add("Which temples are pagodas?", "SELECT ?s WHERE {{ ?s ?p ?o }}", 3, "pending", "generated")
    assert s.list("pending") and not s.list("approved")
    s.add(rec["question"], rec["sparql"], 3, "approved", "curated", rec["id"])
    s2 = LearnedStore(str(tmp_path / "l.jsonl"))
    assert s2.register_approved(reg) == 1 and reg.get(rec["id"]) is not None
    # an approved query is never demoted by a later generated run
    assert s2.add(rec["question"], "SELECT 1", 0, "pending", "generated", rec["id"])["status"] == "approved"


def test_token_bucket():
    t = [0.0]
    lim = TokenBucketLimiter({"nl": 3}, 60, clock=lambda: t[0])
    assert [lim.check("a", "nl").allowed for _ in range(4)] == [True, True, True, False]
    assert lim.check("b", "nl").allowed           # callers are independent
    t[0] += 20                                     # 20s refills one token (3 per 60s)
    assert lim.check("a", "nl").allowed and not lim.check("a", "nl").allowed


def test_caller_key_trusts_xff_only_from_proxy():
    h = {"x-forwarded-for": "6.6.6.6, 1.2.3.4"}
    assert caller_key(h, "9.9.9.9", ["10.0.0.0/8"]) == "ip:9.9.9.9"
    assert caller_key(h, "10.0.1.5", ["10.0.0.0/8"]) == "ip:1.2.3.4"
    assert caller_key({"authorization": "Bearer abc"}, "9.9.9.9", [], keys=["abc"]).startswith("key:")
    assert caller_key({}, None, []) == "local"


def test_daily_budget():
    b = DailyBudget(2, clock=lambda: 0)
    assert b.take() and b.take() and not b.take()


def test_daily_budget_use_resets_when_the_day_turns():
    now = [0.0]
    b = DailyBudget(5, clock=lambda: now[0])
    b.take()
    b.take()
    assert b.used == 2
    now[0] = 86400 + 1   # next UTC day, before any new call
    assert b.used == 0
    assert b.take() and b.used == 1


def test_a_made_up_bearer_token_does_not_get_its_own_bucket():
    # A public server has no keys; a fresh token per call must not reset the limit.
    for tok in ("a", "b", "c"):
        assert caller_key({"authorization": f"Bearer {tok}"}, "9.9.9.9", []) == "ip:9.9.9.9"
    assert caller_key({"authorization": "Bearer wrong"}, "9.9.9.9", [], keys=["abc"]) == "ip:9.9.9.9"
    a = caller_key({"authorization": "Bearer abc"}, "9.9.9.9", [], keys=["abc", "def"])
    b = caller_key({"authorization": "Bearer def"}, "9.9.9.9", [], keys=["abc", "def"])
    assert a.startswith("key:") and b.startswith("key:") and a != b and "abc" not in a
