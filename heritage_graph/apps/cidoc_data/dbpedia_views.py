"""Curator-only endpoints to link one published record to DBpedia.

``GET  /api/v1/cidoc/dbpedia/candidates/?ref=hg-structure-761``  fuzzy candidates
``POST /api/v1/cidoc/dbpedia/link/``  ``{"ref": ..., "resource": ...}`` confirm one

The server never trusts what the client says DBpedia holds: ``link`` re-reads the
resource from DBpedia before writing. See ``dbpedia_enrichment`` for what a link adds.
"""

from __future__ import annotations

import logging

from apps.cidoc_data import dbpedia_enrichment as enrich
from apps.cidoc_data.permissions import IsPrivilegedCurator
from apps.cidoc_data.public_catalog import resolve
from apps.graph.reconciliation.dbpedia import (
    RESOURCE_RE,
    DbpediaClient,
    DbpediaUnavailable,
    wikipedia_url,
)
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

logger = logging.getLogger(__name__)

UNAVAILABLE = {"error": "DBpedia is unavailable right now. Try again later."}


def _record(ref: str):
    return resolve(ref) if ref else None


@extend_schema(
    operation_id="dbpedia_candidates",
    summary="DBpedia candidates for one published record (curators)",
    parameters=[
        OpenApiParameter(
            "ref", str, required=True, description="Record reference, hg-<kind>-<pk>."
        )
    ],
)
@api_view(["GET"])
@permission_classes([IsPrivilegedCurator])
def dbpedia_candidates(request):
    ref = (request.GET.get("ref") or "").strip()
    found = _record(ref)
    if found is None:
        return Response(
            {"error": "No published record with that reference."}, status=404
        )
    kind, obj = found
    link = enrich.dbpedia_link_of(obj)
    try:
        candidates = DbpediaClient(timeout=30).search(getattr(obj, "name", "") or "")
    except DbpediaUnavailable as exc:
        logger.warning("DBpedia candidates for %s failed: %s", ref, exc)
        return Response(UNAVAILABLE, status=503)
    return Response(
        {
            "ref": ref,
            "name": getattr(obj, "name", ""),
            "linked": {
                "resource": link.external_iri,
                "wikipedia": wikipedia_url(link.external_iri),
            }
            if link
            else None,
            "candidates": candidates,
        }
    )


@extend_schema(
    operation_id="dbpedia_link",
    summary="Link a published record to a DBpedia resource (curators)",
    request={
        "application/json": {
            "type": "object",
            "required": ["ref", "resource"],
            "properties": {"ref": {"type": "string"}, "resource": {"type": "string"}},
        }
    },
)
@api_view(["POST"])
@permission_classes([IsPrivilegedCurator])
def dbpedia_link(request):
    ref = str(request.data.get("ref") or "").strip()
    resource = str(request.data.get("resource") or "").strip()
    if not RESOURCE_RE.match(resource):
        return Response(
            {"error": "resource must be a http://dbpedia.org/resource/ IRI."},
            status=400,
        )
    found = _record(ref)
    if found is None:
        return Response(
            {"error": "No published record with that reference."}, status=404
        )
    kind, obj = found
    try:
        outcome = enrich.link_record(DbpediaClient(timeout=30), kind, obj, resource)
    except DbpediaUnavailable as exc:
        logger.warning("DBpedia link for %s failed: %s", ref, exc)
        return Response(UNAVAILABLE, status=503)
    if outcome.skipped:
        status = 404 if outcome.skipped == "not_a_dbpedia_article" else 409
        return Response(
            {"error": outcome.skipped, "ref": ref, "resource": resource}, status=status
        )
    logger.info(
        "DBpedia link %s -> %s by user %s (filled %s)",
        ref,
        resource,
        request.user.pk,
        outcome.filled,
    )
    return Response(
        {
            "ref": ref,
            "resource": resource,
            "wikipedia": wikipedia_url(resource),
            "linked": True,
            "filled": outcome.filled,
        }
    )
