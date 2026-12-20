"""Wording a chapter with a model (spec 010 D2, D6, D8).

The graph has already chosen the beat and its facts. The model gets only those,
returns structured sentences, and the server keeps only what the validator
passes: one repair call, then the template telling for that chapter.
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from apps.stories import budget, providers, template
from apps.stories.validator import check_chapter

logger = logging.getLogger(__name__)

PROMPT_VERSION = "narrator_v2"
SYSTEM_PROMPT = (Path(__file__).parent / "prompts" / "narrator_v2.md").read_text(
    encoding="utf-8"
)
MAX_CHAPTER_TOKENS = 350  # fixed on the server; a client cannot raise it
FIRST_CHAPTER_SENTENCES = 3
OTHER_CHAPTER_SENTENCES = 4
HOUSE_CHAPTER_CAP = 6
# Short fixed notes per lens: part of the cached prefix, not padding.
LENS_NOTES = {
    "default": "Lens: default. Follow the beats in the order given.",
    "history": "Lens: history. Tell what happened in time order, earliest first.",
}


def lens_note(lens: str) -> str:
    return LENS_NOTES.get(lens, LENS_NOTES["default"])


@dataclass
class Narrator:
    kind: str  # "house" or "byok"
    provider: str
    model: str
    key: str
    base_url: str | None = None
    pretelling: bool = False
    # A visitor's own spending ceiling and what the session has spent (USD).
    ceiling_usd: float | None = None
    spent_usd: float = 0.0


@dataclass
class ChapterResult:
    chapter: dict[str, Any]
    narrator: str  # house | byok | template
    model: str
    tokens_in: int = 0
    tokens_out: int = 0
    cost: float = 0.0
    fell_back: bool = False


def house_narrator(*, pretelling: bool = False) -> Narrator | None:
    ok, _why = budget.house_state(pretelling=pretelling)
    cfg = providers.house_config()
    if not ok or cfg is None:
        return None
    provider, model, key, base = cfg
    return Narrator("house", provider, model, key, base, pretelling)


def _claim(fact: dict[str, Any], packet: dict[str, Any]) -> str:
    seg = template.sentence_for(fact, packet)
    return seg["text"] if seg else ""


def _user_message(
    packet: dict[str, Any],
    plan: dict[str, Any],
    index: int,
    errors: list[str] | None,
) -> tuple[str, dict[str, Any], list[str]]:
    beat = plan["beats"][index]
    by_id = {f["id"]: f for f in packet["facts"]}
    facts = [by_id[i] for i in beat["facts"] if i in by_id]
    sub = {"subject": packet["subject"], "facts": facts, "sources": packet["sources"]}
    entities = {packet["subject"]["ref"]: packet["subject"]["label"]}
    for f in facts:
        if f.get("o"):
            entities[f["o"]] = f["o_label"]
    last = index == len(plan["beats"]) - 1
    gaps = [g["missing"] for g in plan["gaps"]] if last else []
    if beat.get("undated"):
        gaps.append(template.UNDATED_LINE)
    body = {
        "chapter_title": beat["title"],
        "subject": packet["subject"]["label"],
        "target_sentences": (
            FIRST_CHAPTER_SENTENCES if index == 0 else OTHER_CHAPTER_SENTENCES
        ),
        "facts": [_fact_for_model(f, packet) for f in facts],
        "entities": [{"ref": r, "name": n} for r, n in entities.items()],
        "gaps": gaps,
    }
    if errors:
        body["your_previous_reply_failed_these_checks"] = errors[:8]
    return json.dumps(body, ensure_ascii=False), sub, gaps


def _fact_for_model(fact: dict[str, Any], packet: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": fact["id"],
        "claim": _claim(fact, packet),
        "confidence": fact.get("confidence", "certain"),
    }
    # Only set flags are sent; the prompt says what each one requires.
    if fact.get("tradition"):
        out["tradition"] = True
    if fact.get("attributed"):
        out["attributed"] = True
    if fact.get("differs_from"):
        out["differs_from"] = fact["differs_from"]
    return out


def estimate_call_usd(
    packet: dict[str, Any], plan: dict[str, Any], index: int, narrator: Narrator
) -> float:
    """A ceiling-safe price for one model call of this chapter."""
    user, _sub, _gaps = _user_message(packet, plan, index, None)
    return providers.estimate_chapter_usd(
        narrator.model,
        len(SYSTEM_PROMPT) + len(lens_note(plan["lens"])),
        len(user),
        MAX_CHAPTER_TOKENS,
    )


def _check_ceiling(
    packet, plan, index, narrator: Narrator, already: float, *, first: bool
) -> bool:
    """Refuse (first call) or stop (repair call) when the ceiling would be crossed."""
    if narrator.kind != "byok" or narrator.ceiling_usd is None:
        return True
    estimate = estimate_call_usd(packet, plan, index, narrator)
    remaining = narrator.ceiling_usd - narrator.spent_usd - already
    if estimate <= remaining:
        return True
    if first:
        raise providers.NarratorError(
            "ceiling",
            estimate_usd=round(estimate, 6),
            remaining_usd=round(max(remaining, 0.0), 6),
        )
    return False


def _parse(text: str) -> Any:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    try:
        return json.loads(text)
    except ValueError:
        return None


def template_chapter(packet, plan, index) -> dict[str, Any]:
    return template.tell(packet, plan)[index]


def generate_chapter(
    packet: dict[str, Any],
    plan: dict[str, Any],
    index: int,
    narrator: Narrator,
    before_call: Callable[[], None] | None = None,
) -> ChapterResult:
    """Chapter ``index`` (0-based) worded by ``narrator``, validated, or template."""
    fallback = template_chapter(packet, plan, index)
    result = ChapterResult(fallback, "template", "", fell_back=True)
    errors: list[str] | None = None
    if before_call:
        before_call()
    for attempt in (0, 1):
        if (
            narrator.kind == "house"
            and not budget.house_state(pretelling=narrator.pretelling)[0]
        ):
            break
        if not _check_ceiling(
            packet, plan, index, narrator, result.cost, first=attempt == 0
        ):
            break
        user, sub, gaps = _user_message(packet, plan, index, errors)
        done = providers.complete(
            narrator.provider,
            narrator.model,
            narrator.key,
            SYSTEM_PROMPT,
            user,
            MAX_CHAPTER_TOKENS,
            base_url=narrator.base_url,
            lens_note=lens_note(plan["lens"]),
        )
        result.tokens_in += done.tokens_in
        result.tokens_out += done.tokens_out
        result.cost += done.cost
        if narrator.kind == "house":
            budget.record(done.cost, pretelling=narrator.pretelling)
        checked = check_chapter(_parse(done.text), sub, gaps)
        if checked.ok:
            text = " ".join(s["text"] for s in checked.segments)
            chapter = {
                **fallback,
                "segments": checked.segments,
                "spoken_text": template.spoken(text),
            }
            return ChapterResult(
                chapter,
                narrator.kind,
                narrator.model,
                result.tokens_in,
                result.tokens_out,
                result.cost,
            )
        errors = checked.errors
        # Counts only: never the prompt or the model's text.
        logger.info(
            "story chapter failed validation attempt=%s count=%s", attempt, len(errors)
        )
    return result
