"""The guard must accept the terms the live HeritageGraph platform publishes.

The platform writes data with its LinkML schema's slot_uri / class_uri and, for
relations with no slot, with hg:<code>. Before data/platform/ existed, the guard
rejected correct queries over the live graph (hg:dedicated_to, hg:located_in).
"""

import json
from pathlib import Path

import pytest

from heritagegraph_mcp.ontology import OntologyIndex
from heritagegraph_mcp.sparql_guard import SparqlGuard

D = Path(__file__).resolve().parents[1] / "data"
HG = "https://cair-nepal.org/heritagegraph/"
CRM = "http://www.cidoc-crm.org/cidoc-crm/"

PROFILE = json.loads((D / "platform" / "graph-profile.json").read_text())


def _checked(iris):
    """Terms in the namespaces the guard checks (others are standard vocabularies)."""
    return sorted(i for i in iris if i.startswith((HG, CRM)))


# Predicates and classes in the platform's public graph, from the committed
# profile (scripts/profile_graph.py), so refreshing the profile refreshes the test.
LIVE_PREDICATES = _checked(PROFILE["predicates"])
LIVE_CLASSES = _checked(PROFILE["classes"])


def test_profile_covers_the_known_live_relations():
    for code in ("located_in", "dedicated_to", "hasReligiousTradition"):
        assert HG + code in LIVE_PREDICATES


@pytest.fixture(scope="module")
def onto():
    return OntologyIndex([str(D / "HeritageGraph.ttl"), str(D / "platform" / "HeritageGraph-platform.ttl")])


@pytest.fixture(scope="module")
def guard(onto):
    return SparqlGuard(onto.vocabulary, [HG, CRM], [HG + "resource/"])


@pytest.mark.parametrize("iri", LIVE_PREDICATES + LIVE_CLASSES)
def test_live_term_is_declared(onto, iri):
    assert iri in onto.vocabulary


@pytest.mark.parametrize("predicate", LIVE_PREDICATES)
def test_guard_accepts_live_predicate(guard, predicate):
    guard.check(f"SELECT ?s ?o WHERE {{ ?s <{predicate}> ?o }} LIMIT 5")


def test_guard_accepts_a_live_query(guard):
    guard.check(
        f"""PREFIX hg: <{HG}>
        SELECT ?temple ?deity WHERE {{
          ?temple a hg:ArchitecturalStructure ; hg:dedicated_to ?deity .
          ?deity a hg:Deity ; hg:hasReligiousTradition ?tradition .
        }} LIMIT 10"""
    )


def test_release_alone_would_reject_platform_codes():
    """Guards the reason this file exists: the release has no relation codes."""
    release = OntologyIndex(str(D / "HeritageGraph.ttl"))
    assert HG + "dedicated_to" not in release.vocabulary
    assert HG + "located_in" not in release.vocabulary
