"""The search service: the only module consumers import.

The website, the assistant and the MCP server all call these functions, so
ranking, filters and the publication gate behave the same everywhere.

**Publication gate.** Index rows exist only for published records, but every
function here re-checks each hit against ``published_metadata_q()`` before
returning it. There is deliberately no parameter that widens visibility.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import asdict, dataclass, field
from typing import Any, Callable, Literal

from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data import structure_types
from django.core.cache import cache
from django.db.models import CharField, Count, Q
from django.db.models.functions import Cast

from . import versioning
from .backends import get_backend
from .backends.base import Match
from .dates import PERIOD_BY_KEY, PERIODS
from .models import SearchDocument, SearchQueryLog, SearchSuggestion
from .normalize import clean_query, normalize, tokens

logger = logging.getLogger(__name__)

SUGGEST_MIN_CHARS = 2
SUGGEST_MAX_LIMIT = 10
SUGGEST_CACHE_SECONDS = 300
FACET_CACHE_SECONDS = 60
MAX_PAGE_SIZE = 60
MAX_WINDOW = 600
MAX_RETRIEVE = 50
SNIPPET_CHARS = 220
RRF_C = 60


class SearchInputError(ValueError):
    """The caller sent a parameter the service cannot use (maps to HTTP 400)."""


@dataclass(frozen=True)
class Hit:
    ref: str  # public id: a Wikidata QID or hg-<kind>-<pk>
    kind: str
    category: str
    title: str
    snippet: str
    url: str  # site-relative public page, used as the citation
    facets: dict[str, Any]
    score: float
    matched_label: str = ""

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class SearchResult:
    query: str
    total: int
    page: int
    page_size: int
    hits: list[Hit]
    facets: dict[str, Any]
    did_you_mean: list[str] = field(default_factory=list)


# ── helpers ─────────────────────────────────────────────────────────────


def _kind_keys(category: str = "", kind: str = "") -> tuple[str, ...]:
    if kind and kind not in cat.KIND_BY_KEY:
        raise SearchInputError(f"Unknown kind '{kind}'.")
    if category and category not in cat.CATEGORIES:
        raise SearchInputError(f"Unknown category '{category}'.")
    keys = [
        k.key
        for k in cat.KINDS
        if (not category or k.category == category) and (not kind or k.key == kind)
    ]
    return tuple(keys)


def _published_ids(kind_key: str, ids: list[str]) -> set[str]:
    """Of ``ids``, those whose record is published right now."""
    if not ids:
        return set()
    kind = cat.KIND_BY_KEY[kind_key]
    return {
        str(pk)
        for pk in cat.published(kind).filter(pk__in=ids).values_list("pk", flat=True)
    }


def _gate(items: list[Any], kind_of, id_of) -> list[Any]:
    """Keep only items whose record is currently published, preserving order."""
    by_kind: dict[str, list[str]] = {}
    for it in items:
        by_kind.setdefault(kind_of(it), []).append(id_of(it))
    live = {k: _published_ids(k, ids) for k, ids in by_kind.items()}
    return [it for it in items if id_of(it) in live[kind_of(it)]]


def index_ready() -> bool:
    """True once the index has rows. Cached per index version for a minute."""
    key = f"search:ready:{versioning.current()}"
    ready = cache.get(key)
    if ready is None:
        ready = SearchSuggestion.objects.exists()
        cache.set(key, ready, 60)
    return ready


def make_snippet(body: str, terms: list[str], width: int = SNIPPET_CHARS) -> str:
    body = " ".join((body or "").split())
    if len(body) <= width:
        return body
    lower = normalize(body)
    start = 0
    if len(lower) == len(body):  # offsets only line up when normalisation kept lengths
        for t in terms:
            i = lower.find(t)
            if i >= 0:
                start = max(0, i - width // 4)
                break
    snippet = body[start : start + width].strip()
    return ("…" if start else "") + snippet + ("…" if start + width < len(body) else "")


# ── autocomplete ────────────────────────────────────────────────────────


def suggest_matches(q: str, category: str = "", limit: int = 6) -> list[Match]:
    """Ranked, published-only name matches for the search box."""
    nq = normalize(clean_query(q))
    if len(nq) < SUGGEST_MIN_CHARS:
        return []
    limit = min(max(1, int(limit)), SUGGEST_MAX_LIMIT)
    kinds = _kind_keys(category=category)
    key = (
        "search:suggest:"
        + hashlib.md5(
            f"{versioning.current()}|{','.join(kinds)}|{limit}|{nq}".encode()
        ).hexdigest()
    )
    cached = cache.get(key)
    if cached is not None:
        return [Match(*row) for row in cached]
    found = get_backend().suggest(nq, kinds, limit * 2)
    live = _gate(found, lambda m: m.kind, lambda m: m.object_id)[:limit]
    cache.set(
        key,
        [(m.kind, m.object_id, m.label, m.is_primary, m.bucket) for m in live],
        SUGGEST_CACHE_SECONDS,
    )
    return live


def matching_ids(kind_key: str, q: str, limit: int = 2000) -> list[str]:
    """Record ids of one kind that match ``q`` (typos and aliases included)."""
    nq = normalize(clean_query(q))
    if not nq or kind_key not in cat.KIND_BY_KEY:
        return []
    backend = get_backend()
    qs = SearchDocument.objects.filter(kind=kind_key)
    return [d.object_id for d, _ in backend.ranked(qs, nq, 0, limit)]


# ── full search ─────────────────────────────────────────────────────────


def _filtered(
    *,
    kinds: tuple[str, ...],
    place: str = "",
    type_: str = "",
    period: str = "",
    year_from: int | None = None,
    year_to: int | None = None,
):
    qs = SearchDocument.objects.filter(kind__in=kinds)
    if place:
        qs = qs.filter(place__iexact=place)
    if type_:
        # A class in the ontology's structure tree takes in the classes under it.
        wanted = Q(pk__in=[])
        for value in structure_types.expand(type_):
            if structure_types.node_of(value):
                wanted |= Q(type__iregex=structure_types.pattern(value))
            else:
                wanted |= Q(type__iexact=value)
        qs = qs.filter(wanted)
    if period:
        if period not in PERIOD_BY_KEY:
            raise SearchInputError(f"Unknown period '{period}'.")
        year_from, year_to = PERIOD_BY_KEY[period]
    if year_from is not None and year_to is not None and year_from > year_to:
        raise SearchInputError("year_from must not be after year_to.")
    if year_from is not None:
        qs = qs.filter(year_end__gte=year_from)
    if year_to is not None:
        qs = qs.filter(year_start__lte=year_to)
    return qs


def _facets(qs) -> dict[str, Any]:
    qs = qs.order_by()
    period_counts = qs.aggregate(
        **{
            f"p_{i}": Count("pk", filter=Q(year_end__gte=lo, year_start__lte=hi))
            for i, (_, lo, hi) in enumerate(PERIODS)
        }
    )
    return {
        "kind": list(
            qs.values("kind").annotate(count=Count("pk")).order_by("-count", "kind")
        ),
        "place": list(
            qs.exclude(place="")
            .values("place")
            .annotate(count=Count("pk"))
            .order_by("-count", "place")[:20]
        ),
        "type": list(
            qs.exclude(type="")
            .values("type")
            .annotate(count=Count("pk"))
            .order_by("-count", "type")[:20]
        ),
        "period": [
            {"period": key, "count": period_counts[f"p_{i}"]}
            for i, (key, _, _) in enumerate(PERIODS)
        ],
    }


def _hits(window: list[tuple[SearchDocument, float]], terms: list[str]) -> list[Hit]:
    live = _gate(window, lambda ds: ds[0].kind, lambda ds: ds[0].object_id)
    by_kind: dict[str, list[SearchDocument]] = {}
    for doc, _ in live:
        by_kind.setdefault(doc.kind, []).append(doc)
    qids: dict[str, dict[str, str]] = {
        k: cat.qids_for(cat.KIND_BY_KEY[k].model, [d.object_id for d in docs])
        for k, docs in by_kind.items()
    }
    out = []
    for doc, score in live:
        kind = cat.KIND_BY_KEY[doc.kind]
        public = cat.public_id(kind, doc.object_id, qids[doc.kind].get(doc.object_id))
        years = [doc.year_start, doc.year_end] if doc.year_start is not None else None
        out.append(
            Hit(
                ref=public,
                kind=doc.kind,
                category=doc.category,
                title=doc.title,
                snippet=make_snippet(doc.body, terms),
                url=f"/heritage/{public}",
                facets={"place": doc.place, "type": doc.type, "years": years},
                score=round(float(score), 4),
            )
        )
    return out


def search(
    q: str = "",
    *,
    category: str = "",
    kind: str = "",
    place: str = "",
    type_: str = "",
    period: str = "",
    year_from: int | None = None,
    year_to: int | None = None,
    page: int = 1,
    page_size: int = 24,
    channel: str = "web",
    log: bool = True,
) -> SearchResult:
    """Ranked, faceted search over published records."""
    query = clean_query(q)
    nq = normalize(query)
    page = max(1, int(page))
    page_size = min(max(1, int(page_size)), MAX_PAGE_SIZE)
    if page * page_size > MAX_WINDOW:
        raise SearchInputError("Page is too deep; narrow the search.")
    kinds = _kind_keys(category=category, kind=kind)
    qs = _filtered(
        kinds=kinds,
        place=clean_query(place, 200),
        type_=clean_query(type_, 100),
        period=period,
        year_from=year_from,
        year_to=year_to,
    )
    backend = get_backend()
    offset = (page - 1) * page_size
    if nq:
        matched = backend.match(qs, nq)
        total = matched.count()
        window = backend.ranked(qs, nq, offset, page_size)
        facets = _facets(SearchDocument.objects.filter(pk__in=matched.values("pk")))
    else:
        total = qs.count()
        window = [
            (d, 0.0)
            for d in qs.order_by("title_norm", "pk")[offset : offset + page_size]
        ]
        facets = _facets(qs)
    terms = tokens(query)
    hits = _hits(window, terms)
    did_you_mean: list[str] = []
    if nq and total == 0:
        did_you_mean = _did_you_mean(nq, kinds)
    if log and query:
        log_query(query, channel, kind=kind, result_count=total)
    return SearchResult(query, total, page, page_size, hits, facets, did_you_mean)


def _did_you_mean(nq: str, kinds: tuple[str, ...]) -> list[str]:
    plain = " ".join(w for w in nq.replace('"', " ").split() if not w.startswith("-"))
    if len(plain) < SUGGEST_MIN_CHARS:
        return []
    found = _gate(
        get_backend().suggest(plain, kinds, 6), lambda m: m.kind, lambda m: m.object_id
    )
    labels: list[str] = []
    for m in found:
        if m.label not in labels:
            labels.append(m.label)
    return labels[:3]


def filter_ids(kind_key: str, *, place: str = "", type_: str = "", period: str = ""):
    """Record ids (as text) of one kind that satisfy the facet filters.

    A lazy queryset, for use as a subquery: a period can hold most of the
    catalog, so the ids are never listed or cut off here.
    """
    qs = _filtered(
        kinds=(kind_key,),
        place=clean_query(place, 200),
        type_=clean_query(type_, 100),
        period=period,
    )
    return qs.order_by().values("object_id")


def _merged(qs, column: str, key_of) -> list[tuple[str, int, list[str]]]:
    """``(spelling, count, spellings)`` per value of ``column``, largest first.
    Values the filter treats as one are one, under their commonest spelling.
    """
    rows = (
        qs.exclude(**{column: ""})
        .values_list(column)
        .annotate(count=Count("pk"))
        .order_by("-count", column)
    )
    merged: dict[str, list] = {}
    for value, n in rows:
        row = merged.setdefault(key_of(value), [value, 0, []])
        row[1] += n
        row[2].append(value)
    return sorted(
        (tuple(row) for row in merged.values()), key=lambda r: (-r[1], r[0])
    )


def catalog_facets(rows_without: Callable[[str], Any]) -> dict[str, Any]:
    """The public catalog's index facets.

    ``rows_without(facet)`` is the index rows of the results with that facet's
    own filter taken off, so a count is what choosing the value returns.
    ``""`` takes nothing off.
    """
    type_rows = rows_without("type").order_by()
    types = _merged(
        type_rows, "type", lambda v: structure_types.node_of(v) or v.lower()
    )
    tree = structure_types.tree_counts(
        {value: n for value, n, _spellings in types}
    )
    in_tree = {row["type"]: row["count"] for row in tree}
    return {
        "kind": _facets(rows_without(""))["kind"],
        "place": [
            {"place": value, "count": n}
            for value, n, _ in _merged(
                rows_without("place").order_by(), "place", str.lower
            )[:20]
        ],
        # A class counts what choosing it returns: itself and the classes under it.
        "type": sorted(
            (
                {
                    "type": value,
                    "count": in_tree.get(structure_types.node_of(value), n),
                }
                for value, n, _ in types
            ),
            key=lambda r: (-r["count"], r["type"]),
        )[:20],
        "period": _facets(rows_without("period"))["period"],
        # The ontology's structure classes, a parent counting its children.
        "type_tree": tree,
    }


def index_rows(
    kinds: tuple[str, ...], *, place: str = "", type_: str = "", period: str = ""
):
    """Index rows of ``kinds`` under the facet filters."""
    return _filtered(
        kinds=kinds,
        place=clean_query(place, 200),
        type_=clean_query(type_, 100),
        period=period,
    )


# ── retrieval for AI consumers ──────────────────────────────────────────


def rrf_merge(*lists: list[Hit], k: int = 10, c: int = RRF_C) -> list[Hit]:
    """Reciprocal rank fusion of ranked hit lists, de-duplicated by record."""
    scores: dict[tuple[str, str], list[Any]] = {}
    for lst in lists:
        for rank, hit in enumerate(lst):
            entry = scores.setdefault((hit.kind, hit.ref), [hit, 0.0])
            entry[1] += 1.0 / (c + rank + 1)
    ranked = sorted(scores.values(), key=lambda e: -e[1])
    return [Hit(**{**asdict(h), "score": round(s, 6)}) for h, s in ranked[: max(0, k)]]


def retrieve(
    query: str,
    *,
    filters: dict[str, Any] | None = None,
    k: int = 10,
    mode: Literal["keyword", "hybrid"] = "keyword",
    channel: str = "assistant",
) -> list[Hit]:
    """The retrieval entry point for the assistant and the MCP server.

    Published records only. ``filters`` accepts category, kind, place, type,
    period, year_from, year_to. ``hybrid`` fuses keyword and semantic results
    when embeddings are available and falls back to keyword otherwise.
    """
    f = dict(filters or {})
    allowed = {"category", "kind", "place", "type", "period", "year_from", "year_to"}
    unknown = set(f) - allowed
    if unknown:
        raise SearchInputError(f"Unknown filter(s): {', '.join(sorted(unknown))}.")
    k = min(max(1, int(k)), MAX_RETRIEVE)
    result = search(
        query,
        category=f.get("category", ""),
        kind=f.get("kind", ""),
        place=f.get("place", ""),
        type_=f.get("type", ""),
        period=f.get("period", ""),
        year_from=f.get("year_from"),
        year_to=f.get("year_to"),
        page=1,
        page_size=min(MAX_PAGE_SIZE, max(k, 1) * (3 if mode == "hybrid" else 1)),
        channel=channel,
    )
    if mode == "hybrid":
        from . import semantic

        if semantic.available():
            kinds = _kind_keys(category=f.get("category", ""), kind=f.get("kind", ""))
            sem = semantic.search(query, kinds=kinds, limit=MAX_PAGE_SIZE)
            return rrf_merge(result.hits, sem, k=k)
    return result.hits[:k]


# ── vocabulary and records (MCP and filters) ────────────────────────────

VOCAB_FACETS = ("place", "type", "kind", "period")


def vocabulary(facet: str, prefix: str = "", limit: int = 20) -> list[dict[str, Any]]:
    """Values a filter accepts, so a caller can pick a real one."""
    if facet not in VOCAB_FACETS:
        raise SearchInputError(f"facet must be one of {', '.join(VOCAB_FACETS)}.")
    limit = min(max(1, int(limit)), 50)
    if facet == "kind":
        rows = [
            {"value": k.key, "label": k.class_label, "category": k.category}
            for k in cat.KINDS
        ]
    elif facet == "period":
        rows = [{"value": key, "label": key} for key, _, _ in PERIODS]
    else:
        col = facet
        qs = SearchDocument.objects.exclude(**{col: ""})
        p = clean_query(prefix, 60)
        if p:
            qs = qs.filter(**{f"{col}__istartswith": p})
        rows = [
            {"value": r[col], "label": r[col], "count": r["count"]}
            for r in qs.values(col)
            .annotate(count=Count("pk"))
            .order_by("-count", col)[:limit]
        ]
        return rows
    p = normalize(prefix)
    return [r for r in rows if not p or normalize(r["value"]).startswith(p)][:limit]


def get_record(ref: str) -> dict[str, Any] | None:
    """The public record for ``ref``, or None (missing and unpublished look alike)."""
    resolved = cat.resolve(ref)  # already limited to published records
    if resolved is None:
        return None
    kind, obj = resolved
    return cat.record(kind, obj)


# ── logging ─────────────────────────────────────────────────────────────


def log_query(
    query: str, channel: str, *, kind: str = "", result_count: int = 0
) -> None:
    """Record what was searched. Never raises; stores no user, IP or prompt."""
    try:
        SearchQueryLog.objects.create(
            query=normalize(query)[:80],
            channel=channel if channel in {"web", "assistant", "mcp"} else "web",
            kind=kind[:32],
            result_count=result_count,
        )
    except Exception:
        logger.warning("search query log failed", exc_info=True)


def log_click(query: str, ref: str) -> None:
    """Attach a clicked record to the latest matching query log."""
    try:
        row = (
            SearchQueryLog.objects.filter(query=normalize(query)[:80], clicked_ref="")
            .order_by("-created_at")
            .first()
        )
        if row is not None:
            row.clicked_ref = ref[:80]
            row.save(update_fields=["clicked_ref", "updated_at"])
    except Exception:
        logger.warning("search click log failed", exc_info=True)
