"""A browser opening the MCP endpoint gets the connect page; MCP clients do not."""

import asyncio

from heritagegraph_mcp.connect_page import ConnectPageMiddleware, render, wants_page

URL = "https://heritagegraph.cair-nepal.org/mcp"


def _scope(method="GET", path="/mcp", accept="text/html,application/xhtml+xml"):
    headers = [(b"accept", accept.encode())] if accept is not None else []
    return {"type": "http", "method": method, "path": path, "headers": headers}


def _call(app, scope):
    sent = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(msg):
        sent.append(msg)

    asyncio.run(app(scope, receive, send))
    return sent


class _Inner:
    def __init__(self):
        self.called = 0

    async def __call__(self, scope, receive, send):
        self.called += 1
        await send({"type": "http.response.start", "status": 202, "headers": []})
        await send({"type": "http.response.body", "body": b"mcp"})


def _mw(inner, key_required=False):
    return ConnectPageMiddleware(inner, "/mcp", URL, key_required)


def test_a_browser_gets_the_page_and_the_mcp_app_is_not_called():
    inner = _Inner()
    sent = _call(_mw(inner), _scope())
    assert inner.called == 0
    assert sent[0]["status"] == 200
    head = dict(sent[0]["headers"])
    assert head[b"content-type"].startswith(b"text/html")
    assert b"default-src 'none'" in head[b"content-security-policy"]
    assert URL.encode() in sent[1]["body"]


def test_head_has_no_body():
    sent = _call(_mw(_Inner()), _scope(method="HEAD"))
    assert sent[0]["status"] == 200 and sent[1]["body"] == b""


def test_mcp_clients_pass_through():
    for scope in (
        _scope(method="POST", accept="application/json, text/event-stream"),
        _scope(accept="text/event-stream"),
        _scope(accept="text/html, text/event-stream"),
        _scope(accept="*/*"),
        _scope(accept=None),
        _scope(path="/healthz"),
        _scope(path="/mcp/other"),
    ):
        inner = _Inner()
        sent = _call(_mw(inner), scope)
        assert inner.called == 1, scope
        assert sent[0]["status"] == 202


def test_trailing_slash_counts_as_the_endpoint():
    assert wants_page(_scope(path="/mcp/"), "/mcp")


def test_other_scope_types_pass_through():
    assert not wants_page({"type": "lifespan"}, "/mcp")


def test_page_mentions_a_key_only_when_one_is_required():
    open_page = render(URL, False).decode()
    keyed = render(URL, True).decode()
    assert "No key is needed" in open_page and "Bearer YOUR_API_KEY" not in open_page
    assert "asks for an API key" in keyed and "Bearer YOUR_API_KEY" in keyed
    assert "mcp-remote" in open_page and "claude mcp add --transport http heritagegraph" in open_page


def test_page_escapes_what_it_is_given():
    page = render('https://x.test/mcp"><script>alert(1)</script>', False, docs_url='"><b>').decode()
    assert "<script>alert" not in page and "<b>" not in page


def test_page_runs_no_script_and_loads_nothing():
    page = render(URL, False).decode()
    assert "<script" not in page and "src=" not in page and "@import" not in page
