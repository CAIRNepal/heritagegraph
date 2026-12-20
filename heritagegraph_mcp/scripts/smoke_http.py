#!/usr/bin/env python3
"""Smoke-test a hosted MCP server: health, the key check, and one real tool call.

    python scripts/smoke_http.py https://heritagegraph.cair-nepal.org --key "$MCP_KEY"
    python scripts/smoke_http.py http://127.0.0.1:8080 --key key1 --expect-not-ready
    python scripts/smoke_http.py https://heritagegraph.cair-nepal.org --mcp-only --key "$MCP_KEY"

Use --mcp-only when the host routes only /mcp to the server, as the hosted
deployment does: /healthz and /readyz are then reachable only inside the network.

Checks, in order:
  1. GET /healthz answers 200.
  2. GET /readyz answers 200 (or 503 with --expect-not-ready, for a server
     started without a graph to read, as in CI).
  3. With a key: /mcp without one answers 401.
  4. With a key (or on a public server): an MCP client initialises, lists
     the tools and calls hg_status.
Prints one line per check and exits 1 on the first failure. The key is never
printed.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys

import httpx

INIT = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": {"protocolVersion": "2025-06-18", "capabilities": {},
                   "clientInfo": {"name": "smoke", "version": "0"}}}


def check(name: str, ok: bool, detail: str = "") -> None:
    print(f"{'ok  ' if ok else 'FAIL'} {name}" + (f" ({detail})" if detail else ""))
    if not ok:
        sys.exit(1)


async def tool_call(base: str, key: str) -> dict:
    from mcp import ClientSession
    from mcp.client.streamable_http import streamablehttp_client

    headers = {"Authorization": f"Bearer {key}"} if key else {}
    async with streamablehttp_client(f"{base}/mcp", headers=headers) as (r, w, _):
        async with ClientSession(r, w) as s:
            await s.initialize()
            tools = {t.name for t in (await s.list_tools()).tools}
            res = await s.call_tool("hg_status", {})
            return {"tools": tools, "status": json.loads(res.content[0].text)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("base", help="server origin, e.g. https://heritagegraph.cair-nepal.org")
    ap.add_argument("--key", default="", help="an MCP_API_KEYS key; omit for a public server")
    ap.add_argument("--mcp-only", action="store_true",
                    help="skip /healthz and /readyz, for a host that routes only /mcp publicly")
    ap.add_argument("--expect-not-ready", action="store_true",
                    help="expect /readyz to be 503 (no graph to read) and skip the tool call")
    args = ap.parse_args(argv)
    base = args.base.rstrip("/")

    with httpx.Client(timeout=20) as c:
        if not args.mcp_only:
            r = c.get(f"{base}/healthz")
            check("healthz", r.status_code == 200, str(r.status_code))
            r = c.get(f"{base}/readyz")
            want = 503 if args.expect_not_ready else 200
            check("readyz", r.status_code == want, f"{r.status_code}, expected {want}")
        if args.key:
            r = c.post(f"{base}/mcp", json=INIT,
                       headers={"accept": "application/json, text/event-stream"})
            check("mcp refuses a call without a key", r.status_code == 401, str(r.status_code))
    if args.expect_not_ready:
        return 0
    out = asyncio.run(tool_call(base, args.key))
    check("tools listed", {"hg_ask", "hg_status"} <= out["tools"], f"{len(out['tools'])} tools")
    triples = out["status"].get("kg", {}).get("triples")
    check("hg_status", bool(triples), f"{triples} triples")
    return 0


if __name__ == "__main__":
    sys.exit(main())
