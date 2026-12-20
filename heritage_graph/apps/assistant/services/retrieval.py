from __future__ import annotations

from apps.cidoc_data.discovery import (
    DISCOVERY_TYPE_MAP,
    discovery_row,
    filtered_discovery_queryset,
)

DEFAULT_PER_TYPE = 2
MAX_SOURCES = 24
DEFAULT_MAX_CONTEXT_CHARS = 12_000


def build_graph_context(
    user_query: str,
    *,
    per_type: int = DEFAULT_PER_TYPE,
    max_chars: int = DEFAULT_MAX_CONTEXT_CHARS,
) -> tuple[str, list[dict[str, str]]]:
    """
    Public-facing discovery text + lightweight source list for the assistant (no auth).

    Ranked by the shared search service (``apps.search``), so the assistant sees
    the same results as the website, typo-tolerant and across aliases. Until the
    search index has been built (``manage.py search_reindex``) it falls back to
    the plain substring discovery query below.
    """
    if not (user_query or "").strip():
        return "", []
    from apps.search import services

    if services.index_ready():
        return _ranked_context(user_query.strip(), per_type, max_chars)
    return _substring_context(user_query, per_type=per_type, max_chars=max_chars)


def _ranked_context(
    q: str, per_type: int, max_chars: int
) -> tuple[str, list[dict[str, str]]]:
    from apps.search import services

    try:
        hits = services.retrieve(q, k=MAX_SOURCES, mode="hybrid", channel="assistant")
    except services.SearchInputError:
        hits = []
    taken: dict[str, int] = {}
    chunks: list[str] = []
    sources: list[dict[str, str]] = []
    for hit in hits:
        if taken.get(hit.category, 0) >= per_type:
            continue
        taken[hit.category] = taken.get(hit.category, 0) + 1
        line = (
            f"- [{hit.category}] {hit.title} (ref: {hit.ref}): {hit.snippet}"
            if hit.snippet
            else f"- [{hit.category}] {hit.title} (ref: {hit.ref})"
        )
        chunks.append(line)
        sources.append(
            {
                "id": hit.ref,
                "type": f"graph_{hit.category}"[:48],
                "title": hit.title[:200],
                "excerpt": hit.snippet[:300],
            }
        )
    if not chunks:
        return (
            "No public graph excerpts matched the latest user turn "
            "(empty query or no match).",
            [],
        )
    text = "Public knowledge excerpts (retrieved; may be incomplete):\n" + "\n".join(chunks)
    if len(text) > max_chars:
        text = f"{text[: max_chars - 1]}…"
    return text, sources


def _substring_context(
    user_query: str,
    *,
    per_type: int = DEFAULT_PER_TYPE,
    max_chars: int = DEFAULT_MAX_CONTEXT_CHARS,
) -> tuple[str, list[dict[str, str]]]:
    q = user_query.strip()
    chunks: list[str] = []
    sources: list[dict[str, str]] = []

    for type_key, (model, fields) in DISCOVERY_TYPE_MAP.items():
        qs = filtered_discovery_queryset(model, fields, q)[:per_type]
        for obj in qs:
            row = discovery_row(obj, type_key)
            name = (row.get("name") or "").strip()
            summary = (row.get("summary") or "").strip()
            if not (name or summary):
                continue
            rid = str(row.get("id", ""))
            tag = f" (ref: {rid})" if rid else ""
            line = (
                f"- [{type_key}] {name}{tag}: {summary}"
                if summary
                else f"- [{type_key}] {name}{tag}"
            )
            chunks.append(line)
            if len(sources) < MAX_SOURCES:
                excerpt = (summary or "")[:300]
                sources.append(
                    {
                        "id": str(row.get("id", "")),
                        "type": f"graph_{type_key}"[:48],
                        "title": (name or type_key)[:200],
                        "excerpt": excerpt,
                    }
                )
    if not chunks:
        msg = (
            "No public graph excerpts matched the latest user turn "
            "(empty query or no match)."
        )
        return (msg, [])

    header = "Public knowledge excerpts (retrieved; may be incomplete):\n"
    body = "\n".join(chunks)
    text = f"{header}{body}"
    if len(text) > max_chars:
        text = f"{text[: max_chars - 1]}…"
    return text, sources
