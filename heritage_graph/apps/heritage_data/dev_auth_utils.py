"""Shared dev-auth gate (no DRF imports — safe for authentication.py).

One rule per deployment mode (``APP_ENV``), so dev login is effortless locally,
usable on a shared staging host, and impossible in production:

* ``development`` — ``DEBUG`` and ``HERITAGEGRAPH_DEV_AUTH`` truthy. Any email.
* ``staging``     — ``HERITAGEGRAPH_DEV_AUTH`` truthy AND ``DEV_AUTH_ALLOWED_EMAILS``
                    non-empty. Only listed emails (or ``@domain`` suffixes) may sign
                    in, so a public staging host cannot be used to impersonate real
                    users or admins.
* ``production``  — always off, whatever the flags say.

``APP_ENV`` defaults to ``production`` when ``DJANGO_ENV=production`` (the safe
default for any deploy) and to ``development`` otherwise.
"""

from __future__ import annotations

import os

from django.conf import settings

_TRUTHY = ("1", "true", "yes")
_VALID_ENVS = ("development", "staging", "production")


def app_env() -> str:
    explicit = os.environ.get("APP_ENV", "").strip().lower()
    if explicit in _VALID_ENVS:
        return explicit
    if os.environ.get("DJANGO_ENV", "development").strip().lower() == "production":
        return "production"
    return "development"


def _flag_on() -> bool:
    return os.environ.get("HERITAGEGRAPH_DEV_AUTH", "").strip().lower() in _TRUTHY


def dev_auth_allowed_emails() -> list[str]:
    raw = os.environ.get("DEV_AUTH_ALLOWED_EMAILS", "")
    return [e.strip().lower() for e in raw.split(",") if e.strip()]


def dev_auth_enabled() -> bool:
    if not _flag_on():
        return False
    env = app_env()
    if env == "development":
        return bool(settings.DEBUG)
    if env == "staging":
        return bool(dev_auth_allowed_emails())
    return False


def dev_auth_email_permitted(email: str) -> bool:
    """Development accepts any email; staging only allowlisted ones."""
    if app_env() == "development":
        return True
    email = (email or "").strip().lower()
    for entry in dev_auth_allowed_emails():
        if entry.startswith("@"):
            if email.endswith(entry):
                return True
        elif email == entry:
            return True
    return False
