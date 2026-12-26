"""A matching key for heritage names across spellings and scripts."""

from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher

_CONSONANTS = dict(zip(
    "कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहळ",
    "k kh g gh n ch chh j jh n t th d dh n t th d dh n p ph b bh m y r l v sh sh s h l".split(),
    strict=True,
))  # fmt: skip
_VOWELS = dict(zip("अआइईउऊऋएऐओऔ", "a a i i u u ri e ai o au".split(), strict=True))
_SIGNS = dict(zip("ािीुूृेैोौ", "a i i u u ri e ai o au".split(), strict=True))
_VIRAMA = "्"
# Words that say what a thing is rather than which one it is.
GENERIC = {"mandir", "mandira", "temple", "mandap", "stupa", "chaitya", "bahal", "bahi", "shrine", "the", "of"}


def romanise(text: str) -> str:
    """Devanagari to plain Latin, well enough to compare names."""
    out: list[str] = []
    pending_a = False
    for char in unicodedata.normalize("NFC", text):
        if char in _CONSONANTS:
            out.append("a" if pending_a else "")
            out.append(_CONSONANTS[char])
            pending_a = True
            continue
        if char == _VIRAMA:
            pending_a = False
            continue
        if char in _SIGNS:
            out.append(_SIGNS[char])
            pending_a = False
            continue
        if char == "़":
            continue
        # A word-final inherent vowel is silent in Nepali.
        if pending_a and (char.isalnum() or char in "ंँ"):
            out.append("a")
        pending_a = False
        out.append("n" if char in "ंँ" else _VOWELS.get(char, char))
    return "".join(out)


def plain(text: str) -> str:
    """Romanised, accent-free, lower case."""
    decomposed = unicodedata.normalize("NFKD", romanise(str(text or "")))
    return "".join(c for c in decomposed if not unicodedata.combining(c)).casefold()


def key(text: str) -> str:
    """Names that differ only in spelling convention get the same key."""
    words = re.findall(r"[a-z0-9]+", re.sub(r"\([^)]*\d[^)]*\)", " ", plain(text)))
    kept = [w for w in words if w not in GENERIC] or words
    folded = []
    for word in kept:
        for old, new in (("chh", "ch"), ("sh", "s"), ("w", "v"), ("bh", "b"), ("ee", "i"), ("oo", "u")):
            word = word.replace(old, new)
        word = word.replace("v", "b")
        if len(word) > 3 and word.endswith("a"):
            word = word[:-1]
        folded.append(word)
    return " ".join(folded)


def similarity(left: str, right: str) -> float:
    a, b = key(left), key(right)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    joined = SequenceMatcher(None, a.replace(" ", ""), b.replace(" ", "")).ratio()
    words_a, words_b = set(a.split()), set(b.split())
    contained = 0.85 if words_a <= words_b or words_b <= words_a else 0.0
    return round(max(joined * 0.99, contained), 3)


def queries(name: str) -> list[str]:
    """Spellings worth sending to search, most faithful first."""
    core = " ".join(w for w in plain(name).split() if w not in GENERIC and not w.startswith("("))
    seen: list[str] = []
    for candidate in (name.strip(), plain(name).strip(), core, key(name), core[:6]):
        if len(candidate) >= 2 and candidate not in seen:
            seen.append(candidate)
    return seen
