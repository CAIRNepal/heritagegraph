"""A counter in the cache that namespaces cached search results.

Reindexing a record bumps it, so cached suggestions never outlive an edit.
"""

import time

from django.core.cache import cache

_KEY = "search:version"


def current() -> str:
    value = cache.get(_KEY)
    if value is None:
        value = str(time.time_ns())
        cache.set(_KEY, value, None)
    return str(value)


def bump() -> None:
    cache.set(_KEY, str(time.time_ns()), None)
