"""The functions the MCP server exposes, kept free of the MCP SDK.

Each one is a thin wrapper over ``apps.search.services``, so an AI client sees
exactly what the website shows: published records only, the same ranking. They
return plain dicts and never raise to the caller; an error is ``{"error": ...}``.
"""

from __future__ import annotations

from typing import Any

from django.core.cache import cache

from . import services

MAX_LIMIT = 25
RATE_PER_MINUTE = 60


def _rate_limited(bucket: str) -> bool:
    """A shared counter per minute. The cache is Redis in production."""
    import time

    key = f"search:mcp:{bucket}:{int(time.time() // 60)}"
    try:
        cache.add(key, 0, 70)
        return cache.incr(key) > RATE_PER_MINUTE
    except Exception:
        return False


def search_catalog(
    query: str,
    kind: str | None = None,
    place: str | None = None,
    period: str | None = None,
    from_year: int | None = None,
    to_year: int | None = None,
    limit: int = 10,
) -> dict[str, Any]:
    """Search published heritage records by name, alias or topic.

    Use lookup_vocabulary to find valid values for kind, place and period.
    Results carry a ref that get_record accepts.
    """
    if _rate_limited("search"):
        return {"error": "Rate limit reached; try again in a minute."}
    filters = {
        "kind": kind or "",
        "place": place or "",
        "period": period or "",
        "year_from": from_year,
        "year_to": to_year,
    }
    try:
        hits = services.retrieve(
            query,
            filters={k: v for k, v in filters.items() if v not in ("", None)},
            k=min(max(1, int(limit)), MAX_LIMIT),
            mode="hybrid",
            channel="mcp",
        )
    except (services.SearchInputError, ValueError) as exc:
        return {"error": str(exc)}
    return {"query": query, "results": [h.as_dict() for h in hits]}


def get_record(ref: str) -> dict[str, Any]:
    """The full public record for a ref: facts, relations, sources, licence."""
    if _rate_limited("record"):
        return {"error": "Rate limit reached; try again in a minute."}
    record = services.get_record((ref or "").strip())
    return record if record is not None else {"error": "Record not found."}


def lookup_vocabulary(facet: str, prefix: str = "", limit: int = 20) -> dict[str, Any]:
    """Valid filter values: facet is place, type, kind or period."""
    if _rate_limited("vocabulary"):
        return {"error": "Rate limit reached; try again in a minute."}
    try:
        return {"facet": facet, "results": services.vocabulary(facet, prefix, limit)}
    except (services.SearchInputError, ValueError) as exc:
        return {"error": str(exc)}
