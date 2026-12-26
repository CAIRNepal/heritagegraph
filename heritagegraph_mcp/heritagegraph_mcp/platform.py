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
import threading
import time
from typing import Any, Dict, Optional

import httpx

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


class RecordSources:
    """Each record's source and review status, read from the platform's graph API.

    The API's reviewed scope is the same for every visitor and cached by the
    platform; this keeps its own copy for ``ttl_s`` seconds. If the platform
    cannot be reached, the last good copy is kept (or nothing, at first), so
    answers lose their provenance line rather than failing.
    """

    def __init__(self, api_url: str, ttl_s: float = 600.0, timeout_s: float = 30.0, transport: Any = None):
        self.api_url = (api_url or "").rstrip("/")
        self.ttl_s = ttl_s
        self._client = httpx.Client(timeout=timeout_s, transport=transport)
        self._lock = threading.Lock()
        self._sources: Dict[str, Optional[Dict[str, Any]]] = {}
        self._fetched_at = 0.0
        self.error: Optional[str] = None

    @property
    def enabled(self) -> bool:
        return bool(self.api_url)

    def _refresh(self) -> None:
        url = f"{self.api_url}/api/v1/cidoc/kg/graph/"
        try:
            r = self._client.get(url, params={"scope": "reviewed", "include_lux": "none"})
            r.raise_for_status()
            nodes = r.json().get("nodes", [])
        except (httpx.HTTPError, ValueError) as e:
            self.error = f"{e.__class__.__name__}: {e}"[:200]
            log.warning("record sources not refreshed from %s: %s", url, self.error)
            self._fetched_at = time.monotonic()  # do not hammer a failing platform
            return
        self._sources = {n["id"]: n.get("recordSource") for n in nodes if n.get("id")}
        self._fetched_at = time.monotonic()
        self.error = None

    def _fresh(self) -> None:
        # caller holds the lock
        if not self._fetched_at or time.monotonic() - self._fetched_at > self.ttl_s:
            self._refresh()

    def source(self, iri: str) -> Optional[Dict[str, Any]]:
        """The record's source, or None when unknown (or the platform is not configured)."""
        if not self.enabled:
            return None
        with self._lock:
            self._fresh()
            return self._sources.get(iri)

    def count(self) -> int:
        """How many records have a known source, loading them first if stale."""
        if not self.enabled:
            return 0
        with self._lock:
            self._fresh()
            return len(self._sources)

    def __len__(self) -> int:
        return len(self._sources)


_HIT_REF = re.compile(r"^hg-([a-z_]+)-([A-Za-z0-9._]+)$")


def record_iri(ref: str) -> Optional[str]:
    """The graph IRI for a platform reference such as ``hg-monument-12``."""
    m = _HIT_REF.match(ref or "")
    return f"https://cair-nepal.org/heritagegraph/resource/{m.group(1)}/{m.group(2)}" if m else None


class PlatformError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


class PlatformAPI:
    """The platform's public, anonymous endpoints (search, matching, changes, gaps)."""

    def __init__(self, api_url: str, timeout_s: float = 30.0, transport: Any = None):
        self.api_url = (api_url or "").rstrip("/")
        self._client = httpx.Client(timeout=timeout_s, transport=transport)

    @property
    def enabled(self) -> bool:
        return bool(self.api_url)

    def request(self, method: str, path: str, **kwargs: Any) -> Any:
        if not self.enabled:
            raise PlatformError(503, "No platform is configured (set HG_PLATFORM_API_URL).")
        try:
            r = self._client.request(method, f"{self.api_url}/api/v1/{path}", **kwargs)
            body = r.json()
        except (httpx.HTTPError, ValueError) as e:
            raise PlatformError(502, f"The platform could not be reached: {e.__class__.__name__}") from e
        if r.status_code >= 400:
            detail = body.get("detail") or body.get("error") if isinstance(body, dict) else None
            raise PlatformError(r.status_code, str(detail or f"HTTP {r.status_code}"))
        return body

