"""Kill switch, shared-cache check and spend tracking for the assistant.

Every assistant call costs money, so unlike the SPARQL proxy this module fails
closed: without a shared cache in production, or with the switch off, no model
call is made.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

SWITCH_KEY = "assistant:switch"
SWITCH_TTL = 300  # DB is re-read at most this often if the cache entry is lost
HOURLY_TTL = 8 * 24 * 3600
DAILY_TTL = 3 * 24 * 3600
MICRO = 1_000_000  # spend is counted in millionths of a dollar (cache ints)


@dataclass(frozen=True, slots=True)
class SwitchState:
    enabled: bool = True
    anonymous_enabled: bool = True
    reason: str = ""


def _env_float(name: str, default: float) -> float:
    try:
        return float((os.environ.get(name) or "").strip() or default)
    except ValueError:
        return default


def shared_cache_ok() -> bool:
    """False when production counters would be per worker (not Redis)."""
    if not getattr(settings, "ASSISTANT_REQUIRE_SHARED_CACHE", False):
        return True
    backend = str(settings.CACHES.get("default", {}).get("BACKEND", "")).lower()
    return "redis" in backend


def _state_from_row(row) -> SwitchState:
    return SwitchState(row.enabled, row.anonymous_enabled, row.reason or "")


def refresh_cache(row) -> SwitchState:
    state = _state_from_row(row)
    cache.set(SWITCH_KEY, state, SWITCH_TTL)
    return state


def get_switch() -> SwitchState:
    """Current switch. ``ASSISTANT_ENABLED=false`` in the environment wins."""
    if (os.environ.get("ASSISTANT_ENABLED") or "").strip().lower() in {
        "0",
        "false",
        "no",
        "off",
    }:
        return SwitchState(False, False, "Disabled by configuration.")
    state = cache.get(SWITCH_KEY)
    if isinstance(state, SwitchState):
        return state
    from apps.assistant.models import AssistantSwitch

    row = AssistantSwitch.objects.first()
    return refresh_cache(row) if row else SwitchState()


def set_switch(
    *, enabled: bool, reason: str = "", anonymous_enabled: bool | None = None
) -> SwitchState:
    from apps.assistant.models import AssistantSwitch

    row = AssistantSwitch.objects.first() or AssistantSwitch()
    row.enabled = enabled
    if anonymous_enabled is not None:
        row.anonymous_enabled = anonymous_enabled
    row.reason = reason[:300]
    row.save()
    return refresh_cache(row)


def availability(*, authenticated: bool) -> tuple[bool, str]:
    """Whether this caller may use the assistant, and a message if not."""
    state = get_switch()
    if not state.enabled:
        return False, "The assistant is switched off for now."
    if not authenticated and not state.anonymous_enabled:
        return False, "The assistant is available to signed-in users only for now."
    return True, ""


# --- spend ---------------------------------------------------------------


def _hour_key(dt: datetime) -> str:
    return f"assistant:spend:h:{dt:%Y%m%d%H}"


def _day_key(dt: datetime) -> str:
    return f"assistant:spend:d:{dt:%Y%m%d}"


def _incr(key: str, amount: int, ttl: int) -> int:
    cache.add(key, 0, ttl)
    try:
        return cache.incr(key, amount)
    except ValueError:  # expired between add and incr
        cache.set(key, amount, ttl)
        return amount


def estimate_cost_usd(usage: dict) -> float:
    """Cost of one call: the provider's figure if given, else a token estimate."""
    cost = usage.get("cost")
    if isinstance(cost, int | float) and cost >= 0:
        return float(cost)
    tokens = int(usage.get("total_tokens") or 0)
    return tokens / 1000 * _env_float("ASSISTANT_COST_PER_1K_TOKENS_USD", 0.002)


def spend_today_usd(now: datetime | None = None) -> float:
    now = now or datetime.now(UTC)
    return int(cache.get(_day_key(now)) or 0) / MICRO


def _trailing_hourly_average(now: datetime) -> float:
    vals = [
        int(cache.get(_hour_key(now - timedelta(hours=h))) or 0) / MICRO
        for h in range(1, 169)
    ]
    return sum(vals) / len(vals)


def record_spend(usage: dict, now: datetime | None = None) -> None:
    """Add one call's cost to the counters and trip the switch on a spike."""
    now = now or datetime.now(UTC)
    micro = round(estimate_cost_usd(usage) * MICRO)
    hour = _incr(_hour_key(now), micro, HOURLY_TTL) / MICRO
    day = _incr(_day_key(now), micro, DAILY_TTL) / MICRO

    budget = _env_float("ASSISTANT_DAILY_BUDGET_USD", 5.0)
    if budget > 0 and day >= budget:
        _trip(f"daily spend {day:.2f} USD reached the {budget:.2f} USD budget")
        return
    factor = _env_float("ASSISTANT_SPIKE_FACTOR", 5.0)
    floor = _env_float("ASSISTANT_SPIKE_MIN_USD", 0.5)
    if factor > 0 and hour >= floor:
        avg = _trailing_hourly_average(now)
        if avg > 0 and hour >= factor * avg:
            _trip(
                f"hourly spend {hour:.2f} USD is {hour / avg:.1f}x "
                f"the 7-day hourly average ({avg:.2f} USD)"
            )


def _trip(reason: str) -> None:
    """Turn the assistant off. Only a person turns it back on."""
    if not get_switch().enabled:
        return
    set_switch(enabled=False, reason=f"auto: {reason}")
    logger.critical("Assistant switched off automatically: %s", reason)
