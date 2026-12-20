#!/usr/bin/env python3
"""Serve an Oxigraph store over the SPARQL 1.1 protocol, for local testing.

Stands in for the Oxigraph server the platform runs in Docker, so the whole
chain can be tested on a laptop: MCP server -> platform CARE proxy -> this.
Same query engine (pyoxigraph), read-only, one endpoint: /query (GET or POST).

    python scripts/serve_store.py --store ../oxigraph_db-copy --port 7879

Open a *copy* of a store another process is writing to; RocksDB allows one
writer. Development only: no auth, no limits.
"""

from __future__ import annotations

import argparse
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse


def make_handler(store):
    import pyoxigraph as ox

    class Handler(BaseHTTPRequestHandler):
        def _answer(self, query: str) -> None:
            if not query.strip():
                self._send(400, "text/plain", b"query is required")
                return
            try:
                result = store.query(query)
            except (SyntaxError, ValueError, OSError) as e:
                self._send(400, "text/plain", str(e).encode())
                return
            if isinstance(result, (ox.QuerySolutions, ox.QueryBoolean)):
                body = result.serialize(format=ox.QueryResultsFormat.JSON)
                self._send(200, "application/sparql-results+json", body)
            else:  # CONSTRUCT / DESCRIBE
                body = ox.serialize(result, format=ox.RdfFormat.N_TRIPLES)
                self._send(200, "application/n-triples", body)

        def _send(self, status: int, ctype: str, body: bytes) -> None:
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):  # noqa: N802
            url = urlparse(self.path)
            if url.path != "/query":
                self._send(404, "text/plain", b"only /query")
                return
            self._answer(parse_qs(url.query).get("query", [""])[0])

        def do_POST(self):  # noqa: N802
            if urlparse(self.path).path != "/query":
                self._send(404, "text/plain", b"only /query")
                return
            raw = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode("utf-8")
            if "application/x-www-form-urlencoded" in (self.headers.get("Content-Type") or ""):
                raw = parse_qs(raw).get("query", [""])[0]
            self._answer(raw)

        def log_message(self, fmt, *args):  # quiet unless asked
            if self.server.verbose:
                sys.stderr.write(fmt % args + "\n")

    return Handler


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--store", required=True, help="Oxigraph store directory (opened read-only)")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=7879)
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args(argv)

    import pyoxigraph as ox

    store = ox.Store.read_only(args.store)
    server = ThreadingHTTPServer((args.host, args.port), make_handler(store))
    server.verbose = args.verbose
    print(f"serving {args.store} at http://{args.host}:{args.port}/query", file=sys.stderr)
    server.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
