"""scope_to_graph: every query form gets a FROM clause the store honours."""

from pathlib import Path

import pytest
from rdflib.plugins.sparql import prepareQuery

from heritagegraph_mcp.kg import scope_to_graph

G = "https://cair-nepal.org/heritagegraph/graph/public"
OTHER = "https://cair-nepal.org/heritagegraph/graph/inferred"
SAMPLE = Path(__file__).resolve().parent / "fixtures" / "platform-sample.ttl"

FORMS = {
    "select": "SELECT ?s WHERE { ?s ?p ?o } LIMIT 3",
    "select without WHERE": "SELECT * { ?s ?p ?o } LIMIT 3",
    "brace in a string": 'SELECT ?s WHERE { ?s ?p ?o FILTER(?o != "a { b WHERE") } LIMIT 3',
    "WHERE in an IRI": "SELECT ?s WHERE { ?s <http://example.org/WHERE> ?o }",
    "WHERE in a comment": "# WHERE { trap\nSELECT ?s WHERE { ?s ?p ?o } LIMIT 3",
    "subquery": "SELECT ?s WHERE { { SELECT ?s WHERE { ?s ?p ?o } LIMIT 3 } }",
    "ask": "ASK { ?s ?p ?o }",
    "construct": "CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o } LIMIT 3",
    "short construct": "CONSTRUCT WHERE { ?s ?p ?o } LIMIT 3",
    "describe an IRI": "DESCRIBE <https://cair-nepal.org/heritagegraph/resource/structure/203>",
    "describe with WHERE": "DESCRIBE ?s WHERE { ?s ?p ?o } LIMIT 1",
}


@pytest.mark.parametrize("name", FORMS)
def test_scoped_query_is_valid_sparql(name):
    out = scope_to_graph(FORMS[name], G)
    assert out.count(f"FROM <{G}>") == 1
    prepareQuery(out)


def test_no_graph_leaves_the_query_alone():
    assert scope_to_graph(FORMS["select"], "") == FORMS["select"]


def test_the_clause_is_outside_the_subquery():
    out = scope_to_graph(FORMS["subquery"], G)
    assert out.index("FROM") < out.index("{")


@pytest.fixture(scope="module")
def store():
    ox = pytest.importorskip("pyoxigraph")
    s = ox.Store()
    s.load(path=str(SAMPLE), format=ox.RdfFormat.TURTLE, to_graph=ox.NamedNode(G))
    s.load(path=str(SAMPLE), format=ox.RdfFormat.TURTLE, to_graph=ox.NamedNode(OTHER))
    return s


def _count(store, q):
    return len(list(store.query(q)))


def test_unscoped_queries_see_nothing_in_a_named_graph_store(store):
    """Why scoping exists: the platform keeps its data in named graphs."""
    assert _count(store, FORMS["select"]) == 0


def test_scoped_queries_see_the_public_graph(store):
    assert _count(store, scope_to_graph(FORMS["select"], G)) == 3


def test_scoped_queries_cannot_reach_other_graphs(store):
    q = f"SELECT ?s WHERE {{ GRAPH <{OTHER}> {{ ?s ?p ?o }} }} LIMIT 3"
    assert _count(store, q) == 3
    assert _count(store, scope_to_graph(q, G)) == 0
    q = "SELECT ?g WHERE { GRAPH ?g { ?s ?p ?o } } LIMIT 3"
    assert _count(store, scope_to_graph(q, G)) == 0
