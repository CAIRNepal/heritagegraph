"""Provider registry and the two narrator adapters (spec 010 D12).

A visitor's key is used for one provider call and then dropped. It is never
written to the database, the cache or a log, and an exception raised by an SDK
is reduced to a status code before it is logged, because an SDK message can
echo part of a key.
"""

from __future__ import annotations

import json
import logging
import os
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

logger = logging.getLogger(__name__)
HERE = Path(__file__).resolve().parent
MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}\Z")
TIMEOUT = 25.0

CHAPTER_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "sentences": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "text": {"type": "string"},
                    "facts": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["text", "facts"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["title", "sentences"],
    "additionalProperties": False,
}


class NarratorError(Exception):
    """A provider failure, reduced to a code and copy that is safe to show."""

    COPY = {
        "bad_key": "That key was not accepted.",
        "no_credit": "The provider says this key has no credit.",
        "busy": "The provider is busy; try again in a few seconds.",
        "bad_model": "The provider does not know that model.",
        "unavailable": "The narrator could not be reached.",
        "bad_output": "The narrator returned something that could not be used.",
        "ceiling": "The next part would take you past your spending ceiling.",
    }

    def __init__(self, code: str, **extra: float):
        super().__init__(code)
        self.code = code
        self.message = self.COPY.get(code, self.COPY["unavailable"])
        # Safe numbers to show (never a key or a prompt).
        self.extra = extra


@lru_cache(maxsize=1)
def registry() -> dict[str, dict[str, Any]]:
    data = yaml.safe_load((HERE / "providers.yaml").read_text(encoding="utf-8"))
    return data["providers"]


@lru_cache(maxsize=1)
def _pricing() -> dict[str, Any]:
    return yaml.safe_load((HERE / "pricing.yaml").read_text(encoding="utf-8"))


_UNPRICED_LOGGED: set[str] = set()


def price_for(model: str) -> dict[str, float]:
    table = _pricing()
    bare = model.rsplit("/", 1)[-1]
    found = table["models"].get(model) or table["models"].get(bare)
    if found:
        return found
    if model not in _UNPRICED_LOGGED:
        _UNPRICED_LOGGED.add(model)
        logger.info("no price listed for model %r; using the ceiling estimate", model)
    return table["default"]


def estimate_chapter_usd(
    model: str, system_chars: int, user_chars: int, max_tokens: int
) -> float:
    """A ceiling-safe cost of one chapter call, before it is made.

    Input is estimated at one token per three characters (high for English),
    with no cache discount; output is the server's ``max_tokens`` in full.
    """
    tokens_in = (system_chars + user_chars) // 3 + 1
    return cost_usd(model, tokens_in, max_tokens)


def cost_usd(model: str, tokens_in: int, tokens_out: int, cached: int = 0) -> float:
    p = price_for(model)
    fresh = max(tokens_in - cached, 0)
    return (
        fresh * p["input"]
        + cached * p.get("cached_input", p["input"])
        + tokens_out * p["output"]
    ) / 1_000_000


def validate_choice(provider: str, model: str) -> tuple[str, str]:
    prov = registry().get(provider)
    if prov is None:
        raise NarratorError("bad_model")
    model = (model or prov["default_model"]).strip()
    if not MODEL_RE.match(model):
        raise NarratorError("bad_model")
    return provider, model


@dataclass
class Completion:
    text: str
    tokens_in: int
    tokens_out: int
    cost: float
    cached: int = 0


def _code_for(exc: Exception) -> str:
    status = getattr(exc, "status_code", None)
    logger.warning("narrator call failed: %s status=%s", type(exc).__name__, status)
    text = str(getattr(exc, "body", "") or "").lower()
    if status in (401, 403):
        return "bad_key"
    if status == 402 or "quota" in text or "insufficient" in text or "credit" in text:
        return "no_credit"
    if status == 429:
        return "busy"
    if status in (400, 404):
        return "bad_model"
    return "unavailable"


def _openai_client(prov: dict, key: str, *, base_url: str | None = None):
    from openai import OpenAI

    return OpenAI(
        base_url=base_url or prov["base_url"],
        api_key=key,
        timeout=TIMEOUT,
        max_retries=0,
    )


def complete(
    provider: str,
    model: str,
    key: str,
    system: str,
    user: str,
    max_tokens: int,
    *,
    base_url: str | None = None,
    lens_note: str = "",
) -> Completion:
    """One chapter call. Raises ``NarratorError``; never leaks the key.

    ``system`` and ``lens_note`` are the fixed prefix, sent first and unchanged
    between calls; the packet follows in ``user``.
    """
    prov = registry()[provider]
    try:
        if prov["adapter"] == "anthropic":
            return _anthropic(prov, model, key, system, lens_note, user, max_tokens)
        return _openai(prov, model, key, system, lens_note, user, max_tokens, base_url)
    except NarratorError:
        raise
    except Exception as exc:  # noqa: BLE001 - reduced to a code below
        raise NarratorError(_code_for(exc)) from None


def _openai(
    prov, model, key, system, lens_note, user, max_tokens, base_url
) -> Completion:
    client = _openai_client(prov, key, base_url=base_url)
    kwargs: dict[str, Any] = {
        "model": model,
        "max_tokens": max_tokens,
        "temperature": 0.3,
        "messages": [
            # Byte-identical and first, so implicit prefix caching can match it.
            {
                "role": "system",
                "content": system + (f"\n\n{lens_note}" if lens_note else ""),
            },
            {"role": "user", "content": user},
        ],
    }
    if prov["structured"] == "json_schema":
        kwargs["response_format"] = {
            "type": "json_schema",
            "json_schema": {
                "name": "chapter",
                "schema": CHAPTER_SCHEMA,
                "strict": True,
            },
        }
    else:
        kwargs["response_format"] = {"type": "json_object"}
    if base_url and "openrouter" in base_url:
        kwargs["extra_body"] = {"usage": {"include": True}}
    out = client.chat.completions.create(**kwargs)
    choice = out.choices[0] if out.choices else None
    text = (choice.message.content or "").strip() if choice and choice.message else ""
    if not text:
        raise NarratorError("bad_output")
    usage = getattr(out, "usage", None)
    tin = int(getattr(usage, "prompt_tokens", 0) or 0)
    tout = int(getattr(usage, "completion_tokens", 0) or 0)
    details = getattr(usage, "prompt_tokens_details", None)
    cached = int(getattr(details, "cached_tokens", 0) or 0)
    reported = getattr(usage, "cost", None)
    cost = (
        float(reported)
        if isinstance(reported, int | float)
        else cost_usd(model, tin, tout, cached)
    )
    return Completion(text, tin, tout, cost, cached)


def _anthropic_system(system: str, lens_note: str) -> list[dict[str, Any]]:
    blocks = [{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}]
    if lens_note:
        blocks.append(
            {
                "type": "text",
                "text": lens_note,
                "cache_control": {"type": "ephemeral"},
            }
        )
    return blocks


def _anthropic(prov, model, key, system, lens_note, user, max_tokens) -> Completion:
    import anthropic

    client = anthropic.Anthropic(api_key=key, timeout=TIMEOUT, max_retries=0)
    out = client.messages.create(
        model=model,
        max_tokens=max_tokens,
        temperature=0.3,
        # The fixed prefix is cached; the packet follows it. Two breakpoints, so
        # the system prompt is shared by every lens.
        system=_anthropic_system(system, lens_note),
        tools=[
            {
                "name": "tell_chapter",
                "description": "Return the chapter.",
                "input_schema": CHAPTER_SCHEMA,
            }
        ],
        tool_choice={"type": "tool", "name": "tell_chapter"},
        messages=[{"role": "user", "content": user}],
    )
    block = next((b for b in out.content if getattr(b, "type", "") == "tool_use"), None)
    if block is None:
        raise NarratorError("bad_output")
    tin = int(getattr(out.usage, "input_tokens", 0) or 0)
    tout = int(getattr(out.usage, "output_tokens", 0) or 0)
    cached = int(getattr(out.usage, "cache_read_input_tokens", 0) or 0)
    return Completion(
        json.dumps(block.input), tin, tout, cost_usd(model, tin, tout, cached), cached
    )


def list_models(provider: str, key: str) -> list[str]:
    """The cheapest call a provider offers: its model list."""
    prov = registry().get(provider)
    if prov is None:
        raise NarratorError("bad_model")
    try:
        if prov["adapter"] == "anthropic":
            import anthropic

            client = anthropic.Anthropic(api_key=key, timeout=TIMEOUT, max_retries=0)
            return sorted(m.id for m in client.models.list(limit=50).data)
        client = _openai_client(prov, key)
        return sorted(m.id for m in client.models.list().data)[:200]
    except NarratorError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise NarratorError(_code_for(exc)) from None


# --- the house narrator ---------------------------------------------------


def house_config() -> tuple[str, str, str, str] | None:
    """``(provider, model, key, base_url)`` from the environment, or ``None``."""
    key = (os.environ.get("OPENROUTER_API_KEY") or "").strip()
    model = (os.environ.get("STORY_HOUSE_MODEL") or "").strip()
    if not model:
        from apps.assistant.services.routing import ModelTier, model_id_for_tier

        try:
            model = model_id_for_tier(ModelTier.FAST)
        except Exception:  # noqa: BLE001 - not configured
            model = ""
    if not key or not model:
        return None
    base = (os.environ.get("OPENROUTER_BASE_URL") or "").strip() or registry()[
        "openrouter"
    ]["base_url"]
    return "openrouter", model, key, base
