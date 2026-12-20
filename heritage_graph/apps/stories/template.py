"""Template telling (spec 010 D7): plain sentences from fact templates.

Always available, costs nothing, and is the fallback for any chapter a model
fails to word. Every sentence names the fact it rests on and every mention is a
packet entity, so a template chapter meets the same contract as a model one.
"""

from __future__ import annotations

import re
from typing import Any

from apps.stories import grammar
from apps.stories.grammar_generated import GRAMMAR

NARRATOR = "template"
PROMPT_VERSION = "template-2"
UNDATED_LINE = "The records do not say when."

_DATE_VERBS = {
    "Built": "It was built in {v}.",
    "Born": "{s} was born in {v}.",
    "Died": "{s} died in {v}.",
    "When": "It is observed {v}.",
    "Founded": "It was founded in {v}.",
}
_FALLBACK_QUESTIONS = {
    "time": "When was this?",
    "belief": "Who is it for?",
    "making": "Who made it?",
    "place": "Where is it?",
    "parts": "What does it hold?",
    "people": "Who keeps it?",
    "life_today": "What else is it tied to?",
}


# How each non-certain level is said (spec 010 D5). The validator uses the same list.
HEDGES = {k: tuple(v) for k, v in GRAMMAR["voice"]["hedges"].items()}
_HEDGE_PREFIX = {
    "likely": "Records suggest ",
    "uncertain": "Some accounts say ",
    "speculative": "One suggestion is that ",
}
# A claim the source marks as tradition, legend or attribution is worded as one
# (spec 010 D5, D6). The validator enforces these per sentence, bound to the fact.
TRADITION_WORDS = (
    "tradition holds",
    "according to tradition",
    "according to the tradition",
    "tradition says",
    "legend holds",
    "according to legend",
    "traditionally",
)
ATTRIBUTION_WORDS = ("according to", "attributed to", "is attributed")
DISAGREE_WORDS = ("differ", "disagree", "conflict", "another source", "other source")
_TRADITION_PREFIX = "Tradition holds that "
_ATTRIBUTION_PREFIX = "According to the source, "


def shift(segment: dict, by: int) -> dict:
    return {
        **segment,
        "mentions": [
            {**m, "start": m["start"] + by, "end": m["end"] + by}
            for m in segment["mentions"]
        ],
    }


def hedged(segment: dict, confidence: str, fact: dict | None = None) -> dict:
    """Prefix a sentence with the wording its fact calls for.

    Confidence, tradition and attribution each add their own wording, so a
    sentence that cites such a fact carries it in the same clause.
    """
    fact = fact or {}
    parts = []
    if fact.get("tradition"):
        parts.append(_TRADITION_PREFIX)
    if fact.get("attributed"):
        parts.append(_ATTRIBUTION_PREFIX)
    if confidence in _HEDGE_PREFIX:
        parts.append(_HEDGE_PREFIX[confidence])
    if not parts:
        return segment
    # Later parts follow the first one, so they are not capitalised.
    prefix = parts[0] + "".join(p[:1].lower() + p[1:] for p in parts[1:])
    return {
        **shift(segment, len(prefix)),
        "text": prefix + segment["text"],
        "tone": confidence if confidence in _HEDGE_PREFIX else segment["tone"],
        "flags": [k for k in ("tradition", "attributed") if fact.get(k)],
    }


def disputed(group: list[tuple[dict, dict]]) -> dict:
    """One sentence for claims that conflict: both are told, and it says so.

    ``group`` is ``[(fact, segment)]``; each part keeps its own wording.
    """
    head = "The sources differ: "
    text, mentions, ids = head, [], []
    for i, (fact, seg) in enumerate(group):
        part = hedged(seg, fact.get("confidence", "certain"), fact)
        body = part["text"].rstrip(".")
        base = len(text)
        mentions += [
            {**m, "start": m["start"] + base, "end": m["end"] + base}
            for m in part["mentions"]
        ]
        text += body + ("; " if i < len(group) - 1 else ".")
        ids.append(fact["id"])
    return {"text": text, "facts": ids, "mentions": mentions, "tone": "plain"}


def _article(word: str) -> str:
    return "an" if word[:1].lower() in "aeiou" else "a"


def _segment(text: str, fact_ids: list[str], mentions: list[dict]) -> dict:
    return {"text": text, "facts": fact_ids, "mentions": mentions, "tone": "plain"}


def _with_mention(before: str, label: str, ref: str, after: str, fact_id: str) -> dict:
    text = f"{before}{label}{after}"
    mentions = (
        [
            {
                "ref": ref,
                "label": label,
                "start": len(before),
                "end": len(before) + len(label),
            }
        ]
        if ref
        else []
    )
    return _segment(text, [fact_id], mentions)


def sentence_for(fact: dict[str, Any], packet: dict[str, Any]) -> dict | None:
    subject = packet["subject"]
    label = subject["label"]
    p = fact["p"]
    if p == "description":
        return _segment(fact["value"], [fact["id"]], [])
    if p == "attribute":
        lab, value = fact.get("label", ""), fact["value"]
        if lab in _DATE_VERBS:
            return _segment(_DATE_VERBS[lab].format(s=label, v=value), [fact["id"]], [])
        if lab == "Type":
            return _segment(
                f"It is {_article(value)} {value.lower()}.", [fact["id"]], []
            )
        return _segment(f"Its {lab.lower()}: {value}.", [fact["id"]], [])
    rel = grammar.relation(p)
    if rel is None:
        return None
    other, ref = fact["o_label"], fact.get("o", "")
    when = f", in {fact['when']}" if fact.get("when") and rel["kind"] == "time" else ""
    if fact["dir"] == "out":
        return _with_mention(
            f"{label} {rel['phrase']} ", other, ref, f"{when}.", fact["id"]
        )
    return _with_mention("", other, ref, f" {rel['phrase']} {label}{when}.", fact["id"])


def _question(beat_name: str, facts: list[dict], is_person: bool) -> str:
    for f in facts:
        rel = grammar.relation(f["p"])
        if rel is None:
            continue
        if f["dir"] == "out":
            return rel["out_person"] if is_person and rel["out_person"] else rel["out"]
        return rel["in"]
    return _FALLBACK_QUESTIONS.get(beat_name, "")


def spoken(text: str) -> str:
    """Years read as speech does: 1702 as 'seventeen oh two'."""
    return re.sub(r"\b(1[0-9]|20)(\d{2})\b", _year, text)


_ONES = [
    "oh",
    "oh one",
    "oh two",
    "oh three",
    "oh four",
    "oh five",
    "oh six",
    "oh seven",
    "oh eight",
    "oh nine",
]
_TENS = {
    10: "ten",
    11: "eleven",
    12: "twelve",
    13: "thirteen",
    14: "fourteen",
    15: "fifteen",
    16: "sixteen",
    17: "seventeen",
    18: "eighteen",
    19: "nineteen",
    20: "twenty",
}


def _pair(n: int) -> str:
    ones = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
    tens = [
        "",
        "",
        "twenty",
        "thirty",
        "forty",
        "fifty",
        "sixty",
        "seventy",
        "eighty",
        "ninety",
    ]
    if n < 10:
        return _ONES[n]
    if n < 20:
        return _TENS[n]
    return tens[n // 10] + (f" {ones[n % 10]}" if n % 10 else "")


def _year(m: re.Match) -> str:
    hi, lo = int(m.group(1)), int(m.group(2))
    if hi == 20:
        return "two thousand" + (f" {_pair(lo)}" if lo else "")
    head = _TENS.get(hi, str(hi))
    return f"{head} hundred" if lo == 0 else f"{head} {_pair(lo)}"


def _gap(text: str) -> dict:
    return {"text": text, "facts": [], "mentions": [], "tone": "gap"}


def _beat_segments(facts: list[dict], packet: dict) -> list[dict]:
    """Sentences for a beat's facts; conflicting claims share one sentence."""
    segments: list[dict] = []
    done: set[str] = set()
    by_id = {f["id"]: f for f in facts}
    for f in facts:
        if f["id"] in done:
            continue
        seg = sentence_for(f, packet)
        if seg is None:
            continue
        rivals = [by_id[r] for r in f.get("differs_from", []) if r in by_id]
        if rivals:
            group = [(f, seg)]
            for r in rivals:
                other = sentence_for(r, packet)
                if other is not None:
                    group.append((r, other))
                done.add(r["id"])
            if len(group) > 1:
                segments.append(disputed(group))
                done.add(f["id"])
                continue
        done.add(f["id"])
        segments.append(hedged(seg, f.get("confidence", "certain"), f))
    return segments


def tell(packet: dict[str, Any], plan: dict[str, Any]) -> list[dict[str, Any]]:
    """Chapters for a plan, each with its segments and spoken text."""
    by_id = {f["id"]: f for f in packet["facts"]}
    is_person = packet["subject"]["class"] == "Person"
    chapters: list[dict[str, Any]] = []
    beats = plan["beats"]
    for i, beat in enumerate(beats):
        facts = [by_id[fid] for fid in beat["facts"] if fid in by_id]
        segments = _beat_segments(facts, packet)
        if beat.get("undated"):
            segments.append(_gap(UNDATED_LINE))
        if i == len(beats) - 1:
            segments += [_gap(g["missing"]) for g in plan["gaps"]]
        nxt = beats[i + 1] if i + 1 < len(beats) else None
        question = ""
        if nxt:
            nxt_facts = [by_id[fid] for fid in nxt["facts"] if fid in by_id]
            question = _question(nxt["beat"], nxt_facts, is_person)
        text = " ".join(s["text"] for s in segments)
        chapters.append(
            {
                "order": i + 1,
                "title": beat["title"],
                "beat": beat["beat"],
                "question": question,
                "segments": segments,
                "spoken_text": spoken(text),
            }
        )
    return chapters
