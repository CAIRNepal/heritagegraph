"""Single source of truth for "who is calling", used by every rate limiter.

``X-Forwarded-For`` is a list the *client* can pre-fill: each proxy appends the
address it saw, so only the right-hand entries (added by our own proxies) can be
trusted. Taking the first entry lets a caller send a fresh fake value on every
request and never hit a limit. This mirrors DRF's ``get_ident`` so the DRF
throttles, the SPARQL proxy and the audit log all agree on the caller.

``REST_FRAMEWORK["NUM_PROXIES"]`` is how many proxies sit in front of Django:
    0  -> trust no header, use REMOTE_ADDR (local dev, no proxy)
    1  -> Traefik only (production default)
    2  -> e.g. Cloudflare in front of Traefik
"""

from __future__ import annotations

from django.conf import settings


def get_client_ip(request) -> str:
    meta = request.META
    remote = (meta.get("REMOTE_ADDR") or "").strip()
    num_proxies = getattr(settings, "REST_FRAMEWORK", {}).get("NUM_PROXIES")
    forwarded = meta.get("HTTP_X_FORWARDED_FOR", "")

    if not num_proxies or not forwarded:
        return remote or "unknown"

    addrs = [a.strip() for a in forwarded.split(",") if a.strip()]
    if not addrs:
        return remote or "unknown"
    # Count back from the right; never reach past what the header contains.
    return addrs[-min(int(num_proxies), len(addrs))]
