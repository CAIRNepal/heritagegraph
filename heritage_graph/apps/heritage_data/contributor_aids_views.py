"""HTTP for :mod:`apps.heritage_data.contributor_aids`. Signed-in, read only."""

from __future__ import annotations

import math

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import contributor_aids as aids


@extend_schema(
    operation_id="contributor_record_access",
    summary="What you can do with published records",
    parameters=[OpenApiParameter("refs", str, required=True)],
    responses=OpenApiTypes.OBJECT,
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def record_access(request):
    refs = [r.strip() for r in request.GET.get("refs", "").split(",") if r.strip()]
    if not refs or len(refs) > aids.MAX_REFS:
        return Response({"error": f"Give 1 to {aids.MAX_REFS} refs."}, status=400)
    return Response({"results": aids.record_access(request.user, refs)})


@extend_schema(
    operation_id="contributor_places_near",
    summary="Published records near a rounded position",
    parameters=[
        OpenApiParameter("lat", float, required=True),
        OpenApiParameter("lng", float, required=True),
    ],
    responses=OpenApiTypes.OBJECT,
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def places_near(request):
    try:
        lat, lng = float(request.GET["lat"]), float(request.GET["lng"])
    except (KeyError, ValueError):
        lat = lng = math.nan
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return Response({"error": "Give lat and lng as numbers."}, status=400)
    return Response({"results": aids.places_near(lat, lng)})


@extend_schema(
    operation_id="contributor_statement",
    summary="Your own published work",
    responses=OpenApiTypes.OBJECT,
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def statement(request):
    return Response(aids.statement(request.user))


@extend_schema(
    operation_id="contributor_where_used",
    summary="Published records and stories that rest on your contributions",
    responses=OpenApiTypes.OBJECT,
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def where_used(request):
    return Response(aids.where_used(request.user))
