"""The deploy smoke script stops at the first failing check, without printing the key."""

import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import smoke_http  # noqa: E402


def _server(monkeypatch, routes):
    def handler(request):
        return httpx.Response(routes.get((request.method, request.url.path), 404))

    real = httpx.Client
    monkeypatch.setattr(smoke_http.httpx, "Client",
                        lambda **kw: real(transport=httpx.MockTransport(handler), **kw))


def test_a_server_not_yet_reading_a_graph_passes_with_expect_not_ready(monkeypatch, capsys):
    _server(monkeypatch, {("GET", "/healthz"): 200, ("GET", "/readyz"): 503, ("POST", "/mcp"): 401})
    assert smoke_http.main(["http://mcp.test", "--key", "s3cret", "--expect-not-ready"]) == 0
    out = capsys.readouterr().out
    assert out.count("ok") == 3 and "s3cret" not in out


def test_a_server_that_takes_calls_without_a_key_fails(monkeypatch, capsys):
    _server(monkeypatch, {("GET", "/healthz"): 200, ("GET", "/readyz"): 503, ("POST", "/mcp"): 200})
    with pytest.raises(SystemExit) as e:
        smoke_http.main(["http://mcp.test", "--key", "s3cret", "--expect-not-ready"])
    assert e.value.code == 1
    assert "FAIL mcp refuses a call without a key (200)" in capsys.readouterr().out


def test_an_unhealthy_server_fails_first(monkeypatch, capsys):
    _server(monkeypatch, {("GET", "/healthz"): 502})
    with pytest.raises(SystemExit):
        smoke_http.main(["http://mcp.test"])
    assert capsys.readouterr().out.startswith("FAIL healthz (502)")
