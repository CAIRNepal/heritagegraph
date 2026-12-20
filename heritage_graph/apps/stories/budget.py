"""Story spend (spec 010 D8): the house narrator's daily and pre-telling caps.

Counters sit in the shared cache like the assistant's (``apps.assistant.guard``)
and are counted in millionths of a dollar. The assistant's kill switch applies
too: switched off means no house narration.
"""

from __future__ import annotations

import os
from datetime import UTC, datetime

from apps.assistant import guard
from django.core.cache import cache

MICRO = guard.MICRO
DAY_TTL = 3 * 24 * 3600
MONTH_TTL = 40 * 24 * 3600


def _float_env(name: str, default: float) -> float:
    try:
        return float((os.environ.get(name) or "").strip() or default)
    except ValueError:
        return default


def house_daily_cap() -> float:
    return _float_env("STORY_HOUSE_DAILY_USD", 0.50)


def pretell_monthly_cap() -> float:
    return _float_env("STORY_PRETELL_MONTHLY_USD", 5.0)


def _day(now: datetime) -> str:
    return f"story:spend:d:{now:%Y%m%d}"


def _month(now: datetime) -> str:
    return f"story:pretell:m:{now:%Y%m}"


def _read(key: str) -> float:
    return int(cache.get(key) or 0) / MICRO


def spent_today(now: datetime | None = None) -> float:
    return _read(_day(now or datetime.now(UTC)))


def spent_pretelling(now: datetime | None = None) -> float:
    return _read(_month(now or datetime.now(UTC)))


def house_state(*, pretelling: bool = False) -> tuple[bool, str]:
    """Whether the house narrator may make a call now, and why not."""
    if not guard.shared_cache_ok():
        return False, "The narrator is resting."
    if not guard.get_switch().enabled:
        return False, "The narrator is switched off for now."
    cap = house_daily_cap()
    if cap <= 0 or spent_today() >= cap:
        return False, "The house narrator is resting until tomorrow."
    if pretelling and spent_pretelling() >= pretell_monthly_cap():
        return False, "The pre-telling budget for this month is spent."
    return True, ""


def record(
    cost: float, *, pretelling: bool = False, now: datetime | None = None
) -> None:
    now = now or datetime.now(UTC)
    micro = round(max(cost, 0) * MICRO)
    guard._incr(_day(now), micro, DAY_TTL)  # noqa: SLF001
    if pretelling:
        guard._incr(_month(now), micro, MONTH_TTL)  # noqa: SLF001
    # The assistant's own daily total counts it too, so one switch covers both.
    guard.record_spend({"cost": cost}, now)
