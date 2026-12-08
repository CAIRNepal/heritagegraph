"""Rate limits over HTTP, as a hosted server sees callers behind its proxy."""

import json

from starlette.testclient import TestClient

from heritagegraph_mcp.http_app import build_app
from heritagegraph_mcp.ratelimit import TokenBucketLimiter

BASE = "http://127.0.0.1:8080"
ACCEPT = {"accept": "application/json, text/event-stream", "content-type": "application/json"}
Q = "SELECT (COUNT(*) AS ?n) WHERE { ?s ?p ?o }"


def _rpc(c, body, headers):
    r = c.post("/mcp", json=body, headers=headers)
    assert r.status_code in (200, 202), r.text
    data = [ln[5:] for ln in r.text.splitlines() if ln.startswith("data:")]
    return r, (json.loads(data[-1]) if data else None)


def _session(c, extra):
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2025-06-18", "capabilities": {},
                       "clientInfo": {"name": "t", "version": "0"}}}
    r, _ = _rpc(c, init, {**ACCEPT, **extra})
    headers = {**ACCEPT, **extra, "mcp-session-id": r.headers["mcp-session-id"]}
    _rpc(c, {"jsonrpc": "2.0", "method": "notifications/initialized"}, headers)
    return headers


def _sparql(c, headers, i):
    _, msg = _rpc(c, {"jsonrpc": "2.0", "id": 10 + i, "method": "tools/call",
                      "params": {"name": "hg_sparql", "arguments": {"query": Q}}}, headers)
    return json.loads(msg["result"]["content"][0]["text"])


def _app(monkeypatch):
    from heritagegraph_mcp import server

    for k, v in {"api_keys": [], "admin_keys": [], "rl_enabled": True, "rl_sparql": 2,
                 "trusted_proxies": ["testclient"]}.items():
        monkeypatch.setattr(server.S, k, v)
    st = server.state()
    monkeypatch.setattr(st, "limiter", TokenBucketLimiter({"read": 100, "sparql": 2, "nl": 100, "curate": 2}, 60))
    server.mcp._session_manager = None
    return build_app(server.mcp, server.S)


def test_a_burst_is_refused_with_a_retry_time(monkeypatch):
    with TestClient(_app(monkeypatch), base_url=BASE) as c:
        h = _session(c, {"x-forwarded-for": "203.0.113.1"})
        out = [_sparql(c, h, i) for i in range(3)]
    assert "rows" in out[0] and "rows" in out[1]
    assert out[2]["status_code"] == 429 and out[2]["retry_after_s"] > 0


def test_callers_behind_the_proxy_have_their_own_limits(monkeypatch):
    with TestClient(_app(monkeypatch), base_url=BASE) as c:
        a = _session(c, {"x-forwarded-for": "203.0.113.1"})
        b = _session(c, {"x-forwarded-for": "203.0.113.2"})
        for i in range(2):
            _sparql(c, a, i)
        assert _sparql(c, a, 5).get("status_code") == 429
        assert "rows" in _sparql(c, b, 6)


def test_a_new_session_does_not_reset_the_limit(monkeypatch):
    with TestClient(_app(monkeypatch), base_url=BASE) as c:
        h = _session(c, {"x-forwarded-for": "203.0.113.9"})
        for i in range(2):
            _sparql(c, h, i)
        fresh = _session(c, {"x-forwarded-for": "203.0.113.9", "authorization": "Bearer made-up"})
        assert _sparql(c, fresh, 7).get("status_code") == 429
