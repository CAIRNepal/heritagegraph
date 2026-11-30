#!/usr/bin/env python3
"""Smoke check: public landing app + public API, over plain HTTP (stdlib only).

Run against an already-running API and landing app:

    HG_API_URL=http://127.0.0.1:8000 HG_LANDING_URL=http://127.0.0.1:3001 \
        python tests/run_landing_smoke.py

Exit code 0 = all checks passed (a skipped record-page check is reported, not
failed). Non-zero = at least one check failed or a service was unreachable.
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request

API = os.environ.get("HG_API_URL", "http://127.0.0.1:8000").rstrip("/")
LANDING = os.environ.get("HG_LANDING_URL", "http://127.0.0.1:3001").rstrip("/")
CIDOC = f"{API}/api/v1/cidoc"
CATEGORIES = ["monuments", "festivals", "deities", "persons", "guthis", "rituals"]
ONTOLOGY_KEY = {"monuments": "monument", "festivals": "festival", "deities": "deity",
                "persons": "person", "guthis": "guthi", "rituals": "ritual"}
PUBLIC_PATHS = [f"/api/v1/cidoc/{n}/" for n in ("discovery", "search", "featured", "related")]
ROW_KEYS = {"id", "resource", "type", "name", "summary"}
DISCOVERY_KEYS = {"q", "type", "counts", "results", "page", "page_size", "total", "total_pages", "next", "previous"}

failures: list[str] = []


def get(url: str) -> tuple[int, str]:
    req = urllib.request.Request(url, headers={"Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", "replace")


def check(label: str, ok: bool, detail: str = "") -> bool:
    print(f"  {'OK  ' if ok else 'FAIL'} {label}" + (f"  ({detail})" if detail and not ok else ""))
    if not ok:
        failures.append(label)
    return ok


def get_json(url: str):
    status, body = get(url)
    try:
        return status, json.loads(body)
    except ValueError:
        return status, None


def main() -> int:
    print(f"API:     {API}\nLanding: {LANDING}\n")

    print("Public API")
    try:
        status, disc = get_json(f"{CIDOC}/discovery/?type=monuments&page_size=5")
    except OSError as exc:
        print(f"  FAIL API unreachable: {exc}")
        return 1
    ok = check("discovery 200", status == 200, str(status)) and disc is not None
    if ok:
        check("discovery has documented keys", DISCOVERY_KEYS <= set(disc), str(sorted(DISCOVERY_KEYS - set(disc))))
        check("discovery counts cover all categories", set(disc["counts"]) == set(CATEGORIES))
        check("discovery page_size honoured", disc["page_size"] == 5 and len(disc["results"]) <= 5)
        for row in disc["results"]:
            check(f"discovery row shape ({row.get('id')})", ROW_KEYS <= set(row))
    s400, _ = get(f"{CIDOC}/discovery/?type=nonsense")
    check("discovery rejects unknown type (400)", s400 == 400, str(s400))

    status, feat = get_json(f"{CIDOC}/featured/?limit=3")
    check("featured 200", status == 200 and feat is not None, str(status))
    if feat:
        check("featured has type/limit/results", {"type", "limit", "results"} <= set(feat))
        check("featured respects limit", feat["limit"] == 3 and len(feat["results"]) <= 3)
        for row in feat["results"]:
            check(f"featured row shape ({row.get('id')})", ROW_KEYS <= set(row))

    status, schema = get_json(f"{API}/schema/public/?format=json")
    check("/schema/public/ 200 JSON", status == 200 and schema is not None, str(status))
    if schema:
        paths = set(schema.get("paths", {}))
        for p in PUBLIC_PATHS:
            check(f"/schema/public/ lists {p}", p in paths)
        leaked = [p for p in paths if p.startswith("/data/") or "/contribute" in p]
        check("/schema/public/ lists no curator paths", not leaked, ", ".join(leaked[:3]))

    # Find one published record via the API (any category with count > 0).
    record = None
    if disc:
        for cat in CATEGORIES:
            if disc["counts"].get(cat):
                _, d = get_json(f"{CIDOC}/discovery/?type={cat}&page_size=1")
                if d and d["results"]:
                    record = d["results"][0]
                    break
    if record:
        status, rel = get_json(f"{CIDOC}/related/?domain={ONTOLOGY_KEY[record['resource']]}&id={record['id']}")
        check("related responds with documented shape", status in (200, 400) and (status == 400 or "groups" in rel), str(status))

    print("\nLanding app")
    status, body = get(f"{LANDING}/")
    check("/ 200", status == 200, str(status))
    check("/ has Curator access link", "Curator access" in body)
    check("/ has search form", "Explore Nepal" in body)
    m = re.search(r'href="(/_next/static/[^"]+\.css)"', body)
    if m:
        css_status, _ = get(f"{LANDING}{m.group(1)}")
        check("/ stylesheet asset is served (static files copied)", css_status == 200, str(css_status))
    else:
        check("/ links a stylesheet", False)
    status, body = get(f"{LANDING}/explore")
    check("/explore 200", status == 200, str(status))
    status, body = get(f"{LANDING}/explore?category=monuments&q=test&page=1")
    check("/explore with URL state 200", status == 200, str(status))
    status, body = get(f"{LANDING}/api")
    check("/api 200", status == 200, str(status))
    check("/api documents discovery path", "/api/v1/cidoc/discovery/" in body)

    if record:
        url = f"{LANDING}/view/{record['resource']}/{record['id']}"
        status, body = get(url)
        check(f"record page 200 ({record['resource']}/{record['id']})", status == 200, str(status))
        name = (record.get("name") or "").replace("&", "&amp;")
        check("record page shows record name", name in body or (record.get("name") or "") in body)
    else:
        print("  SKIP record page: API has no published records (seed one accepted record to enable)")
    status, _ = get(f"{LANDING}/view/monuments/does-not-exist-000")
    check("unknown record page is 404", status == 404, str(status))

    print()
    if failures:
        print(f"SMOKE FAILED: {len(failures)} check(s) failed")
        return 1
    print("SMOKE PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
