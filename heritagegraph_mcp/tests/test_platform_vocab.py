"""The guard must accept the terms the live HeritageGraph platform publishes.

The platform writes data with its LinkML schema's slot_uri / class_uri and, for
relations with no slot, with hg:<code>. Before data/platform/ existed, the guard
rejected correct queries over the live graph (hg:dedicated_to, hg:located_in).
"""

from pathlib import Path

import pytest

from heritagegraph_mcp.ontology import OntologyIndex
from heritagegraph_mcp.sparql_guard import SparqlGuard

D = Path(__file__).resolve().parents[1] / "data"
HG = "https://cair-nepal.org/heritagegraph/"
CRM = "http://www.cidoc-crm.org/cidoc-crm/"

# Predicates and classes in the platform's public graph (graph/public),
# taken from the development store.
LIVE_PREDICATES = [
    HG + "located_in",
    HG + "hasReligiousTradition",
    HG + "dedicated_to",
    HG + "is_component_of",
    HG + "invokesDeity",
    CRM + "P55_has_current_location",
    CRM + "P3_has_note",
    CRM + "P9i_forms_part_of",
    CRM + "P7_took_place_at",
]
LIVE_CLASSES = [
    HG + "ArchitecturalStructure",
    HG + "Festival",
    HG + "Deity",
    HG + "ReligiousTradition",
    CRM + "E53_Place",
    CRM + "E21_Person",
]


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
