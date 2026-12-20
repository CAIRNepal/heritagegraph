"""The hosted app: API keys are checked at the HTTP layer, the health check is open."""

import pytest
from starlette.testclient import TestClient

from heritagegraph_mcp.http_app import ApiKeyMiddleware, build_app, key_ok

INIT = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": {"protocolVersion": "2025-06-18", "capabilities": {},
                   "clientInfo": {"name": "test", "version": "0"}}}
BASE = "http://127.0.0.1:8080"
HEADERS = {"accept": "application/json, text/event-stream", "content-type": "application/json"}


def _app(monkeypatch, keys=(), admin=()):
    from heritagegraph_mcp import server

    monkeypatch.setattr(server.S, "api_keys", list(keys))
    monkeypatch.setattr(server.S, "admin_keys", list(admin))
    server.mcp._session_manager = None  # a fresh session manager per app
    return build_app(server.mcp, server.S)


def test_key_comparison():
    assert key_ok("a", ["b", "a"])
    assert not key_ok("", ["a"]) and not key_ok("a", [])


@pytest.mark.parametrize("auth", [None, "Bearer wrong", "Basic a2V5", "key1"])
def test_mcp_without_a_valid_key_is_401(monkeypatch, auth):
    app = _app(monkeypatch, keys=["key1"])
    headers = {**HEADERS, **({"authorization": auth} if auth else {})}
    with TestClient(app, base_url=BASE) as c:
        r = c.post("/mcp", json=INIT, headers=headers)
    assert r.status_code == 401
    assert r.headers["www-authenticate"].startswith("Bearer")
    assert "key1" not in r.text


@pytest.mark.parametrize("key", ["key1", "admin1"])
def test_mcp_with_a_valid_key_initialises(monkeypatch, key):
    app = _app(monkeypatch, keys=["key1"], admin=["admin1"])
    with TestClient(app, base_url=BASE) as c:
        r = c.post("/mcp", json=INIT, headers={**HEADERS, "authorization": f"Bearer {key}"})
    assert r.status_code == 200, r.text
    assert "heritagegraph" in r.text


def test_health_needs_no_key(monkeypatch):
    app = _app(monkeypatch, keys=["key1"])
    with TestClient(app, base_url=BASE) as c:
        r = c.get("/healthz")
    assert r.status_code == 200 and r.json()["ok"] is True


def test_no_keys_means_a_public_server(monkeypatch):
    app = _app(monkeypatch)
    with TestClient(app, base_url=BASE) as c:
        r = c.post("/mcp", json=INIT, headers=HEADERS)
    assert r.status_code == 200, r.text


def test_only_the_protected_path_and_below_are_guarded():
    mw = ApiKeyMiddleware(None, ["k"], protected=("/mcp/",))
    assert mw._guards("/mcp") and mw._guards("/mcp/x")
    assert not mw._guards("/mcpx") and not mw._guards("/healthz")


def _secured_app(monkeypatch, hosts, origins=()):
    from heritagegraph_mcp import server

    monkeypatch.setattr(server.S, "api_keys", [])
    monkeypatch.setattr(server.S, "admin_keys", [])
    monkeypatch.setattr(server.S, "allowed_hosts", list(hosts))
    monkeypatch.setattr(server.S, "allowed_origins", list(origins))
    monkeypatch.setattr(server.mcp.settings, "transport_security", server.transport_security(server.S))
    server.mcp._session_manager = None
    return build_app(server.mcp, server.S)


def test_no_allowed_hosts_keeps_the_sdk_default():
    from heritagegraph_mcp.config import Settings
    from heritagegraph_mcp.server import transport_security

    assert transport_security(Settings()) is None


def test_an_allowed_host_is_answered(monkeypatch):
    app = _secured_app(monkeypatch, ["heritagegraph.cair-nepal.org"])
    with TestClient(app, base_url="https://heritagegraph.cair-nepal.org") as c:
        assert c.post("/mcp", json=INIT, headers=HEADERS).status_code == 200


def test_another_host_is_refused(monkeypatch):
    app = _secured_app(monkeypatch, ["heritagegraph.cair-nepal.org"])
    with TestClient(app, base_url="https://evil.example") as c:
        assert c.post("/mcp", json=INIT, headers=HEADERS).status_code == 421


def test_browser_origins_must_be_listed(monkeypatch):
    app = _secured_app(monkeypatch, ["heritagegraph.cair-nepal.org"], ["https://heritagegraph.xyz"])
    with TestClient(app, base_url="https://heritagegraph.cair-nepal.org") as c:
        ok = c.post("/mcp", json=INIT, headers={**HEADERS, "origin": "https://heritagegraph.xyz"})
        bad = c.post("/mcp", json=INIT, headers={**HEADERS, "origin": "https://evil.example"})
    assert ok.status_code == 200 and bad.status_code == 403


def test_ready_when_the_graph_answers(monkeypatch):
    app = _app(monkeypatch, keys=["key1"])
    with TestClient(app, base_url=BASE) as c:
        r = c.get("/readyz")
    assert r.status_code == 200 and r.json()["kg"]["ok"] is True


def test_not_ready_when_the_graph_fails(monkeypatch):
    from heritagegraph_mcp import server
    from heritagegraph_mcp.kg import KGError

    def boom(q):
        raise KGError("Could not reach the knowledge graph: ConnectError")

    app = _app(monkeypatch)
    monkeypatch.setattr(server.state().kg, "query", boom)
    with TestClient(app, base_url=BASE) as c:
        r = c.get("/readyz")
    assert r.status_code == 503
    assert r.json()["ok"] is False and "ConnectError" in r.json()["kg"]["detail"]


def test_not_ready_when_the_graph_is_empty(monkeypatch):
    from heritagegraph_mcp import server

    app = _app(monkeypatch)
    monkeypatch.setattr(server.state().kg, "query", lambda q: {"form": "ASK", "boolean": False})
    with TestClient(app, base_url=BASE) as c:
        r = c.get("/readyz")
    assert r.status_code == 503 and r.json()["kg"]["detail"] == "the graph is empty"


def test_metrics_are_off_without_a_token(monkeypatch):
    from heritagegraph_mcp import server

    app = _app(monkeypatch)
    monkeypatch.setattr(server.S, "metrics_token", "")
    with TestClient(app, base_url=BASE) as c:
        assert c.get("/metrics").status_code == 404
        assert c.get("/metrics", headers={"authorization": "Bearer "}).status_code == 404


def test_metrics_need_the_token(monkeypatch):
    from heritagegraph_mcp import server

    app = _app(monkeypatch, keys=["key1"])
    monkeypatch.setattr(server.S, "metrics_token", "scrape1")
    with TestClient(app, base_url=BASE) as c:
        assert c.get("/metrics").status_code == 404
        assert c.get("/metrics", headers={"authorization": "Bearer key1"}).status_code == 404
        r = c.get("/metrics", headers={"authorization": "Bearer scrape1"})
    assert r.status_code == 200
    assert "hg_mcp_tool_calls_total" in r.text and "hg_mcp_llm_daily_budget" in r.text


def test_metrics_answer_the_internal_host_without_a_token(monkeypatch):
    from heritagegraph_mcp import server

    monkeypatch.setattr(server.S, "metrics_token", "")
    monkeypatch.setattr(server.S, "metrics_hosts", ["mcp:8080"])
    with TestClient(_app(monkeypatch), base_url="http://mcp:8080") as c:
        assert c.get("/metrics").status_code == 200
    with TestClient(_app(monkeypatch), base_url="https://heritagegraph.cair-nepal.org") as c:
        assert c.get("/metrics").status_code == 404
