"""Guards for features that need the optional RDF graph store.

The core (contribute, review, publish, public read, projects) never needs the
graph store. Endpoints that do must answer a clear 503 when it is not
configured, instead of a 500 or a silent connection attempt.
"""

from __future__ import annotations

from django.conf import settings
from django.http import JsonResponse

NOT_CONFIGURED_MESSAGE = (
    "Optional service not configured: the RDF graph store is disabled. "
    "Set RDF_ENDPOINT_URL (or RDF_SYNC_ENABLED=true) to enable it."
)


def rdf_store_configured() -> bool:
    return bool(
        getattr(settings, "RDF_SYNC_ENABLED", False)
        or str(getattr(settings, "RDF_ENDPOINT_URL", "") or "").strip()
        or str(getattr(settings, "RDF_QUERY_URL", "") or "").strip()
    )


def rdf_not_configured_response() -> JsonResponse | None:
    """A 503 response when the graph store is off, else None."""
    if rdf_store_configured():
        return None
    return JsonResponse({"error": NOT_CONFIGURED_MESSAGE}, status=503)
