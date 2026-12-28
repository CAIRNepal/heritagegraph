"""Tools backed by the platform API, and hg_ask with no model."""

import anyio
import httpx

from heritagegraph_mcp import server
from heritagegraph_mcp.platform import PlatformAPI


def use(handler, monkeypatch):
    api = PlatformAPI("https://api.test", transport=httpx.MockTransport(handler))
    monkeypatch.setattr(server.state(), "platform", api)


def test_search_uses_the_platform_and_gives_graph_iris(monkeypatch):
    def handler(request):
        assert request.url.path == "/api/v1/search/"
        hit = {"ref": "hg-monument-3", "title": "न्यातपोल", "kind": "monument", "url": "/heritage/hg-monument-3"}
        return httpx.Response(200, json={"results": [hit], "total": 1})

    use(handler, monkeypatch)
    out = anyio.run(server.hg_search, "न्यातपोल")
    assert out["rows"][0]["iri"].endswith("/resource/monument/3")


def test_platform_errors_come_back_as_tool_errors(monkeypatch):
    use(lambda r: httpx.Response(400, json={"error": "Unknown kind 'x'."}), monkeypatch)
    out = anyio.run(server.hg_gaps, "x")
    assert out["status_code"] == 400 and "Unknown kind" in out["detail"]


def test_ask_without_a_model_offers_predefined_queries(monkeypatch):
    out = anyio.run(server.hg_ask, "Which entities point to a given entity zzz qqq?")
    assert out.get("ok") or out["closest_queries"]
