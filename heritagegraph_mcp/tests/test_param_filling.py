"""Without an LLM, hg_ask fills a query's IRI parameters from names in the question."""

import asyncio
from pathlib import Path

import pytest

from heritagegraph_mcp.config import Settings
from heritagegraph_mcp.kg import LocalGraphBackend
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
RES = HG + "resource/"
PLACE = CRM + "E53_Place"
DEITY = HG + "Deity"


def _registry():
    reg = QARegistry()
    load_query_pack(reg, ROOT / "queries" / "platform.rq")
    return reg


@pytest.fixture(scope="module")
def engine():
    onto = OntologyIndex([str(D / "HeritageGraph.ttl"), str(D / "platform" / "HeritageGraph-platform.ttl")])
    onto.load_profile(str(D / "platform" / "graph-profile.json"))
    guard = SparqlGuard(onto.vocabulary, [HG, CRM], [RES])
    kg = LocalGraphBackend([str(ROOT / "tests" / "fixtures" / "platform-sample.ttl")])
    return NLQueryEngine(Settings(), onto, _registry(), guard, kg, DailyBudget(10))


def ent(n, label, *types):
    return {"iri": RES + n, "label": label, "type": "", "types": list(types)}


# -- the pack declares ranges ---------------------------------------------------

def test_platform_pack_declares_a_range_for_each_named_iri_param():
    reg = _registry()
    q = reg.get("structures_dedicated_to")
    (deity,) = [p for p in q.params if p.name == "deity"]
    assert deity.range == ("hg:Deity",)
    assert reg.get("places_within").describe()["params"][0]["range"] == ["crm:E53_Place"]
    # a Wikidata item is not a graph entity: nothing to fill it from
    (item,) = [p for p in reg.get("record_for_wikidata_item").params if p.name == "item"]
    assert item.range == ()


def test_range_for_an_unknown_param_is_rejected(tmp_path):
    pack = tmp_path / "bad.rq"
    pack.write_text("# id: q1\n# param: place iri Place\n# range: town crm:E53_Place\n"
                    "SELECT ?s WHERE { ?s ?p {{place}} }\n")
    with pytest.raises(ValueError, match="unknown param 'town'"):
        load_query_pack(QARegistry(), pack)


def test_range_line_needs_a_class(tmp_path):
    pack = tmp_path / "bad.rq"
    pack.write_text("# id: q1\n# param: place iri Place\n# range: place\n"
                    "SELECT ?s WHERE { ?s ?p {{place}} }\n")
    with pytest.raises(ValueError, match="bad range line"):
        load_query_pack(QARegistry(), pack)


# -- choosing the entity ----------------------------------------------------------

def test_the_longest_name_written_in_the_question_wins(engine):
    q = engine.reg.get("places_within")
    ents = [ent("location/157", "Kathmandu", PLACE), ent("location/195", "Kathmandu District", PLACE)]
    params, notes = engine.fill_params(q, "Which places are inside Kathmandu District?", ents)
    assert params == {"place": RES + "location/195"}
    assert not any("Other matches" in n for n in notes)


def test_entities_of_another_class_are_ignored(engine):
    q = engine.reg.get("places_within")
    ents = [ent("structure/1", "Kathmandu", HG + "ArchitecturalStructure"),
            ent("location/157", "Kathmandu", PLACE)]
    params, _ = engine.fill_params(q, "Which places are inside Kathmandu?", ents)
    assert params == {"place": RES + "location/157"}


def test_a_partial_name_is_used_but_the_alternatives_are_named(engine):
    q = engine.reg.get("structures_dedicated_to")
    ents = [ent("deity/54", "Akash Bhairav", DEITY), ent("deity/99", "Kal Bhairav", DEITY)]
    params, notes = engine.fill_params(q, "Which temples are dedicated to Bhairav?", ents)
    assert params == {"deity": RES + "deity/54"}
    assert any("Other matches: Kal Bhairav" in n for n in notes)


def test_no_entity_of_the_right_class_means_no_fill(engine):
    q = engine.reg.get("structures_dedicated_to")
    params, notes = engine.fill_params(q, "Which temples are in Kathmandu?",
                                       [ent("location/157", "Kathmandu", PLACE)])
    assert params is None and notes == []


def test_a_param_without_a_range_is_never_guessed(engine):
    q = engine.reg.get("record_for_wikidata_item")
    params, _ = engine.fill_params(q, "Which record matches Kathmandu?",
                                   [ent("location/157", "Kathmandu", PLACE)])
    assert params is None


# -- end to end on a sample of the platform graph ------------------------------------

def ask(engine, question):
    engine.cache = type(engine.cache)(64, 60)   # each test routes afresh
    return asyncio.run(engine.ask(question, None, 50, synthesize=False))


def test_ask_without_llm_answers_a_place_question(engine):
    out = ask(engine, "Which places are inside Kathmandu District?")
    assert out["ok"], out
    assert out["source"] == "canned:places_within"
    assert out["params"] == {"place": RES + "location/195"}
    assert {r["inner"]["label"] for r in out["rows"]} >= {"Kathmandu"}


def test_ask_without_llm_answers_a_deity_question(engine):
    out = ask(engine, "Which temples are dedicated to Akash Bhairav?")
    assert out["ok"], out
    assert out["source"] == "canned:structures_dedicated_to"
    assert out["params"] == {"deity": RES + "deity/54"}
    assert out["rows"]


def test_ask_without_llm_still_declines_when_no_name_resolves(engine):
    out = ask(engine, "Which temples are dedicated to Zorblax?")
    assert not out["ok"]


def test_a_devanagari_name_is_found_whole(engine):
    ents = asyncio.run(engine.link_entities("Which deity is शिव?"))
    assert any(e["label"] == "शिव" for e in ents)


def test_a_devanagari_label_counts_as_written_in_full(engine):
    q = engine.reg.get("structures_dedicated_to")
    ents = [ent("deity/46", "शिव", DEITY), ent("deity/99", "शिवशक्ति", DEITY)]
    params, notes = engine.fill_params(q, "Which temples are dedicated to शिव?", ents)
    assert params == {"deity": RES + "deity/46"}
    assert not any("Other matches" in n for n in notes)


def test_part_of_a_word_is_not_a_name(engine):
    # "Kali" is inside "Bhadrakali" but is not that goddess: decline rather than answer for her.
    q = engine.reg.get("structures_dedicated_to")
    params, _ = engine.fill_params(q, "Which temples are dedicated to Kali?",
                                   [ent("deity/58", "Bhadrakali", DEITY)])
    assert params is None


def test_ask_does_not_answer_kali_with_bhadrakali(engine):
    out = ask(engine, "Which temples are dedicated to Kali?")
    assert not out["ok"] or RES + "deity/58" not in str(out.get("params"))


# -- counting and listing -------------------------------------------------------

def test_counting_first_moves_close_count_queries_up():
    from heritagegraph_mcp.nlq import counting_first
    from heritagegraph_mcp.qa_registry import QAQuery

    lst = QAQuery(id="lst", category="c", question="q", sparql="SELECT ?x WHERE { ?x ?p ?o }")
    cnt = QAQuery(id="cnt", category="c", question="q", sparql="SELECT (COUNT(?x) AS ?n) WHERE { ?x ?p ?o }")
    far = QAQuery(id="far", category="c", question="q", sparql="SELECT (count (?x) AS ?n) WHERE { ?x ?p ?o }")
    out = counting_first([(0.8, lst), (0.5, cnt), (0.2, far)])
    assert [q.id for _, q in out] == ["cnt", "lst", "far"]


@pytest.mark.parametrize("question,source", [
    ("How many festivals are recorded?", "canned:counts_by_type"),
    ("How many places are inside Kathmandu District?", "canned:count_places_within"),
    ("How many temples are in Kathmandu District?", "canned:count_records_in_place"),
    ("Which festivals are part of Tihar?", "canned:festival_parts"),
    ("Which religious traditions are recorded?", "canned:traditions_recorded"),
])
def test_ask_without_llm_routes_counts_and_lists(engine, question, source):
    out = ask(engine, question)
    assert out["ok"] and out["source"] == source, out.get("notes")
    assert out["rows"]


def test_a_count_of_places_is_a_number(engine):
    out = ask(engine, "How many places are inside Kathmandu District?")
    (row,) = out["rows"]
    assert int(row["places"]) > 0


def test_listing_first_moves_count_queries_down():
    from heritagegraph_mcp.nlq import listing_first
    from heritagegraph_mcp.qa_registry import QAQuery

    cnt = QAQuery(id="cnt", category="c", question="q", sparql="SELECT (COUNT(?x) AS ?n) WHERE { ?x ?p ?o }")
    lst = QAQuery(id="lst", category="c", question="q", sparql="SELECT ?x WHERE { ?x ?p ?o }")
    assert [q.id for _, q in listing_first([(0.9, cnt), (0.8, lst)])] == ["lst", "cnt"]
    assert [q.id for _, q in listing_first([(0.9, cnt), (0.4, lst)])] == ["cnt", "lst"]


def test_which_towns_lists_the_towns(engine):
    out = ask(engine, "Which towns are in Kathmandu District?")
    assert out["source"] == "canned:places_within"


def test_most_temples_still_gets_the_counts(engine):
    out = ask(engine, "Which deities have the most temples?")
    assert out["source"] == "canned:deities_with_temples"


# -- diacritics -------------------------------------------------------------------

@pytest.mark.parametrize("typed,label", [("theravada", "Theravāda"), ("avalokitesvara", "Avalokiteśvara"),
                                         ("manjusri", "Mañjuśrī"), ("pashupati", "Pashupati")])
def test_a_name_typed_without_diacritics_matches_its_label(typed, label):
    import re

    from heritagegraph_mcp.nlq import accent_pattern

    assert re.search(accent_pattern(typed), label, re.I)


def test_a_label_with_diacritics_counts_as_written_in_full(engine):
    q = engine.reg.get("records_of_tradition")
    ents = [ent("tradition/53", "Theravāda", HG + "ReligiousTradition")]
    params, notes = engine.fill_params(q, "Which temples follow Theravada?", ents)
    assert params == {"tradition": RES + "tradition/53"}
    assert not any("Other matches" in n for n in notes)


def test_devanagari_is_not_folded():
    from heritagegraph_mcp.nlq import _spaced

    assert _spaced("शिव") == " शिव " and _spaced("काठमाडौँ") == " काठमाडौँ "


def test_a_weak_match_without_parameters_is_declined(engine):
    out = ask(engine, "Which Guthi organises Ghode Jatra?")
    assert not out["ok"]
    assert any("too weak" in n for n in out["notes"])


def test_deities_of_a_tradition_are_only_deities(engine):
    out = ask(engine, "Which deities are part of Hinduism?")
    assert out["ok"] and out["source"] == "canned:deities_of_tradition"
    assert out["rows"] and all("deity" in r for r in out["rows"])


def test_names_are_left_out_of_query_matching():
    from heritagegraph_mcp.nlq import without_names

    ents = [ent("deity/54", "Akash Bhairav", DEITY), ent("location/157", "Kathmandu", PLACE)]
    assert without_names("Name the temples of Akash Bhairav.", ents) == "name the temples of"
    assert without_names("Which temples are in Kathmandu?", ents) == "which temples are in"
    assert without_names("Kathmandu", ents) == "Kathmandu"   # nothing left: keep the question


def test_a_short_question_with_a_long_name_still_routes(engine):
    out = ask(engine, "Name the temples of Akash Bhairav.")
    assert out["ok"] and out["source"] == "canned:structures_dedicated_to"
    assert out["params"] == {"deity": RES + "deity/54"}
