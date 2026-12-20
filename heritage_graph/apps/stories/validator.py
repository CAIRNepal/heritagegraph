"""Validator (spec 010 D6): no ungrounded sentence is saved.

Checks each sentence a model returns against the fact packet. The model's
output is never trusted: mentions are parsed out and re-rendered from ids, so
the model produces no HTML or URLs, and a sentence that fails is rejected whole.
"""

from __future__ import annotations

import difflib
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any

from apps.stories.grammar_generated import GRAMMAR
from apps.stories.template import (
    ATTRIBUTION_WORDS,
    DISAGREE_WORDS,
    HEDGES,
    TRADITION_WORDS,
)

MAX_SENTENCE_CHARS = 280
MAX_SENTENCES = 8
BANNED = tuple(GRAMMAR["voice"]["banned"])
MENTION_RE = re.compile(r"\{\{([^|{}]{1,80})\|([^{}]{1,120})\}\}")
NUMBER_RE = re.compile(r"\d[\d,.]*")
WORD_RE = re.compile(r"[^\W\d_][\w'’-]*", re.UNICODE)
# Words that may start a clause and need not be in the packet.
COMMON_CAPS = frozenset(
    "records some one it its the a an this that there these those he she they "
    "no today in at on by for from with and but as is was are were".split()
)
RISK_ORDER = ("speculative", "uncertain", "likely")
# Where one claim ends and the next begins inside a sentence. A hedge must sit in
# the clause that carries the uncertain fact, not elsewhere in the sentence.
CLAUSE_RE = re.compile(
    r"[;:]|,\s+(?:and|but|while|whereas|though|although)\b|\s+(?:but|while|whereas)\s+",
    re.IGNORECASE,
)


def norm(text: str) -> str:
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    return text.casefold().strip()


@dataclass
class Checked:
    segments: list[dict[str, Any]] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return bool(self.segments) and not self.errors


def _vocabulary(packet: dict[str, Any]) -> set[str]:
    words: set[str] = set()
    parts = [packet["subject"]["label"], packet["subject"].get("class", "")]
    for f in packet["facts"]:
        parts += [str(f.get(k, "")) for k in ("label", "value", "o_label", "o_class")]
    for part in parts:
        words.update(norm(w) for w in WORD_RE.findall(part))
    return words


def _entities(packet: dict[str, Any]) -> dict[str, str]:
    """ref -> label for everything a sentence may mention."""
    out = {packet["subject"]["ref"]: packet["subject"]["label"]}
    for f in packet["facts"]:
        if f.get("o"):
            out[f["o"]] = f["o_label"]
    return out


def _fact_text(fact: dict[str, Any]) -> str:
    return " ".join(str(fact.get(k, "")) for k in ("label", "value", "when", "o_label"))


def _clauses(plain: str) -> list[str]:
    out, pos = [], 0
    for m in CLAUSE_RE.finditer(plain):
        out.append(plain[pos : m.start()])
        pos = m.end()
    out.append(plain[pos:])
    return [c.casefold() for c in out if c.strip()]


def _anchors(fact: dict[str, Any]) -> list[str]:
    """Words of the fact a clause is recognised by (never a long paragraph)."""
    found = [str(fact.get(k) or "") for k in ("o_label", "when")]
    value = str(fact.get("value") or "")
    if len(value) <= 60:
        found.append(value)
    return [a.casefold() for a in found if a.strip()]


def _worded(fact: dict[str, Any], clauses: list[str], words: tuple[str, ...]) -> bool:
    """Whether ``words`` appear in the clause(s) that state ``fact``.

    If the sentence paraphrases the fact so no clause can be tied to it, the whole
    sentence must be a single clause that carries the wording.
    """
    anchors = _anchors(fact)
    carrying = [c for c in clauses if any(a in c for a in anchors)]
    if not carrying:
        carrying = clauses if len(clauses) == 1 else []
    return bool(carrying) and all(any(w in c for w in words) for c in carrying)


def _close(token: str, vocab: set[str]) -> bool:
    if token in vocab:
        return True
    return bool(difflib.get_close_matches(token, vocab, n=1, cutoff=0.85))


def check_sentence(
    raw: dict[str, Any],
    packet: dict[str, Any],
    gaps: list[str],
    vocab: set[str],
    entities: dict[str, str],
) -> tuple[dict[str, Any] | None, list[str]]:
    """``(segment, errors)`` for one model sentence."""
    text = raw.get("text") if isinstance(raw, dict) else None
    cited = raw.get("facts") if isinstance(raw, dict) else None
    if not isinstance(text, str) or not isinstance(cited, list):
        return None, ["a sentence is not {text, facts}"]
    text = text.strip()
    by_id = {f["id"]: f for f in packet["facts"]}
    errors: list[str] = []
    label = text[:50]

    plain_check = MENTION_RE.sub(lambda m: m.group(2), text)
    if plain_check in gaps and not cited:
        return {"text": plain_check, "facts": [], "mentions": [], "tone": "gap"}, []

    # 1. facts
    if not cited:
        errors.append(f"{label!r}: cites no fact")
    cited_facts = []
    for fid in cited:
        if not isinstance(fid, str) or fid not in by_id:
            errors.append(f"{label!r}: cites unknown fact {fid!r}")
        else:
            cited_facts.append(by_id[fid])

    # 2. mentions, parsed out and re-rendered from ids
    mentions: list[dict[str, Any]] = []
    out: list[str] = []
    pos = 0
    plain_len = 0
    for m in MENTION_RE.finditer(text):
        chunk = text[pos : m.start()]
        out.append(chunk)
        plain_len += len(chunk)
        ref, shown = m.group(1).strip(), m.group(2).strip()
        want = entities.get(ref)
        if want is None:
            errors.append(f"{label!r}: mentions unknown entity {ref!r}")
        elif norm(shown) != norm(want):
            errors.append(f"{label!r}: {shown!r} is not the recorded name {want!r}")
        else:
            mentions.append(
                {
                    "ref": ref,
                    "label": want,
                    "start": plain_len,
                    "end": plain_len + len(want),
                }
            )
        out.append(shown)
        plain_len += len(shown)
        pos = m.end()
    out.append(text[pos:])
    plain = "".join(out)
    if (
        "{{" in plain
        or "}}" in plain
        or "<" in plain
        or ">" in plain
        or "http" in plain
    ):
        errors.append(f"{label!r}: contains markup or a link")

    # 3. numbers
    allowed = " ".join(_fact_text(f) for f in cited_facts)
    allowed_nums = {n.strip(",.") for n in NUMBER_RE.findall(allowed)}
    for n in NUMBER_RE.findall(plain):
        if n.strip(",.") not in allowed_nums:
            errors.append(f"{label!r}: number {n.strip(',.')!r} is not in a cited fact")

    # 4. proper nouns (capitalised words that are not the first word)
    words = WORD_RE.findall(plain)
    for i, w in enumerate(words):
        if i and w[:1].isupper() and norm(w) not in COMMON_CAPS:
            if not _close(norm(w), vocab):
                errors.append(f"{label!r}: {w!r} is not in the packet")

    # 5. hedges, tradition and attribution wording, bound to each cited fact
    clauses = _clauses(plain)
    levels = {f.get("confidence", "certain") for f in cited_facts}
    for f in cited_facts:
        level = f.get("confidence", "certain")
        if level in HEDGES and not _worded(f, clauses, HEDGES[level]):
            errors.append(
                f"{label!r}: a {level} fact needs wording like {HEDGES[level][0]!r} "
                "in the clause that states it"
            )
        if f.get("tradition") and not _worded(f, clauses, TRADITION_WORDS):
            errors.append(
                f"{label!r}: a tradition fact needs wording like "
                f"{TRADITION_WORDS[0]!r} in the clause that states it"
            )
        if f.get("attributed") and not _worded(f, clauses, ATTRIBUTION_WORDS):
            errors.append(
                f"{label!r}: an attributed fact needs wording like "
                f"{ATTRIBUTION_WORDS[0]!r} in the clause that states it"
            )
    cited_ids = {f["id"] for f in cited_facts}
    for f in cited_facts:
        rivals = set(f.get("differs_from") or [])
        if not rivals:
            continue
        if not rivals <= cited_ids:
            errors.append(
                f"{label!r}: sources disagree on this; cite and give every version"
            )
        elif not any(w in plain.casefold() for w in DISAGREE_WORDS):
            errors.append(f"{label!r}: say that the sources differ")

    # 6. banned words and length
    low = plain.casefold()
    for bad in BANNED:
        if bad in low:
            errors.append(f"{label!r}: uses banned wording {bad!r}")
    if len(plain) > MAX_SENTENCE_CHARS or not plain:
        errors.append(f"{label!r}: wrong length")

    if errors:
        return None, errors
    tone = next((lv for lv in RISK_ORDER if lv in levels), "plain")
    segment = {
        "text": plain,
        "facts": [f["id"] for f in cited_facts],
        "mentions": mentions,
        "tone": tone,
    }
    flags = [
        k for k in ("tradition", "attributed") if any(f.get(k) for f in cited_facts)
    ]
    if flags:
        segment["flags"] = flags
    return segment, []


def check_chapter(
    output: Any, packet: dict[str, Any], gaps: list[str] | None = None
) -> Checked:
    """All sentences must pass; one failure fails the chapter."""
    result = Checked()
    sentences = output.get("sentences") if isinstance(output, dict) else None
    if not isinstance(sentences, list) or not sentences:
        result.errors.append("no sentences")
        return result
    if len(sentences) > MAX_SENTENCES:
        result.errors.append(f"more than {MAX_SENTENCES} sentences")
        return result
    vocab, entities = _vocabulary(packet), _entities(packet)
    for raw in sentences:
        seg, errs = check_sentence(raw, packet, gaps or [], vocab, entities)
        if errs:
            result.errors.extend(errs)
        elif seg:
            result.segments.append(seg)
    return result
