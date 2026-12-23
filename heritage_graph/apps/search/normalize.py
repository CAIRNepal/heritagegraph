"""Text normalisation shared by indexing and querying.

Index rows and queries must be normalised by the same function, or a stored
"patan" would never meet a typed "Pāṭan". A query's language is not known, so
the folding is by script, never by language, and is safe for any input
(ADR 0003, guides/multilingual-and-multimodal-plan.md):

- Latin: diacritics are removed and case is folded. Turkish dotless and dotted
  i (ı, I, İ, i) all fold to "i", so "İstanbul", "ISTANBUL" and "istanbul" meet.
- Devanagari: vowel signs and the virama are kept (stripping them would destroy
  the word); only the nukta and zero-width joiners are dropped.
- Arabic script (Ottoman, Persian, Arabic): harakat and tatweel are dropped,
  hamza and madda carriers fold to the bare letter, and Arabic yeh and kaf fold
  to the Persian forms Ottoman uses, so an unvowelled query meets a vowelled
  label.
- Arabic-Indic and Devanagari digits become ASCII digits.
"""

from __future__ import annotations

import re
import unicodedata

MAX_QUERY_CHARS = 80

# Marks removed after NFKD decomposition:
#   U+0300-036F  combining diacritics (the accents on Latin letters)
#   U+064B-065F  Arabic harakat, shadda, sukun and hamza/madda marks
#   U+0670       Arabic superscript alef
#   U+0640       Arabic tatweel (a stretching stroke, not a letter)
#   U+093C       Devanagari nukta
#   U+200C/D     zero-width non-joiner and joiner
_DROPPED_MARKS = re.compile("[\u0300-\u036f\u064b-\u065f\u0670\u0640\u093c\u200c\u200d]")
_SPACES = re.compile(r"\s+")

_FOLD = str.maketrans(
    {
        "\u0131": "i",  # Turkish dotless i
        "\u0671": "\u0627",  # alef wasla -> alef
        "\u064a": "\u06cc",  # Arabic yeh -> Persian yeh
        "\u0649": "\u06cc",  # alef maksura -> Persian yeh
        "\u0643": "\u06a9",  # Arabic kaf -> Persian keheh
        **{chr(0x0660 + d): str(d) for d in range(10)},  # Arabic-Indic digits
        **{chr(0x06F0 + d): str(d) for d in range(10)},  # Extended Arabic-Indic digits
        **{chr(0x0966 + d): str(d) for d in range(10)},  # Devanagari digits
    }
)


def normalize(text: str | None) -> str:
    """Fold case and script variants, strip marks, collapse whitespace. Idempotent."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFKD", str(text))
    stripped = _DROPPED_MARKS.sub("", decomposed)
    folded = unicodedata.normalize("NFC", stripped).casefold().translate(_FOLD)
    return _SPACES.sub(" ", folded).strip()


def clean_query(text: str | None, limit: int = MAX_QUERY_CHARS) -> str:
    """User input as a bounded, whitespace-collapsed string (not case-folded)."""
    return _SPACES.sub(" ", str(text or "")).strip()[:limit]


_WORD = re.compile(r"[^\W_]+", re.UNICODE)


def tokens(text: str | None) -> list[str]:
    """Normalised word tokens of ``text``."""
    return _WORD.findall(normalize(text))
