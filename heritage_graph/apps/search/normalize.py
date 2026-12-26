"""Text normalisation shared by indexing and querying.

Index rows and queries must be normalised by the same function, or a stored
"patan" would never meet a typed "Pāṭan". Latin diacritics are removed and case
is folded. The Turkish dotless i, which has no decomposition, is read as "i" so that
"Aydin" meets "Aydın".

Devanagari (and any other script) is left intact: its vowel signs
and the virama are combining marks, and stripping them would destroy the word.
"""

from __future__ import annotations

import re
import unicodedata

MAX_QUERY_CHARS = 80

# Combining diacritical marks block: the accents on Latin letters.
_LATIN_ACCENTS = re.compile("[̀-ͯ]")
_SPACES = re.compile(r"\s+")


def normalize(text: str | None) -> str:
    """Casefold, strip Latin accents, collapse whitespace. Idempotent."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFKD", str(text))
    stripped = _LATIN_ACCENTS.sub("", decomposed)
    folded = unicodedata.normalize("NFC", stripped).casefold().replace("ı", "i")
    return _SPACES.sub(" ", folded).strip()


def clean_query(text: str | None, limit: int = MAX_QUERY_CHARS) -> str:
    """User input as a bounded, whitespace-collapsed string (not case-folded)."""
    return _SPACES.sub(" ", str(text or "")).strip()[:limit]


_WORD = re.compile(r"[^\W_]+", re.UNICODE)


def tokens(text: str | None) -> list[str]:
    """Normalised word tokens of ``text``."""
    return _WORD.findall(normalize(text))
