"""Anonymous search endpoints over the published catalog."""

from __future__ import annotations

from django.views.decorators.cache import cache_control
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

from . import match, services
from .normalize import clean_query

_cache = cache_control(public=True, max_age=60, stale_while_revalidate=300)


def _int(request, name: str) -> int | None:
    raw = request.GET.get(name)
    if raw in (None, ""):
        return None
    try:
        return int(raw)
    except ValueError:
        raise services.SearchInputError(f"{name} must be an integer.") from None


@extend_schema(
    operation_id="search_records",
    summary="Ranked search with facets over published records",
    parameters=[
        OpenApiParameter(
            "q", str, description="Names, aliases and text. Quotes and -exclude work."
        ),
        OpenApiParameter("category", str),
        OpenApiParameter("kind", str),
        OpenApiParameter("place", str),
        OpenApiParameter("type", str),
        OpenApiParameter(
            "period",
            str,
            description="before-1000, 1000-1500, 1500-1768, 1768-1950, after-1950.",
        ),
        OpenApiParameter("from", int, description="Earliest year (BCE negative)."),
        OpenApiParameter("to", int, description="Latest year."),
        OpenApiParameter("page", int),
        OpenApiParameter("page_size", int),
    ],
)
@api_view(["GET"])
@permission_classes([AllowAny])
@_cache
def search_records(request):
    g = request.GET
    try:
        result = services.search(
            g.get("q", ""),
            category=(g.get("category") or "").strip(),
            kind=(g.get("kind") or "").strip(),
            place=g.get("place", ""),
            type_=g.get("type", ""),
            period=(g.get("period") or "").strip(),
            year_from=_int(request, "from"),
            year_to=_int(request, "to"),
            page=_int(request, "page") or 1,
            page_size=_int(request, "page_size") or 24,
        )
    except services.SearchInputError as exc:
        return Response({"error": str(exc)}, status=400)
    return Response(
        {
            "q": result.query,
            "total": result.total,
            "page": result.page,
            "page_size": result.page_size,
            "total_pages": max(1, -(-result.total // result.page_size)),
            "results": [h.as_dict() for h in result.hits],
            "facets": result.facets,
            "did_you_mean": result.did_you_mean,
        }
    )


@extend_schema(
    operation_id="search_vocabulary",
    summary="Values a search filter accepts",
    parameters=[
        OpenApiParameter("facet", str, description="place, type, kind or period."),
        OpenApiParameter("prefix", str),
        OpenApiParameter("limit", int),
    ],
)
@api_view(["GET"])
@permission_classes([AllowAny])
@_cache
def search_vocabulary(request):
    try:
        rows = services.vocabulary(
            (request.GET.get("facet") or "").strip(),
            request.GET.get("prefix", ""),
            _int(request, "limit") or 20,
        )
    except services.SearchInputError as exc:
        return Response({"error": str(exc)}, status=400)
    return Response({"results": rows})


@api_view(["POST"])
@permission_classes([AllowAny])
def search_click(request):
    """Record that a visitor opened a result. Always 204; stores no identity."""
    q = clean_query(request.data.get("q", "") if hasattr(request.data, "get") else "")
    ref = clean_query(
        request.data.get("ref", "") if hasattr(request.data, "get") else "", 80
    )
    if q and ref:
        services.log_click(q, ref)
    return Response(status=204)


class MatchNameSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=300)
    kind = serializers.CharField(max_length=32, required=False, allow_blank=True)
    place = serializers.CharField(max_length=200, required=False, allow_blank=True)
    lat = serializers.FloatField(required=False, min_value=-90, max_value=90)
    lon = serializers.FloatField(required=False, min_value=-180, max_value=180)


class MatchRequestSerializer(serializers.Serializer):
    names = MatchNameSerializer(many=True, max_length=match.MAX_NAMES, allow_empty=False)
    limit = serializers.IntegerField(required=False, min_value=1, max_value=10)


class _MatchAnonThrottle(AnonRateThrottle):
    scope = "search_match"


class _MatchUserThrottle(UserRateThrottle):
    scope = "search_match"


@extend_schema(
    operation_id="search_match",
    summary="Rank published records against many names",
    request=MatchRequestSerializer,
    responses=OpenApiTypes.OBJECT,
)
@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([_MatchAnonThrottle, _MatchUserThrottle])
def search_match(request):
    """Nothing sent here is stored or logged."""
    body = MatchRequestSerializer(data=request.data)
    body.is_valid(raise_exception=True)
    data = body.validated_data
    try:
        results = match.match([dict(n) for n in data["names"]], limit=data.get("limit", match.MAX_CANDIDATES))
    except services.SearchInputError as exc:
        return Response({"error": str(exc)}, status=400)
    return Response({"results": results})
