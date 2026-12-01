"""Shared dev-auth gate (no DRF imports — safe for authentication.py)."""

from __future__ import annotations

import os

from django.conf import settings


def dev_auth_enabled() -> bool:
    # Hard guard: never on in a production deployment, even if DEBUG and the
    # env flag are mis-set.
    if os.environ.get("DJANGO_ENV", "development").strip().lower() == "production":
        return False
    return settings.DEBUG and os.environ.get("HERITAGEGRAPH_DEV_AUTH", "").strip().lower() in (
        "1",
        "true",
        "yes",
    )
