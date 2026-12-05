"""Shared cache for the public ``kg/graph`` payload.

The museum and the graph view both render the reviewed public graph. Building
it is a full SPARQL projection plus ORM enrichment (and a LUX pass when asked
for), far too heavy to repeat per page view, and the answer is identical for
every anonymous visitor. So it is built once and kept in the Django cache
(Redis in production, so every gunicorn worker shares one copy).

Freshness is a version token, not a TTL guess:

* every successful write to the triple store calls :func:`mark_graph_changed`
  (see ``store.py``), which covers save-time projection, outbox drains,
  ``rdf_rebuild`` and ``kg_purge_orphans``; image uploads do too
  (``apps.graph.apps``);
* an entry built for an older version is *stale*: it is still served, at once,
  while one request (guarded by a lock) rebuilds it, or a Celery worker does
  when async tasks are on. A visitor never waits on a rebuild that someone
  else's write caused, except the very first build after a cold start;
* ``KG_GRAPH_CACHE_TTL`` (default 15 min) bounds how long a stale entry may
  live if a write path ever forgets to mark a change.
"""

from __future__ import annotations

import logging
import time
import uuid
from collections.abc import Callable
from typing import Any

from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

VERSION_KEY = "kg:graph:version"
_ENTRY_PREFIX = "kg:graph:entry:"
_LOCK_PREFIX = "kg:graph:lock:"
#: Long enough for a cold LUX build; the lock is released as soon as it ends.
_LOCK_SECONDS = 180


def _ttl() -> int:
    return int(getattr(settings, "KG_GRAPH_CACHE_TTL", 15 * 60))


def current_version() -> str:
    version = cache.get(VERSION_KEY)
    if version is None:
        version = uuid.uuid4().hex
        # add(): two cold workers must not keep overwriting each other's token.
        if not cache.add(VERSION_KEY, version, timeout=None):
            version = cache.get(VERSION_KEY) or version
    return version


def mark_graph_changed(*_args: Any, **_kwargs: Any) -> None:
    """The store (or something the payload reads) changed: entries are stale.

    Cheap (one cache write) and never raises, so it is safe on every store
    write and as a signal receiver.
    """
    try:
        cache.set(VERSION_KEY, uuid.uuid4().hex, timeout=None)
    except Exception:  # noqa: BLE001 — a cache outage must not fail a write
        logger.warning("kg graph cache: could not mark change", exc_info=True)


def params_key(**params: Any) -> str:
    return ":".join(f"{k}={params[k]}" for k in sorted(params))


def get_or_build(
    key: str,
    build: Callable[[], dict],
    *,
    schedule_rebuild: Callable[[], bool] | None = None,
) -> tuple[dict, str]:
    """Return ``(payload, state)``; state is ``hit``, ``stale`` or ``built``.

    ``schedule_rebuild`` queues a background rebuild and returns True when it
    did; otherwise the request holding the lock rebuilds inline.
    """
    version = current_version()
    entry_key = _ENTRY_PREFIX + key
    entry = cache.get(entry_key)
    if entry and entry.get("version") == version:
        return entry["payload"], "hit"

    if entry:
        lock_key = f"{_LOCK_PREFIX}{key}:{version}"
        if cache.add(lock_key, 1, timeout=_LOCK_SECONDS):
            if schedule_rebuild is not None and schedule_rebuild():
                return entry["payload"], "stale"
            try:
                return _build_and_store(entry_key, version, build), "built"
            finally:
                cache.delete(lock_key)
        # Someone else is already rebuilding this version.
        return entry["payload"], "stale"

    return _build_and_store(entry_key, version, build), "built"


def rebuild(key: str, build: Callable[[], dict]) -> dict:
    """Build for the current version and store it (background task entry)."""
    version = current_version()
    try:
        return _build_and_store(_ENTRY_PREFIX + key, version, build)
    finally:
        cache.delete(f"{_LOCK_PREFIX}{key}:{version}")


def _build_and_store(entry_key: str, version: str, build: Callable[[], dict]) -> dict:
    started = time.monotonic()
    payload = build()
    elapsed = time.monotonic() - started
    try:
        cache.set(
            entry_key,
            {"version": version, "payload": payload, "built_at": time.time()},
            timeout=_ttl(),
        )
    except Exception:  # noqa: BLE001 — serve the fresh payload even uncached
        logger.warning("kg graph cache: store failed for %s", entry_key, exc_info=True)
    logger.info("kg graph cache: built %s in %.2fs", entry_key, elapsed)
    return payload
