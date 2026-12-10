"""Modelling notes for the served data appear only when the data backs them."""

from pathlib import Path

from heritagegraph_mcp.nlq import data_notes
from heritagegraph_mcp.ontology import OntologyIndex

D = Path(__file__).resolve().parents[1] / "data"
FILES = [str(D / "HeritageGraph.ttl"), str(D / "platform" / "HeritageGraph-platform.ttl")]


def test_no_profile_no_notes():
    assert data_notes(OntologyIndex(FILES)) == ""


def test_platform_profile_gives_platform_notes():
    o = OntologyIndex(FILES)
    o.load_profile(str(D / "platform" / "graph-profile.json"))
    notes = data_notes(o)
    assert "hg:dedicated_to" in notes
    assert "hg:located_in*" in notes
    assert "[not in the data]" in notes


def test_a_note_is_dropped_when_its_term_has_no_data(tmp_path):
    o = OntologyIndex(FILES)
    o.load_profile(str(D / "platform" / "graph-profile.json"))
    o.profile["predicates"].pop("https://cair-nepal.org/heritagegraph/dedicated_to")
    assert "hg:dedicated_to" not in data_notes(o)
