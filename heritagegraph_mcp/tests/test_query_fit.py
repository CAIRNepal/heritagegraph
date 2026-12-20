"""Library queries the served data cannot answer are recognised and skipped."""

import asyncio
from pathlib import Path

import pytest

from heritagegraph_mcp.config import Settings
from heritagegraph_mcp.nlq import NLQueryEngine
from heritagegraph_mcp.ontology import OntologyIndex
from heritagegraph_mcp.qa_queries import build_registry
from heritagegraph_mcp.qa_registry import QAQuery, query_alternatives, query_terms
from heritagegraph_mcp.ratelimit import DailyBudget
from heritagegraph_mcp.sparql_guard import SparqlGuard

D = Path(__file__).resolve().parents[1] / "data"
HG = "https://cair-nepal.org/heritagegraph/"
CRM = "http://www.cidoc-crm.org/cidoc-crm/"
FILES = [str(D / "HeritageGraph.ttl"), str(D / "platform" / "HeritageGraph-platform.ttl")]


def test_query_terms_expands_prefixes_and_skips_comments_and_strings():
    q = f"""PREFIX hg: <{HG}>
    # hg:NotInAComment
    SELECT ?s WHERE {{ ?s a hg:ArchitecturalStructure ; hg:dedicated_to {{{{deity}}}} ;
      <http://www.w3.org/2000/01/rdf-schema#label> ?l . FILTER(CONTAINS(?l, "hg:NotAString")) }}"""
    terms = query_terms(q)
    assert terms == {HG + "ArchitecturalStructure", HG + "dedicated_to",
                     "http://www.w3.org/2000/01/rdf-schema#label"}


def test_query_alternatives_groups_path_branches():
    q = f"""PREFIX crm: <{CRM}>
    PREFIX geo: <http://www.opengis.net/ont/geosparql#>
    SELECT ?w WHERE {{ ?p crm:P168_place_is_defined_by|geo:asWKT ?w ; crm:P2_has_type ?t }}"""
    assert query_alternatives(q) == [{CRM + "P168_place_is_defined_by",
                                      "http://www.opengis.net/ont/geosparql#asWKT"}]


def test_an_alternative_path_fits_when_one_branch_is_in_the_data():
    engine, _ = _engine(True)
    geo = "http://www.opengis.net/ont/geosparql#asWKT"
    assert engine.onto.is_used(geo)
    q = QAQuery(id="alt", category="lookup", question="Where?", sparql=f"""PREFIX crm: <{CRM}>
    PREFIX geo: <http://www.opengis.net/ont/geosparql#>
    SELECT ?w WHERE {{ ?p crm:P168_place_is_defined_by|geo:asWKT ?w }}""")
    assert engine.missing_terms(q) == []


def _engine(with_profile: bool):
    onto = OntologyIndex(FILES)
    if with_profile:
        onto.load_profile(str(D / "platform" / "graph-profile.json"))
    s = Settings()
    reg = build_registry(str(D / "cq-abox-32.rq"))
    guard = SparqlGuard(onto.vocabulary, [HG, CRM], [HG + "resource/", HG + "example/"])
    return NLQueryEngine(s, onto, reg, guard, None, DailyBudget(10)), reg


def test_without_a_profile_every_query_fits():
    engine, reg = _engine(False)
    assert all(engine.fits_data(q) for q in reg.all())


def test_enshrinement_queries_do_not_fit_the_platform_data():
    engine, reg = _engine(True)
    missing = engine.missing_terms(reg.get("cq7"))
    assert HG + "enshrinedDeity" in missing
    assert not engine.fits_data(reg.get("cq7"))


@pytest.mark.parametrize("qid", ["find_entities", "class_counts"])
def test_generic_lookups_still_fit(qid):
    engine, reg = _engine(True)
    assert engine.fits_data(reg.get(qid))


def test_routing_skips_queries_that_cannot_fit():
    engine, reg = _engine(True)
    question = reg.get("cq7").question
    plan, notes = asyncio.run(engine.route(question, None, []))
    assert plan is None or plan.query_id != "cq7"
    assert any("cq7" in n for n in notes)
