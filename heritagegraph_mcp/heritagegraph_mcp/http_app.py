"""The hosted server: the MCP app over streamable HTTP, behind an API key check.

The tools check keys too (``guarded`` in server.py), but only once a session
is open and a tool is called, and they answer with a tool result. Checking at
the HTTP layer refuses a caller without a valid key before any MCP traffic,
with a plain 401 that clients and monitors understand.
"""

from __future__ import annotations

import hmac
import json
from typing import Any, Awaitable, Callable, Dict, Iterable, List

from .connect_page import ConnectPageMiddleware

Scope = Dict[str, Any]
Receive = Callable[[], Awaitable[Dict[str, Any]]]
Send = Callable[[Dict[str, Any]], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]


def _bearer(scope: Scope) -> str:
    for k, v in scope.get("headers") or ():
        if k == b"authorization":
            a = v.decode("latin-1")
            return a[7:].strip() if a.lower().startswith("bearer ") else ""
    return ""


def key_ok(token: str, keys: Iterable[str]) -> bool:
    return bool(token) and any(hmac.compare_digest(token.encode(), k.encode()) for k in keys)


class ApiKeyMiddleware:
    """Refuse requests under ``protected`` paths without a valid bearer key.

    No keys configured means a public server: everything passes. Paths outside
    ``protected`` (the health check) always pass.
    """

    def __init__(self, app: ASGIApp, keys: List[str], protected: Iterable[str] = ("/mcp",)):
        self.app = app
        self.keys = [k for k in keys if k]
        self.protected = tuple(p.rstrip("/") for p in protected)

    def _guards(self, path: str) -> bool:
        return any(path == p or path.startswith(p + "/") for p in self.protected)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not self.keys or not self._guards(scope.get("path", "")):
            await self.app(scope, receive, send)
            return
        if key_ok(_bearer(scope), self.keys):
            await self.app(scope, receive, send)
            return
        body = json.dumps({"error": "unauthorized",
                           "detail": "Missing or invalid API key (Authorization: Bearer <key>)."}).encode()
        await send({"type": "http.response.start", "status": 401,
                    "headers": [(b"content-type", b"application/json"),
                                (b"content-length", str(len(body)).encode()),
                                (b"www-authenticate", b'Bearer realm="heritagegraph"')]})
        await send({"type": "http.response.body", "body": body})


def build_app(mcp, settings) -> ASGIApp:
    """The streamable-HTTP app with the key check in front of the MCP path.

    A browser opening the MCP path gets the connect page, ahead of the key
    check; MCP clients are not affected."""
    app = mcp.streamable_http_app()
    keys = list(settings.api_keys) + list(settings.admin_keys)
    path = mcp.settings.streamable_http_path
    guarded = ApiKeyMiddleware(app, keys, protected=(path,))
    return ConnectPageMiddleware(guarded, path, settings.public_url, bool([k for k in keys if k]),
                                 docs_url=settings.docs_url)


def serve(mcp, settings) -> None:  # pragma: no cover - starts a server
    import uvicorn

    # With JSON logs, leave uvicorn's loggers to the root handler so its lines
    # come out as JSON too; otherwise keep uvicorn's own formatting.
    uvicorn.run(build_app(mcp, settings), host=settings.host, port=settings.port,
                log_level=settings.log_level.lower(), proxy_headers=False,
                log_config=None if settings.log_json else uvicorn.config.LOGGING_CONFIG)
