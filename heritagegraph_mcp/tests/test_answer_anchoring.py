"""A generated query's answer must be tied to the question, and the LLM's
choice of entity must be one the question names."""

from test_nlq import PFX, ScriptedLLM, engine, run

from heritagegraph_mcp.sparql_guard import answer_problems

R = "https://cair-nepal.org/heritagegraph/resource/"
ARANIKO = {"iri": R + "person/88", "label": "Araniko"}


# -- the check -----------------------------------------------------------------------

def test_an_answer_bound_only_inside_optional_is_flagged():
    # "Who founded Boudhanath?": every row matches, so the result is whatever exists.
    q = PFX + ("SELECT ?founder WHERE { VALUES ?b { <" + R + "structure/147> } "
               "OPTIONAL { ?b hg:foundedBy ?founder } OPTIONAL { ?founder rdfs:label ?l } }")
    (problem,) = answer_problems(q)
    assert "?founder" in problem and "OPTIONAL" in problem


def test_a_named_entity_used_only_inside_optional_is_flagged():
    # "Which temples did Araniko design?": the temples ignore Araniko.
    q = PFX + ("SELECT ?temple WHERE { ?temple a hg:ArchitecturalStructure . "
               "OPTIONAL { ?temple hg:designedBy <" + R + "person/88> } }")
    (problem,) = answer_problems(q, [ARANIKO])
    assert "Araniko" in problem


def test_a_tied_answer_passes():
    q = PFX + ("SELECT ?temple ?label WHERE { ?temple hg:designedBy <" + R + "person/88> . "
               "OPTIONAL { ?temple rdfs:label ?label } }")
    assert answer_problems(q, [ARANIKO]) == []


def test_an_entity_matched_by_label_counts():
    q = PFX + ("SELECT ?guthi WHERE { ?f a hg:Festival ; rdfs:label ?fl ; hg:performedByGroup ?guthi . "
               "FILTER(LCASE(STR(?fl)) = \"ghode jatra\") }")
    assert answer_problems(q, [{"iri": R + "festival/9", "label": "Ghode Jatra"}]) == []


def test_counts_and_other_forms_pass():
    count = PFX + "SELECT (COUNT(DISTINCT ?t) AS ?n) WHERE { ?t a hg:ArchitecturalStructure }"
    assert answer_problems(count) == []
    assert answer_problems(PFX + "ASK { OPTIONAL { ?s ?p ?o } }") == []
    assert answer_problems("not sparql") == []


# -- in the generate-and-repair loop ----------------------------------------------------

def test_an_unanchored_query_is_sent_back_for_repair(tmp_path):
    loose = PFX + ("SELECT DISTINCT ?t ?tLabel WHERE { OPTIONAL { ?e hg:enshrinedDeity ?d ; "
                   "hg:enshrinedInStructure ?t } OPTIONAL { ?t rdfs:label ?tLabel } }")
    tied = PFX + ("SELECT DISTINCT ?t ?tLabel WHERE { ?e hg:enshrinedDeity ?d ; hg:enshrinedInStructure ?t . "
                  "?d rdfs:label ?dl . FILTER(CONTAINS(LCASE(STR(?dl)), \"taleju\")) "
                  "OPTIONAL { ?t rdfs:label ?tLabel } }")
    llm = ScriptedLLM(gens=[loose, tied])
    eng, *_ = engine(tmp_path)
    out = run(eng.ask("In which building is the goddess Taleju installed?", llm, 50))
    assert out["ok"] and out["source"] == "generated" and out["generation_attempts"] == 2
    assert "outside OPTIONAL" in llm.calls[-2][1]


def test_only_unanchored_queries_means_no_answer(tmp_path):
    loose = PFX + "SELECT ?x WHERE { OPTIONAL { ?x hg:enshrinedDeity ?d } }"
    eng, *_ = engine(tmp_path, gen_max_attempts=2)
    out = run(eng.ask("Who painted the ceiling of the Taleju Temple?", ScriptedLLM(gens=[loose, loose]), 50))
    assert not out["ok"]


# -- the LLM's choice of entity ------------------------------------------------------------

def test_name_fit_takes_whole_words_only():
    from heritagegraph_mcp.nlq import name_fits

    assert name_fits("Which temples are dedicated to Akash Bhairav?", "Akash Bhairav")
    assert name_fits("Which temples are dedicated to Bhairav?", "Akash Bhairav")
    assert not name_fits("Which temples are dedicated to Kali?", "Bhadrakali")
    assert not name_fits("Which temples are dedicated to the goddess?", "Bhadrakali")


def test_the_llm_cannot_answer_kali_with_bhadrakali():
    from pathlib import Path

    from heritagegraph_mcp.config import Settings
    from heritagegraph_mcp.kg import LocalGraphBackend
    from heritagegraph_mcp.nlq import NLQueryEngine
    from heritagegraph_mcp.ontology import OntologyIndex
    from heritagegraph_mcp.qa_queries import load_query_pack
    from heritagegraph_mcp.qa_registry import QARegistry
    from heritagegraph_mcp.ratelimit import DailyBudget
    from heritagegraph_mcp.sparql_guard import SparqlGuard

    root = Path(__file__).resolve().parents[1]
    onto = OntologyIndex([str(root / "data" / "HeritageGraph.ttl"),
                          str(root / "data" / "platform" / "HeritageGraph-platform.ttl")])
    onto.load_profile(str(root / "data" / "platform" / "graph-profile.json"))
    reg = QARegistry()
    load_query_pack(reg, root / "queries" / "platform.rq")
    hg = "https://cair-nepal.org/heritagegraph/"
    guard = SparqlGuard(onto.vocabulary, [hg, "http://www.cidoc-crm.org/cidoc-crm/"], [R])
    kg = LocalGraphBackend([str(root / "tests" / "fixtures" / "platform-sample.ttl")])
    eng = NLQueryEngine(Settings(), onto, reg, guard, kg, DailyBudget(10))
    llm = ScriptedLLM(route='{"query_id": "structures_dedicated_to", "params": {"deity": "' + R + 'deity/58"}}',
                      gens=["# UNANSWERABLE: no deity named Kali in the graph"])
    out = run(eng.ask("Which temples are dedicated to Kali?", llm, 50))
    assert not out["ok"]
    assert any("does not name" in n for n in out["notes"])
