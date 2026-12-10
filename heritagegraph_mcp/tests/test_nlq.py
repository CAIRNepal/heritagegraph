"""End-to-end NL pipeline with a scripted LLM (no network)."""
import asyncio
from pathlib import Path

from heritagegraph_mcp.config import Settings
from heritagegraph_mcp.kg import LocalGraphBackend
from heritagegraph_mcp.learned import LearnedStore
from heritagegraph_mcp.nlq import GEN_SYSTEM, ROUTE_SYSTEM, NLQueryEngine
from heritagegraph_mcp.ontology import OntologyIndex
from heritagegraph_mcp.qa_queries import build_registry
from heritagegraph_mcp.ratelimit import DailyBudget
from heritagegraph_mcp.sparql_guard import SparqlGuard

D = Path(__file__).resolve().parents[1] / "data"
HG = "https://cair-nepal.org/heritagegraph/"
PFX = f"PREFIX hg: <{HG}>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\n"


class ScriptedLLM:
    name = "scripted"

    def __init__(self, route=None, gens=(), answer="ANSWER"):
        self.route, self.gens, self.answer = route, list(gens), answer
        self.calls = []

    async def complete(self, system, user, max_tokens=1500):
        self.calls.append((system, user))
        if system == ROUTE_SYSTEM:
            return self.route or '{"query_id": null}'
        if system == GEN_SYSTEM:
            return f"```sparql\n{self.gens.pop(0)}\n```"
        return self.answer


def engine(tmp_path, **kw):
    s = Settings()
    for k, v in kw.items():
        setattr(s, k, v)
    onto = OntologyIndex(str(D / "HeritageGraph.ttl"), str(D / "HeritageGraph.shacl.ttl"))
    reg = build_registry(str(D / "cq-abox-32.rq"))
    dep = {i: onto.terms[i].replaced_by for i in onto.deprecated}
    guard = SparqlGuard(onto.vocabulary, s.checked_namespaces, s.instance_prefixes, deprecated=dep)
    kg = LocalGraphBackend([str(D / "HeritageGraph.ttl"), str(D / "kathmandu-mini-abox.ttl")])
    store = LearnedStore(str(tmp_path / "learned.jsonl"))
    return NLQueryEngine(s, onto, reg, guard, kg, DailyBudget(100), store), reg, store


def run(c):
    return asyncio.run(c)


def test_direct_lexical_route_needs_no_llm(tmp_path):
    eng, *_ = engine(tmp_path)
    out = run(eng.ask("Which person served as Kumari, for which period, at which residence?", None, 50))
    assert out["ok"] and out["source"] == "canned:cq26" and out["rows"]


def test_out_of_set_question_is_generated_and_repaired(tmp_path):
    bad = PFX + "SELECT ?t WHERE { ?e hg:enshrinedDeit ?d ; hg:enshrinedInStructure ?t }"
    good = PFX + ("SELECT DISTINCT ?t ?tLabel WHERE { ?e hg:enshrinedDeity ?d ; hg:enshrinedInStructure ?t . "
                  "?d rdfs:label ?dl . FILTER(CONTAINS(LCASE(STR(?dl)), \"taleju\")) "
                  "OPTIONAL { ?t rdfs:label ?tLabel } }")
    llm = ScriptedLLM(gens=[bad, good], answer="Taleju is enshrined in the Taleju Temple.")
    eng, reg, store = engine(tmp_path)
    out = run(eng.ask("In which building is the goddess Taleju installed?", llm, 50))
    assert out["ok"] and out["source"] == "generated", out
    assert out["generation_attempts"] == 2 and out["rows"]
    # the repair prompt carried the guard's suggestion back to the model
    assert "enshrinedDeity" in llm.calls[-2][1]
    assert store.list("pending") and reg.get(store.list("pending")[0]["id"]) is None


def test_auto_learn_makes_generated_query_routable(tmp_path):
    q = PFX + "SELECT DISTINCT ?g ?l WHERE { ?g a/rdfs:subClassOf* hg:Guthi . OPTIONAL { ?g rdfs:label ?l } }"
    eng, reg, store = engine(tmp_path, auto_learn=True)
    out = run(eng.ask("List every guthi trust recorded", ScriptedLLM(gens=[q]), 50))
    assert out["ok"] and reg.get(store.list("approved")[0]["id"]) is not None


def test_unanswerable_is_reported(tmp_path):
    eng, *_ = engine(tmp_path)
    llm = ScriptedLLM(gens=["# UNANSWERABLE: no weather data in the ontology"])
    out = run(eng.ask("What will the weather be in Patan tomorrow?", llm, 50))
    assert not out["ok"] and "weather" in out["detail"]


def test_mode_predefined_never_generates(tmp_path):
    eng, *_ = engine(tmp_path, nl_mode="predefined")
    llm = ScriptedLLM(gens=["SELECT * WHERE { ?s ?p ?o }"])
    out = run(eng.ask("What will the weather be in Patan tomorrow?", llm, 50))
    assert not out["ok"] and not any(c[0] == GEN_SYSTEM for c in llm.calls)


def test_nepali_label_linking(tmp_path):
    eng, *_ = engine(tmp_path)
    ents = run(eng.link_entities("Which festivals involve Kumari?"))
    assert any("Kumari" in e["label"] for e in ents)
