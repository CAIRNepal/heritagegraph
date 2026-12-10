"""A graph profile tells the ontology index what the served data really uses."""

from pathlib import Path

import pytest

from heritagegraph_mcp.ontology import OntologyIndex

D = Path(__file__).resolve().parents[1] / "data"
HG = "https://cair-nepal.org/heritagegraph/"
CRM = "http://www.cidoc-crm.org/cidoc-crm/"
FILES = [str(D / "HeritageGraph.ttl"), str(D / "platform" / "HeritageGraph-platform.ttl")]


@pytest.fixture(scope="module")
def onto():
    o = OntologyIndex(FILES)
    o.load_profile(str(D / "platform" / "graph-profile.json"))
    return o


def test_without_a_profile_nothing_is_judged():
    o = OntologyIndex(FILES)
    assert o.terms[HG + "Temple"].usage is None
    assert o.is_used(HG + "Temple")
    assert "in the data" not in o.terms[HG + "Temple"].line()


def test_usage_counts_come_from_the_profile(onto):
    assert onto.terms[HG + "ArchitecturalStructure"].usage > 100
    assert onto.terms[HG + "dedicated_to"].usage > 0
    assert onto.terms[HG + "Temple"].usage == 0
    assert not onto.is_used(HG + "enshrinedDeity")


def test_observed_properties_name_the_value_class(onto):
    observed = {(p, v) for p, v, _ in onto.terms[HG + "ArchitecturalStructure"].observed_props}
    assert (CRM + "P55_has_current_location", CRM + "E53_Place") in observed


def test_prompt_lines_say_whether_there_is_data(onto):
    assert "[not in the data]" in onto.terms[HG + "Temple"].line()
    assert "in the data]" in onto.terms[HG + "dedicated_to"].line()


def test_context_puts_classes_with_data_first(onto):
    ctx = onto.context_for("Which temples are dedicated to a deity?", 4000)
    first_class = ctx.splitlines()[0]
    assert "[not in the data]" not in first_class
    assert "hg:dedicated_to" in ctx
