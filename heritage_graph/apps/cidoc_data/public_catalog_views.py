"""Anonymous read endpoints for the landing site. See ``public_catalog`` for the contract."""

from __future__ import annotations

import re

from apps.cidoc_data import (
    catalog_collections,
    catalog_listing,
    catalog_map,
    catalog_related,
    catalog_relations,
)
from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.catalog_cache import cached, limit_explore
from apps.heritage_data.throttles import (
    AnonOrTrustedServerRateThrottle,
    CatalogFacetThrottle,
)
from apps.search import services as search_services
from apps.search.dates import PERIOD_BY_KEY
from django.db.models import Case, CharField, Count, IntegerField, Q, When
from django.db.models.functions import Cast
from django.views.decorators.cache import cache_control
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import (
    api_view,
    permission_classes,
    throttle_classes,
)
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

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


# A name that does not start with a letter: "(unnamed record)", quotes, house numbers.
# Such records are listed after the named ones. Same pattern in SQL and in Python.
NOT_A_LETTER_FIRST = r"^[ -@\[-`{-~]"
_not_a_letter_first = re.compile(NOT_A_LETTER_FIRST)


def _name_key(name: str) -> tuple[bool, str]:
    return (bool(_not_a_letter_first.match(name)), name.casefold())


def _order(qs, sort: str):
    """The "name" order has an index matching it exactly on the large tables
    (migration 0032); change both together.
    """
    if sort == "recent":
        return qs.order_by("-created_at", "-id")
    return qs.annotate(
        _symbol_first=Case(
            When(name__regex=NOT_A_LETTER_FIRST, then=1), default=0, output_field=IntegerField()
        )
    ).order_by("_symbol_first", "name", "id")


@extend_schema(
    operation_id="public_records_list",
    summary="Browse and search the public catalog",
    parameters=[
        OpenApiParameter("category", str, description="One of " + ", ".join(cat.CATEGORIES) + "; omit for all."),
        OpenApiParameter("q", str, description="Text search across names (including Nepali labels) and descriptions."),
        OpenApiParameter("has_image", bool, description="Only records with a credited image."),
        OpenApiParameter("place", str, description="Only records at this place (a value from the facets)."),
        OpenApiParameter("type", str, description="Only records of this type (a value from the facets). A structure class in facets.type_tree includes the classes under it."),
        OpenApiParameter("deity", str, description="Only records linked to this deity (record reference: QID or hg-deity-<n>)."),
        OpenApiParameter("tradition", str, description="Only records linked to this tradition (record reference)."),
        OpenApiParameter("festival", str, description="Only records linked to this festival (record reference)."),
        OpenApiParameter("within", str, description="Only records at this place or at a place inside it (record reference of a place)."),
        OpenApiParameter("map", bool, description="Include clustered map points for the current results."),
        OpenApiParameter("bbox", str, description="With map: only points in west,south,east,north (degrees)."),
        OpenApiParameter("period", str, description="before-1000, 1000-1500, 1500-1768, 1768-1950 or after-1950."),
        OpenApiParameter("facets", bool, description="Include facet counts for the current search."),
        OpenApiParameter("country", str, description="Only records of this country (ISO 3166-1 alpha-2, e.g. NP, TR)."),
        OpenApiParameter("sort", str, description="name (default; names not starting with a letter come last) or recent."),
        OpenApiParameter("cursor", str, description="Instead of page: the records after the last answer, by name. Start with *; follow next_cursor until it is null."),
        *[
            OpenApiParameter(p, str, description="Collection filter; needs its category (objects, manuscripts or documents).")
            for p in catalog_collections.PARAMS
        ],
        OpenApiParameter("page", int),
        OpenApiParameter("page_size", int, description=f"Default {DEFAULT_PAGE_SIZE}, maximum {MAX_PAGE_SIZE}."),
    ],
)
@api_view(["GET"])
@permission_classes([AllowAny])
@throttle_classes(
    [AnonOrTrustedServerRateThrottle, UserRateThrottle, CatalogFacetThrottle]
)
@limit_explore
@_cache
def public_records(request):
    category = (request.GET.get("category") or "").strip()
    q = (request.GET.get("q") or "").strip()
    sort = (request.GET.get("sort") or "name").strip()
    has_image = (request.GET.get("has_image") or "").lower() in ("1", "true", "yes")

    place = (request.GET.get("place") or "").strip()
    type_ = (request.GET.get("type") or "").strip()
    period = (request.GET.get("period") or "").strip()
    want_facets = (request.GET.get("facets") or "").lower() in ("1", "true", "yes")
    country = (request.GET.get("country") or "").strip().upper()
    if period and period not in PERIOD_BY_KEY:
        return Response({"error": f"Unknown period '{period}'."}, status=400)
    if country and not (len(country) == 2 and country.isalpha()):
        return Response({"error": "country must be an ISO 3166-1 alpha-2 code."}, status=400)
    faceted = bool(place or type_ or period)
    want_map = (request.GET.get("map") or "").lower() in ("1", "true", "yes")
    bbox = None
    if want_map and (raw_bbox := (request.GET.get("bbox") or "").strip()):
        bbox = catalog_map.parse_bbox(raw_bbox)
        if bbox is None:
            return Response(
                {"error": "bbox must be west,south,east,north in degrees."},
                status=400,
            )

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
    cursor = request.GET.get("cursor")
    if cursor is not None and sort != "name":
        return Response({"error": "cursor lists records by name only."}, status=400)
    fields, problem = catalog_collections.read(request, category)
    if problem:
        return Response({"error": problem}, status=400)

    chosen: dict[str, int] = {}
    applied: dict[str, dict[str, str]] = {}
    for param in catalog_relations.PARAMS:
        ref = (request.GET.get(param) or "").strip()
        if not ref:
            continue
        found = catalog_relations.resolve_filter(param, ref)
        if found is None:
            # The same answer for a hidden record as for one that never was.
            return Response(
                {"error": f"{param} does not name a published record of that kind."},
                status=400,
            )
        target_kind, target = found
        qid = cat.qids_for(target_kind.model, [target.pk]).get(str(target.pk))
        chosen[param] = target.pk
        applied[param] = {
            "id": cat.public_id(target_kind, target.pk, qid),
            "name": target.name,
        }
    places = (
        catalog_relations.places_within(chosen[catalog_relations.PLACE_PARAM])
        if catalog_relations.PLACE_PARAM in chosen
        else set()
    )
    matches = {
        param: catalog_relations.matching_records(param, pk, places)
        for param, pk in chosen.items()
    }

    conditions: dict[object, object] = {}
    built: dict[tuple, object] = {}
    tallies: dict[tuple, dict[str, int]] = {}

    def left_out(without: str) -> str:
        """``without``, or "" when that filter is not in use anyway."""
        in_use = {"place": place, "type": type_, "period": period, **matches, **fields}
        return without if in_use.get(without) else ""

    def queryset(kind, with_country=True, without=""):
        """``without`` names one filter to leave out."""
        key = (kind.key, with_country and bool(country), left_out(without))
        if key not in built:
            built[key] = build(kind, with_country, without)
        return built[key]

    def build(kind, with_country, without):
        qs = cat.published(kind)
        if country and with_country:
            qs = qs.filter(country=country)
        if q:
            # Built once per kind: the search index lookup behind it is not free.
            if kind.key not in conditions:
                conditions[kind.key] = cat.search_q(kind, q)
            qs = qs.filter(conditions[kind.key])
        narrow = tuple(
            "" if without == name else value
            for name, value in (("place", place), ("type", type_), ("period", period))
        )
        if any(narrow):
            # Facet filters come from the search index (published rows only).
            if (kind.key, narrow) not in conditions:
                conditions[(kind.key, narrow)] = search_services.filter_ids(
                    kind.key, place=narrow[0], type_=narrow[1], period=narrow[2]
                )
            qs = qs.annotate(_ref=Cast("pk", CharField())).filter(
                _ref__in=conditions[(kind.key, narrow)]
            )
        if has_image:
            qs = qs.exclude(media=[])
        for param, matched in matches.items():
            if param != without:
                qs = qs.filter(catalog_relations.filter_q(kind, matched))
        return catalog_collections.apply(kind, qs, category, fields, without)

    def by_country(kind, without="") -> dict[str, int]:
        """Matches per country code, ignoring the country filter: one query
        that every count of the response is read from."""
        key = (kind.key, left_out(without))
        if key not in tallies:
            # No join can repeat a row (see ``test_catalog_speed``), so a plain
            # count, which the covering index answers on its own.
            def tally() -> dict[str, int]:
                return dict(
                    queryset(kind, with_country=False, without=without)
                    .values_list("country")
                    .annotate(n=Count("pk"))
                    .order_by()
                )

            if want_facets or want_map:
                # What decides the rows counted, and nothing else: the category,
                # the country, the sort and the map view all share one count.
                narrowing = [
                    "" if without == name else value
                    for name, value in (("place", place), ("type", type_), ("period", period))
                ]
                relations = sorted((p, pk) for p, pk in chosen.items() if p != without)
                collection = sorted((f, v) for f, v in fields.items() if f != without)
                if collection:
                    # They narrow only the chosen category, and ``language``
                    # belongs to two of them.
                    collection.append(("category", category))
                tallies[key] = cached(
                    "tally",
                    [kind.key, q, has_image, narrowing, relations, collection],
                    tally,
                )
            else:
                tallies[key] = tally()
        return tallies[key]

    def count(kind, without="") -> int:
        found = by_country(kind, without)
        return found.get(country, 0) if country else sum(found.values())

    # Counts per category always reflect the current query, so the UI can show
    # how many results each tab would hold.
    counts = dict.fromkeys(cat.CATEGORIES, 0)
    for kind in cat.KINDS:
        counts[kind.category] += count(kind)

    kinds = [k for k in cat.KINDS if not category or k.category == category]

    # Per-country totals for the current query, ignoring the country filter so
    # the picker can show every country that has records.
    country_counts: dict[str, int] = {}
    country_categories: dict[str, dict[str, int]] = {}
    for kind in kinds:
        for code, n in by_country(kind).items():
            if not code:
                continue
            country_counts[code] = country_counts.get(code, 0) + n
            per = country_categories.setdefault(code, {})
            per[kind.category] = per.get(kind.category, 0) + n

    total = sum(count(k) for k in kinds)
    window = page * size

    # Past the window only a list of one kind is served by number: the database
    # cuts the page itself, so no earlier row is read into memory.
    deep = cursor is None and window > MAX_WINDOW
    holding = [k for k in kinds if count(k)] if deep else []
    if deep and (len(holding) != 1 or window - size >= total):
        return Response(
            {"error": "Page is too deep; narrow the search or use cursor."}, status=400
        )

    keyed: list[tuple] = []
    sources = 0
    for kind in kinds if cursor is None else ():
        if not count(kind):
            continue
        start = window - size if deep else 0
        objs = list(_order(queryset(kind), sort)[start:window])
        sources += bool(objs)
        for obj, row in zip(objs, cat.cards(kind, objs)):
            # "recent" merges kinds by when each record was created; ids are
            # QIDs or hg- refs and say nothing about age across models.
            key = (
                (*_name_key(row["name"]), row["id"])
                if sort == "name"
                else (-(obj.created_at.timestamp() if obj.created_at else 0), row["id"])
            )
            keyed.append((key, row))
    # One source is already in database order. Sorting it again by Python's rules,
    # which place letters such as "İ" differently, would repeat or drop records between pages.
    if sources > 1:
        keyed.sort(key=lambda kr: kr[0])
    rows = [row for _, row in keyed]
    results = rows if deep else rows[(page - 1) * size : window]
    next_cursor = None
    if cursor is not None:
        try:
            results, next_cursor = catalog_listing.page_after(
                [k for k in kinds if count(k)], queryset, _order, _name_key, cursor, size
            )
        except catalog_listing.BadCursor:
            return Response({"error": "Invalid cursor."}, status=400)

    payload = {
        "q": q,
        "category": category,
        "counts": counts,
        "countries": dict(sorted(country_counts.items())),
        # The same totals split by category: {"NP": {"monuments": 120, ...}}.
        "country_categories": {
            code: country_categories[code] for code in sorted(country_categories)
        },
        "total": total,
        "page": page,
        "page_size": size,
        "total_pages": max(1, -(-total // size)),
        "results": results,
    }
    if cursor is not None:
        payload["next_cursor"] = next_cursor
    if applied:
        payload["applied"] = applied
    # Everything that decides which records match, and nothing that only moves the map.
    filters = [category, q, has_image, place, type_, period, country, sorted(chosen.items())]
    filters.append(sorted(fields.items()))
    if want_facets:
        # Additive: only present when asked for, so existing clients see no change.
        def index_rows(without: str):
            """The index rows of the results with one filter left out."""
            narrow = {"place": place, "type_": type_, "period": period}
            if not (q or chosen or fields or has_image or country):
                narrow.pop("type_" if without == "type" else without, None)
                return search_services.index_rows(
                    tuple(k.key for k in kinds), **narrow
                )
            # The index knows none of these, so it is narrowed to the results.
            rows = Q(pk__in=[])
            for kind in kinds:
                found = by_country(kind, without)
                if not (found if without == "country" else count(kind, without)):
                    continue
                refs = queryset(
                    kind, with_country=without != "country", without=without
                ).annotate(_text=Cast("pk", CharField()))
                rows |= Q(kind=kind.key, object_id__in=refs.values("_text"))
            return search_services.index_rows(tuple(k.key for k in kinds)).filter(rows)

        def related():
            ids: dict[str, dict[str, set[int]]] = {}

            def of(without: str):
                if without not in ids:
                    ids[without] = {
                        kind.key: set(
                            queryset(kind, without=without).values_list("pk", flat=True)
                        )
                        if count(kind, without)
                        else set()
                        for kind in kinds
                    }
                return ids[without]

            return catalog_relations.facet_counts(
                {p: of(left_out(p)) for p in catalog_relations.PARAMS},
                chosen,
            )

        payload["facets"] = cached(
            "facets",
            filters,
            lambda: {
                **search_services.catalog_facets(index_rows),
                "related": related(),
                **catalog_collections.facets(category, kinds, queryset),
            },
        )
    if want_map:
        points, not_mapped = cached(
            "points",
            filters,
            lambda: catalog_map.points_for(
                [(k, queryset(k)) for k in kinds if count(k)]
            ),
        )
        payload["map"] = catalog_map.map_for(points, not_mapped, bbox)
    return Response(payload)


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
    place = (request.GET.get("place") or "").strip()
    type_ = (request.GET.get("type") or "").strip()
    period = (request.GET.get("period") or "").strip()
    want_facets = (request.GET.get("facets") or "").lower() in ("1", "true", "yes")
    if period and period not in PERIOD_BY_KEY:
        return Response({"error": f"Unknown period '{period}'."}, status=400)
    faceted = bool(place or type_ or period)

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


@extend_schema(
    operation_id="public_record_relations",
    summary="All of one record's relations, a page at a time",
    description=(
        "A record lists at most 60 relations; ``relation_groups`` says how many "
        "there are of each sort. This pages through all of them, or one group."
    ),
    parameters=[
        OpenApiParameter("predicate", str, description="Only this predicate code."),
        OpenApiParameter("direction", str, description="out or in; omit for both."),
        OpenApiParameter(
            "type", str, description="Records at a place only: this record type."
        ),
        OpenApiParameter(
            "syncretic_type", str, description="Only this kind of identification."
        ),
        OpenApiParameter("page", int),
        OpenApiParameter(
            "page_size",
            int,
            description=(
                f"Default {cat.RELATION_PAGE_SIZE}, "
                f"maximum {cat.MAX_RELATION_PAGE_SIZE}."
            ),
        ),
    ],
)
@api_view(["GET"])
@permission_classes([AllowAny])
@_cache
def public_record_relations(request, ref: str):
    direction = (request.GET.get("direction") or "").strip()
    if direction not in ("", "in", "out"):
        return Response({"error": "direction must be 'in' or 'out'."}, status=400)
    page = _int(request, "page", 1)
    size = _int(request, "page_size", cat.RELATION_PAGE_SIZE)
    if page is None or size is None:
        return Response({"error": "page and page_size must be integers."}, status=400)
    found = cat.resolve(ref)
    if found is None:
        return Response({"error": "Record not found."}, status=404)
    kind, obj = found
    qid = cat.qids_for(kind.model, [obj.pk]).get(str(obj.pk))
    payload = cat.relation_page(
        kind,
        obj,
        predicate=(request.GET.get("predicate") or "").strip(),
        direction=direction,
        type_=(request.GET.get("type") or "").strip(),
        syncretic_type=(request.GET.get("syncretic_type") or "").strip(),
        page=max(1, page),
        page_size=min(max(1, size), cat.MAX_RELATION_PAGE_SIZE),
    )
    return Response({"id": cat.public_id(kind, obj.pk, qid), **payload})


@extend_schema(
    operation_id="public_record_related",
    summary="Records sharing a deity, tradition, festival or place with this one",
    description=(
        "Each result is a card with ``because``: the shared records, each with "
        "its ``kind``, ``id`` and ``name``. Records directly related to this one "
        "are left out, and a shared country or province is not a reason."
    ),
)
@api_view(["GET"])
@permission_classes([AllowAny])
@_cache
def public_record_related(request, ref: str):
    found = cat.resolve(ref)
    if found is None:
        return Response({"error": "Record not found."}, status=404)
    kind, obj = found
    qid = cat.qids_for(kind.model, [obj.pk]).get(str(obj.pk))
    results = cached(
        "related",
        [kind.key, obj.pk],
        lambda: catalog_related.related_records(kind, obj),
    )
    return Response({"id": cat.public_id(kind, obj.pk, qid), "results": results})


@extend_schema(
    operation_id="public_record_versions",
    summary="Published versions of one record, newest first",
)
@api_view(["GET"])
@permission_classes([AllowAny])
@_cache
def public_record_versions(request, ref: str):
    found = cat.resolve(ref)
    if found is None:
        return Response({"error": "Record not found."}, status=404)
    kind, obj = found
    qid = cat.qids_for(kind.model, [obj.pk]).get(str(obj.pk))
    return Response({"id": cat.public_id(kind, obj.pk, qid), "versions": cat.versions(obj)})


@extend_schema(
    operation_id="public_record_version",
    summary="One record as it was published in a given version",
    description=(
        "The record's own fields and photographs as of that version, so a "
        "citation of the version keeps resolving to what was cited. Links to "
        "other records and assertions are read as they are now. Photographs "
        "withdrawn since are listed under withdrawn_media, never shown."
    ),
)
@api_view(["GET"])
@permission_classes([AllowAny])
@_cache
def public_record_version(request, ref: str, number: int):
    from apps.heritage_data.record_versions import instance_at_version, version_of

    found = cat.resolve(ref)
    if found is None:
        return Response({"error": "Record not found."}, status=404)
    kind, obj = found
    version = version_of(obj, number)
    if version is None:
        return Response({"error": f"Version {number} of this record does not exist."}, status=404)
    payload = cat.record(kind, instance_at_version(obj, version))
    payload["canonical"] = payload["id"] == ref
    return Response(payload)
