"""Cloudflare Turnstile verification, used only when a session looks suspicious."""

from __future__ import annotations

import logging
import os

import requests

logger = logging.getLogger(__name__)

VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


def _secret() -> str:
    return (os.environ.get("TURNSTILE_SECRET_KEY") or "").strip()


def is_configured() -> bool:
    return bool(_secret())


def verify_token(token: str, ip: str) -> bool:
    """True when Turnstile accepts *token*. Any provider failure is a refusal."""
    if not is_configured() or not token:
        return False
    try:
        r = requests.post(
            VERIFY_URL,
            data={"secret": _secret(), "response": token, "remoteip": ip},
            timeout=5,
        )
        r.raise_for_status()
        return bool(r.json().get("success"))
    except (requests.RequestException, ValueError):
        logger.warning("Turnstile verification failed to complete")
        return False
