"""Anonymous read endpoints for the landing site. See ``public_catalog`` for the contract."""

from __future__ import annotations

from apps.cidoc_data import public_catalog as cat
from django.views.decorators.cache import cache_control
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

DEFAULT_PAGE_SIZE = 24
MAX_PAGE_SIZE = 60
# Merging categories reads (page * page_size) rows from each model; bound it.
MAX_WINDOW = 600

SORTS = ("name", "recent")

# Browsers and the landing site's server cache may keep a response briefly;
# a CDN may serve a stale one while revalidating. Records change rarely.
_cache = cache_control(public=True, max_age=60, stale_while_revalidate=300)


def _int(request, name: str, default: int) -> int | None:
    raw = request.GET.get(name)
    if raw in (None, ""):
        return default
    try:
        return int(raw)
    except ValueError:
        return None


def _order(qs, sort: str):
    return qs.order_by("-created_at", "-id") if sort == "recent" else qs.order_by("name", "id")


@extend_schema(
    operation_id="public_records_list",
    summary="Browse and search the public catalog",
    parameters=[
        OpenApiParameter("category", str, description="One of " + ", ".join(cat.CATEGORIES) + "; omit for all."),
        OpenApiParameter("q", str, description="Text search across names (including Nepali labels) and descriptions."),
        OpenApiParameter("has_image", bool, description="Only records with a credited image."),
        OpenApiParameter("sort", str, description="name (default) or recent."),
        OpenApiParameter("page", int),
        OpenApiParameter("page_size", int, description=f"Default {DEFAULT_PAGE_SIZE}, maximum {MAX_PAGE_SIZE}."),
    ],
)
@api_view(["GET"])
@permission_classes([AllowAny])
@_cache
def public_records(request):
    category = (request.GET.get("category") or "").strip()
    q = (request.GET.get("q") or "").strip()
    sort = (request.GET.get("sort") or "name").strip()
    has_image = (request.GET.get("has_image") or "").lower() in ("1", "true", "yes")

    if category and category not in cat.CATEGORIES:
        return Response({"error": f"Unknown category '{category}'."}, status=400)
    if sort not in SORTS:
        return Response({"error": f"Unknown sort '{sort}'."}, status=400)
    page = _int(request, "page", 1)
    size = _int(request, "page_size", DEFAULT_PAGE_SIZE)
    if page is None or size is None:
        return Response({"error": "page and page_size must be integers."}, status=400)
    page = max(1, page)
    size = min(max(1, size), MAX_PAGE_SIZE)
    if page * size > MAX_WINDOW:
        return Response({"error": "Page is too deep; narrow the search."}, status=400)

    def queryset(kind):
        qs = cat.published(kind)
        if q:
            qs = qs.filter(cat.search_q(kind, q)).distinct()
        if has_image:
            qs = qs.exclude(media=[])
        return qs

    # Counts per category always reflect the current query, so the UI can show
    # how many results each tab would hold.
    counts = dict.fromkeys(cat.CATEGORIES, 0)
    for kind in cat.KINDS:
        counts[kind.category] += queryset(kind).count()

    kinds = [k for k in cat.KINDS if not category or k.category == category]
    total = sum(queryset(k).count() for k in kinds)
    window = page * size

    keyed: list[tuple] = []
    for kind in kinds:
        objs = list(_order(queryset(kind), sort)[:window])
        for obj, row in zip(objs, cat.cards(kind, objs)):
            # "recent" merges kinds by when each record was created; ids are
            # QIDs or hg- refs and say nothing about age across models.
            key = (
                (row["name"].casefold(), row["id"])
                if sort == "name"
                else (-(obj.created_at.timestamp() if obj.created_at else 0), row["id"])
            )
            keyed.append((key, row))
    keyed.sort(key=lambda kr: kr[0])
    rows = [row for _, row in keyed]
    results = rows[(page - 1) * size : window]

    return Response(
        {
            "q": q,
            "category": category,
            "counts": counts,
            "total": total,
            "page": page,
            "page_size": size,
            "total_pages": max(1, -(-total // size)),
            "results": results,
        }
    )


@extend_schema(
    operation_id="public_records_suggest",
    summary="Ranked name suggestions for a search box",
    parameters=[
        OpenApiParameter("q", str, description=f"At least {cat.SUGGEST_MIN_CHARS} characters."),
        OpenApiParameter("category", str, description="Limit to one category; omit for all."),
        OpenApiParameter("limit", int, description=f"Default 6, maximum {cat.SUGGEST_MAX_LIMIT}."),
    ],
)
@api_view(["GET"])
@permission_classes([AllowAny])
@_cache
def public_suggest(request):
    category = (request.GET.get("category") or "").strip()
    if category and category not in cat.CATEGORIES:
        return Response({"error": f"Unknown category '{category}'."}, status=400)
    limit = _int(request, "limit", 6)
    if limit is None:
        return Response({"error": "limit must be an integer."}, status=400)
    q = (request.GET.get("q") or "").strip()
    return Response({"q": q, "results": cat.suggest(q, category, limit)})


@extend_schema(
    operation_id="public_records_retrieve",
    summary="One public record, by Wikidata QID or local hg- reference",
)
@api_view(["GET"])
@permission_classes([AllowAny])
@_cache
def public_record(request, ref: str):
    found = cat.resolve(ref)
    if found is None:
        return Response({"error": "Record not found."}, status=404)
    kind, obj = found
    payload = cat.record(kind, obj)
    # Alias references (a QID asked for as hg-… or the reverse) point at the canonical id.
    payload["canonical"] = payload["id"] == ref
    return Response(payload)
