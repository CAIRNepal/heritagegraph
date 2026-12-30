"""Sharing and limiting the public catalog's expensive work.

Counts, facets and map points are the same for every anonymous caller with the
same filters, so they are kept for a short while. The key carries the search
version, which moves whenever a record is indexed, removed or a claim changes,
so a withdrawn record does not stay in them.

Facet and map requests are also limited per worker process, so a burst of them
cannot take every thread from ``/health/`` and the record pages.
"""

from __future__ import annotations

import hashlib
import json
import threading
from contextlib import contextmanager
from functools import wraps

from apps.search import versioning
from django.conf import settings
from django.core.cache import cache
from rest_framework.response import Response

#: The longest a result outlives a change that did not move the version (a bulk
#: ``update()``). Below the landing site's own cache (documentation/deployment/
#: DOKPLOY.md, "Urgent takedown").
CACHE_SECONDS = 60

#: Facet and map requests one worker process serves at once. Production runs
#: four threads a worker, so two stay free.
DEFAULT_SLOTS = 2
RETRY_AFTER_SECONDS = 5

_guard = threading.Lock()
#: key -> [lock, number of threads holding or waiting for it]
_flights: dict[str, list] = {}
_busy = 0


@contextmanager
def _flight(key: str):
    with _guard:
        entry = _flights.setdefault(key, [threading.Lock(), 0])
        entry[1] += 1
    try:
        with entry[0]:
            yield
    finally:
        with _guard:
            entry[1] -= 1
            if not entry[1]:
                del _flights[key]


def cached(name: str, parts: list, compute):
    """``compute()``, kept for ``CACHE_SECONDS``. Threads of this process that
    ask for the same thing at once wait for one of them to work it out.

    ``compute`` may call ``cached`` for something it is built from, never for
    itself.
    """
    digest = hashlib.md5(json.dumps(parts).encode()).hexdigest()
    key = f"catalog:{name}:{versioning.current()}:{digest}"
    found = cache.get(key)
    if found is None:
        with _flight(key):
            found = cache.get(key)
            if found is None:
                found = compute()
                cache.set(key, found, CACHE_SECONDS)
    return found


def _asks_for(request, name: str) -> bool:
    return (request.GET.get(name) or "").lower() in ("1", "true", "yes")


def limit_explore(view):
    """Answer 503 when this process is already serving as many facet or map
    requests as it may. Goes outside any ``cache_control``, so a refusal is
    never cached.
    """

    @wraps(view)
    def wrapper(request, *args, **kwargs):
        global _busy
        if not (_asks_for(request, "facets") or _asks_for(request, "map")):
            return view(request, *args, **kwargs)
        limit = getattr(settings, "CATALOG_EXPLORE_SLOTS", DEFAULT_SLOTS)
        with _guard:
            free = _busy < limit
            if free:
                _busy += 1
        if not free:
            return Response(
                {"error": "The catalog is busy. Try again shortly."},
                status=503,
                headers={
                    "Retry-After": str(RETRY_AFTER_SECONDS),
                    "Cache-Control": "no-store",
                },
            )
        try:
            return view(request, *args, **kwargs)
        finally:
            with _guard:
                _busy -= 1

    return wrapper
