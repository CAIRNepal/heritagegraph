"""HTTP for :mod:`apps.graph.open_data`."""

from __future__ import annotations

from datetime import datetime, time

from django.http import FileResponse
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

from . import open_data


class _AnonFeed(AnonRateThrottle):
    scope = "open_data"


class _UserFeed(UserRateThrottle):
    scope = "open_data"


def _limit(request, default: int) -> int:
    try:
        value = int(request.GET.get("limit", default))
    except ValueError:
        value = default
    return min(max(1, value), open_data.MAX_ROWS)


def _since(text: str):
    value = parse_datetime(text)
    if value is None:
        day = parse_date(text)
        value = datetime.combine(day, time.min) if day else None
    if value is not None and timezone.is_naive(value):
        value = timezone.make_aware(value)
    return value


def _feed(view):
    view = permission_classes([AllowAny])(view)
    return throttle_classes([_AnonFeed, _UserFeed])(view)


@extend_schema(
    operation_id="graph_snapshot", summary="Link, checksum and date of the public graph dump",
    responses=OpenApiTypes.OBJECT,
)  # fmt: skip
@api_view(["GET"])
@_feed
def snapshot(request):
    try:
        info, _ = open_data.snapshot()
    except open_data.SnapshotUnavailable as exc:
        return Response({"error": "snapshot_unavailable", "detail": str(exc)}, status=503)
    return Response({**info, "url": request.build_absolute_uri("download/")})


@extend_schema(
    operation_id="graph_snapshot_download", summary="The public graph as N-Triples",
    responses={(200, "application/n-triples"): OpenApiTypes.BINARY},
)  # fmt: skip
@api_view(["GET"])
@_feed
def snapshot_download(request):
    try:
        info, path = open_data.snapshot()
    except open_data.SnapshotUnavailable as exc:
        return Response({"error": "snapshot_unavailable", "detail": str(exc)}, status=503)
    response = FileResponse(
        path.open("rb"), content_type="application/n-triples",
        as_attachment=True, filename="heritagegraph-public.nt",
    )  # fmt: skip
    response["ETag"] = f'"{info["sha256"]}"'
    return response


@extend_schema(
    operation_id="graph_changes", summary="Published records created or updated since a date",
    parameters=[
        OpenApiParameter("since", str, required=True), OpenApiParameter("kind", str),
        OpenApiParameter("limit", int),
    ],
    responses=OpenApiTypes.OBJECT,
)  # fmt: skip
@api_view(["GET"])
@_feed
def changes(request):
    since = _since(request.GET.get("since", ""))
    if since is None:
        return Response({"error": "since must be a date or a timestamp."}, status=400)
    try:
        rows = open_data.changes(since, kind=request.GET.get("kind", ""), limit=_limit(request, 100))
    except ValueError as exc:
        return Response({"error": str(exc)}, status=400)
    return Response({"since": since.isoformat(), "results": rows})


@extend_schema(
    operation_id="graph_gaps", summary="Published records that lack a fact",
    parameters=[
        OpenApiParameter("kind", str, required=True), OpenApiParameter("field", str),
        OpenApiParameter("limit", int),
    ],
    responses=OpenApiTypes.OBJECT,
)  # fmt: skip
@api_view(["GET"])
@_feed
def gaps(request):
    try:
        found = open_data.gaps(
            kind=request.GET.get("kind", ""), field=request.GET.get("field", ""), limit=_limit(request, 50)
        )
    except ValueError as exc:
        return Response({"error": str(exc)}, status=400)
    return Response(found)
