"""What the HeritageGraph platform knows about a record beyond its RDF.

The public graph says what a record *is*; it does not say where its content
came from or whether a person reviewed it. The platform keeps that in its
database and serves it with its graph API (``recordSource`` on each node of
``/api/v1/cidoc/kg/graph/``). This module reads it, so answers can say, as the
site does, that a record was imported from Wikidata and not yet reviewed, and
link to the record's own page.
"""

from __future__ import annotations

import logging
import re
from typing import Any, Dict, Optional

log = logging.getLogger("heritagegraph_mcp")

_RESOURCE = re.compile(r"^https://cair-nepal\.org/heritagegraph/resource/([^/]+)/([^/?#]+)$")

# Contributors that are import pipelines, not people. Same list as the site's
# provenance-tier.ts, so the two never disagree about a record.
IMPORTERS = {"wikidata_import", "danam_import"}

TIER_LABELS = {
    "imported": "Imported from Wikidata, not yet reviewed",
    "reviewed": "Reviewed",
    "curated": "Curated sample",
    "inReview": "In review",
}


def record_page_url(iri: str, site_url: str) -> Optional[str]:
    """The record's page on the site, or None if the IRI is not a platform record."""
    m = _RESOURCE.match(iri or "")
    if not m or not site_url:
        return None
    return f"{site_url.rstrip('/')}/records/{m.group(1)}/{m.group(2)}"


def provenance_tier(source: Optional[Dict[str, Any]]) -> Optional[str]:
    """What a reader may rely on a record for (mirrors the site's provenanceTier)."""
    if not source:
        return None
    contributor = source.get("contributor")
    status = source.get("status")
    if contributor and contributor in IMPORTERS:
        return "imported"
    if status in ("pending_review", "pending_revision"):
        return "inReview"
    if contributor and status in ("accepted", "merged"):
        return "reviewed"
    return "curated"
