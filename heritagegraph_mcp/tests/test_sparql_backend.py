"""SparqlEndpointBackend against a mocked endpoint: what it sends and what it keeps."""

import json

import httpx
import pytest

from heritagegraph_mcp.kg import KGError, SparqlEndpointBackend

G = "https://cair-nepal.org/heritagegraph/graph/public"


def _backend(handler, graph=G):
    return SparqlEndpointBackend("http://platform.test/sparql/", default_graph=graph,
                                 transport=httpx.MockTransport(handler))


def _select_response(request, headers=None):
    body = {"head": {"vars": ["s"]}, "results": {"bindings": [{"s": {"type": "uri", "value": "urn:x"}}]}}
    return httpx.Response(200, json=body, headers={"content-type": "application/sparql-results+json",
                                                   **(headers or {})})


def test_every_query_is_sent_scoped_to_the_graph():
    sent = {}

    def handler(request):
        sent["body"] = request.content.decode()
        sent["ctype"] = request.headers["content-type"]
        return _select_response(request)

    _backend(handler).query("SELECT ?s WHERE { ?s ?p ?o } LIMIT 1")
    assert f"FROM <{G}>" in sent["body"]
    assert sent["ctype"] == "application/sparql-query"


def test_no_graph_sends_the_query_unchanged():
    sent = {}

    def handler(request):
        sent["body"] = request.content.decode()
        return _select_response(request)

    _backend(handler, graph="").query("SELECT ?s WHERE { ?s ?p ?o }")
    assert "FROM" not in sent["body"]


def test_withheld_tiers_are_kept():
    def handler(request):
        return _select_response(request, {"X-CARE-Filtered": "2",
                                           "X-CARE-Tiers-Hidden": "sensitive_indigenous,community_only"})

    res = _backend(handler).query("SELECT ?s WHERE { ?s ?p ?o }")
    assert res["rows"][0]["s"]["value"] == "urn:x"
    assert res["withheld"] == {"tiers_hidden": ["sensitive_indigenous", "community_only"], "count": 2}


def test_nothing_withheld_adds_nothing():
    res = _backend(lambda r: _select_response(r, {"X-CARE-Filtered": "0"})).query("SELECT ?s WHERE { ?s ?p ?o }")
    assert "withheld" not in res


def test_ask_answers_are_parsed():
    def handler(request):
        return httpx.Response(200, content=json.dumps({"head": {}, "boolean": True}),
                              headers={"content-type": "application/sparql-results+json"})

    assert _backend(handler).query("ASK { ?s ?p ?o }") == {"form": "ASK", "boolean": True}


def test_endpoint_errors_become_kg_errors():
    with pytest.raises(KGError, match="HTTP 429"):
        _backend(lambda r: httpx.Response(429, text="Rate limit exceeded")).query("SELECT * WHERE { ?s ?p ?o }")


def test_the_service_key_is_sent_when_set():
    seen = []

    def handler(request):
        seen.append(request.headers.get("x-heritagegraph-server-key"))
        return _select_response(request)

    SparqlEndpointBackend("http://platform.test/sparql/", default_graph=G, service_key="k1",
                          transport=httpx.MockTransport(handler)).query("SELECT ?s WHERE { ?s ?p ?o }")
    _backend(handler).query("SELECT ?s WHERE { ?s ?p ?o }")
    assert seen == ["k1", None]


def test_make_backend_passes_the_service_key(monkeypatch):
    from heritagegraph_mcp.config import Settings
    from heritagegraph_mcp.kg import make_backend

    monkeypatch.setenv("HG_KG_BACKEND", "sparql")
    monkeypatch.setenv("HG_SPARQL_ENDPOINT", "http://platform.test/sparql/")
    monkeypatch.setenv("HG_PLATFORM_SERVICE_KEY", "k2")
    kg = make_backend(Settings())
    assert kg._client.headers["x-heritagegraph-server-key"] == "k2"
