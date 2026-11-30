"""Dump every registered URL route as a normalised JSON list.

Usage (from heritage_graph/):
    DJANGO_ENV=development python scripts/dump_routes.py > ../heritage_graph_ui/src/lib/__tests__/fixtures/backend-routes.json

Each route is rendered without leading slash; path converters and regex named
groups become `{name}`. Consumed by the UI contract test (api-contract.test.ts).
Regenerate whenever a router/urls.py changes.
"""

import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("DJANGO_ENV", "development")
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "settings")

import django  # noqa: E402

django.setup()

from django.urls import URLPattern, URLResolver, get_resolver  # noqa: E402

GROUP = re.compile(r"\(\?P<(\w+)>(?:[^()]|\([^()]*\))*\)")
CONVERTER = re.compile(r"<(?:\w+:)?(\w+)>")


def render(pattern) -> str:
    raw = str(pattern.pattern)
    raw = GROUP.sub(lambda m: "{" + m.group(1) + "}", raw)
    raw = CONVERTER.sub(lambda m: "{" + m.group(1) + "}", raw)
    raw = raw.replace("^", "").replace("$", "").replace("\Z", "").replace("\.", ".")
    return raw


def walk(patterns, prefix=""):
    for p in patterns:
        part = prefix + render(p)
        if isinstance(p, URLResolver):
            yield from walk(p.url_patterns, part)
        elif isinstance(p, URLPattern):
            yield part


routes = set()
for r in walk(get_resolver().url_patterns):
    if "{format}" in r:
        continue
    routes.add("/" + r.lstrip("/"))
# DRF optional-format suffix variants (`.{format}`) are noise for this contract
routes = sorted(x for x in routes if ".{format}" not in x)
json.dump({"routes": routes}, sys.stdout, indent=1)
print()
