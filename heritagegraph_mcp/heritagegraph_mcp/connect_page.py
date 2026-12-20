# ruff: noqa: E501  (the page is inline CSS and HTML)
"""The page a browser gets at the MCP endpoint.

An MCP client talks to ``/mcp`` with POST (or a GET that asks for an event
stream). A person who pastes the address into a browser sends a GET that asks
for HTML, and would otherwise see a protocol error. This middleware answers
that one request with a page that says what the address is and how to connect;
every other request goes on to the MCP app untouched.

The page is static, loads nothing and runs no script, so it can be served with
a strict content security policy. It is public even when the server requires
API keys: it holds instructions, not data.
"""

from __future__ import annotations

import json
from html import escape
from typing import Any, Awaitable, Callable, Dict

Scope = Dict[str, Any]
Receive = Callable[[], Awaitable[Dict[str, Any]]]
Send = Callable[[Dict[str, Any]], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]

CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

TOOLS = (
    ("hg_ask", "Ask a question in plain language."),
    ("hg_search", "Find records by name, in any language."),
    ("hg_describe", "Everything the graph says about one record."),
    ("hg_qa_list / hg_qa_run", "Browse and run the predefined questions."),
    ("hg_sparql", "Run a read-only SPARQL query of your own."),
    ("hg_ontology", "Look up a class or property."),
    ("hg_status", "What the server is connected to, and its limits."),
)

_CSS = """
:root{--bg:#f7f3ea;--fg:#0c2b31;--muted:#46585b;--line:#ded4c1;--accent:#9e2b25;--gold:#c79a3b;--code:#efe8d8}
@media (prefers-color-scheme:dark){:root{--bg:#0c2b31;--fg:#f3eee3;--muted:#b9c5c5;--line:#2c4a50;--accent:#e0675c;--gold:#c79a3b;--code:#12363d}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 "Jost",system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:46rem;margin:0 auto;padding:3rem 1.25rem 4rem}
h1,h2{font-family:"Cormorant Garamond",Georgia,serif;font-weight:600;line-height:1.15;margin:0}
h1{font-size:2.4rem}
h2{font-size:1.5rem;margin-top:2.75rem;padding-top:1.25rem;border-top:1px solid var(--line)}
p{margin:.75rem 0}
.lead{font-size:1.15rem;color:var(--muted);max-width:38rem}
.kicker{font-size:.8rem;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);margin:0 0 .75rem}
.endpoint{margin:1.5rem 0 0;padding:.9rem 1rem;border:1px solid var(--line);border-left:3px solid var(--accent);background:var(--code);font:600 1rem/1.4 ui-monospace,"Geist Mono",Consolas,monospace;word-break:break-all}
pre{margin:.5rem 0 0;padding:1rem;border:1px solid var(--line);background:var(--code);font:.88rem/1.55 ui-monospace,"Geist Mono",Consolas,monospace;overflow-x:auto}
h3{font-size:1rem;margin:1.5rem 0 0;font-weight:600}
table{width:100%;border-collapse:collapse;margin-top:.75rem}
td{padding:.55rem .75rem .55rem 0;border-bottom:1px solid var(--line);vertical-align:top}
td:first-child{width:13rem;font-family:ui-monospace,"Geist Mono",Consolas,monospace;font-size:.88rem;white-space:nowrap}
.note{margin-top:1rem;padding:.8rem 1rem;border:1px solid var(--line);color:var(--muted)}
a{color:var(--accent)}
footer{margin-top:3rem;padding-top:1.25rem;border-top:1px solid var(--line);color:var(--muted);font-size:.9rem}
"""


def _snippets(url: str, key_required: bool) -> Dict[str, str]:
    """The set-up snippet for each client. Mirrors the site's Methods page."""
    auth = "Authorization: Bearer YOUR_API_KEY"
    code = f"claude mcp add --transport http heritagegraph {url}"
    if key_required:
        code += f' \\\n  --header "{auth}"'
    desktop: Dict[str, Any] = {"command": "npx", "args": ["-y", "mcp-remote", url]}
    cursor: Dict[str, Any] = {"url": url}
    vscode: Dict[str, Any] = {"type": "http", "url": url}
    if key_required:
        desktop["args"] += ["--header", auth]
        cursor["headers"] = {"Authorization": "Bearer YOUR_API_KEY"}
        vscode["headers"] = {"Authorization": "Bearer YOUR_API_KEY"}
    dump = lambda d: json.dumps(d, indent=2)  # noqa: E731
    return {
        "Claude Code": code,
        "Claude Desktop": dump({"mcpServers": {"heritagegraph": desktop}}),
        "Cursor": dump({"mcpServers": {"heritagegraph": cursor}}),
        "VS Code": dump({"servers": {"heritagegraph": vscode}}),
    }


def render(url: str, key_required: bool, site_url: str = "", docs_url: str = "") -> bytes:
    """The connect page for the server at ``url`` as UTF-8 HTML."""
    e = escape
    access = (
        "This server asks for an API key. Send it as <code>Authorization: Bearer &lt;key&gt;</code>; "
        "the snippets below show where it goes. Ask the HeritageGraph team for one."
        if key_required
        else "No key is needed. Connect with the address above."
    )
    clients = "".join(
        f"<h3>{e(name)}</h3><pre>{e(code)}</pre>" for name, code in _snippets(url, key_required).items()
    )
    tools = "".join(f"<tr><td>{e(n)}</td><td>{e(d)}</td></tr>" for n, d in TOOLS)
    raw_headers = ' \\\n  -H "Authorization: Bearer YOUR_API_KEY"' if key_required else ""
    probe = (
        f"curl -s {url} \\\n  -H 'content-type: application/json' \\\n"
        "  -H 'accept: application/json, text/event-stream'"
        f"{raw_headers} \\\n"
        '  -d \'{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18",'
        '"capabilities":{},"clientInfo":{"name":"probe","version":"0"}}}\''
    )
    links = []
    if site_url:
        links.append(f'<a href="{e(site_url, quote=True)}">HeritageGraph</a>')
    if docs_url:
        links.append(f'<a href="{e(docs_url, quote=True)}">Documentation</a>')
    footer = " &middot; ".join(links)
    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>HeritageGraph MCP server</title>
<style>{_CSS}</style></head><body><main>
<p class="kicker">HeritageGraph</p>
<h1>MCP server</h1>
<p class="lead">This address is a Model Context Protocol endpoint. AI assistants and agents connect to it
to search and question the published HeritageGraph knowledge graph of cultural heritage. It is not a web page;
this one only explains how to connect.</p>
<div class="endpoint">{e(url)}</div>
<p>{access}</p>

<h2>Connect an assistant</h2>
<p>Add the server to your client. The address is a streamable HTTP endpoint, so any client that speaks MCP over
HTTP can use it.</p>
{clients}
<h3>Any other client or application</h3>
<p>Point an MCP client library at the address above using the streamable HTTP transport. To check by hand that
the server answers, send an <code>initialize</code> request:</p>
<pre>{e(probe)}</pre>

<h2>What it offers</h2>
<p>Read-only tools over the public graph. Records that are not public are never reachable.</p>
<table>{tools}</table>

<h2>Which model answers</h2>
<p>The server provides tools and data; the language model is yours. When a question needs one, to write a query or
summarise rows, the server asks your client's model through MCP sampling, so the assistant you already use does the
reasoning. A client without sampling still gets the
predefined questions and the plain tools, and its own model can write and run queries with <code>hg_sparql</code>.</p>
<p class="note">Calls are rate limited per caller. A refused call returns status 429 with the number of seconds to wait.</p>

<footer>{footer}</footer>
</main></body></html>"""
    return html.encode("utf-8")


def _header(scope: Scope, name: bytes) -> str:
    for k, v in scope.get("headers") or ():
        if k == name:
            return v.decode("latin-1")
    return ""


def wants_page(scope: Scope, path: str) -> bool:
    """A browser opening the endpoint: GET or HEAD for HTML, not for an event stream."""
    if scope.get("type") != "http" or scope.get("method") not in ("GET", "HEAD"):
        return False
    if scope.get("path", "").rstrip("/") != path.rstrip("/"):
        return False
    accept = _header(scope, b"accept").lower()
    return "text/html" in accept and "text/event-stream" not in accept


class ConnectPageMiddleware:
    """Serve the connect page to browsers at ``path``; pass everything else on."""

    def __init__(self, app: ASGIApp, path: str, url: str, key_required: bool,
                 site_url: str = "", docs_url: str = ""):
        self.app = app
        self.path = path
        self.body = render(url, key_required, site_url, docs_url)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if not wants_page(scope, self.path):
            await self.app(scope, receive, send)
            return
        head = scope.get("method") == "HEAD"
        await send({"type": "http.response.start", "status": 200,
                    "headers": [(b"content-type", b"text/html; charset=utf-8"),
                                (b"content-length", str(len(self.body)).encode()),
                                (b"cache-control", b"public, max-age=300"),
                                (b"content-security-policy", CSP.encode()),
                                (b"x-content-type-options", b"nosniff"),
                                (b"referrer-policy", b"no-referrer")]})
        await send({"type": "http.response.body", "body": b"" if head else self.body})
