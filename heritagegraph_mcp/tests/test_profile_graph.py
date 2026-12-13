"""scripts/profile_graph.py: counts what a graph uses and never leaks records."""

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
ABOX = ROOT / "data" / "kathmandu-mini-abox.ttl"
HG = "https://cair-nepal.org/heritagegraph/"
CRM = "http://www.cidoc-crm.org/cidoc-crm/"


def _load_script():
    spec = importlib.util.spec_from_file_location("profile_graph", ROOT / "scripts" / "profile_graph.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def result():
    pg = _load_script()
    return pg.profile(pg.file_runner(str(ABOX)))


def test_counts_classes_and_predicates(result):
    assert result["triples"] > 500
    assert result["classes"][HG + "Temple"] >= 1
    assert result["predicates"][CRM + "P55_has_current_location"] >= 1


def test_class_usage_names_the_value_class(result):
    temple = {(u["predicate"], u["value"]) for u in result["class_usage"][HG + "Temple"]}
    assert (CRM + "P55_has_current_location", CRM + "E53_Place") in temple


def test_profile_holds_no_record_iris(result):
    text = json.dumps(result)
    assert HG + "example/" not in text
    assert HG + "resource/" not in text


def test_named_graph_scoping_wraps_the_pattern():
    pg = _load_script()
    assert pg.scoped("?s ?p ?o", "") == "?s ?p ?o"
    assert pg.scoped("?s ?p ?o", "urn:g") == "GRAPH <urn:g> { ?s ?p ?o }"
