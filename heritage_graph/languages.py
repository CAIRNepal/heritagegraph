"""The language registry: the one place the backend learns which languages exist.

The data comes from ``tools/languages.yaml`` through ``languages_generated.py``
(``make languages``). Code that needs a list of languages asks this module
instead of keeping its own tuple (ADR 0003).

Two kinds of language are kept apart:

- *content* languages: what record text (labels, descriptions, notes) may be
  written in, published as ``"text"@code`` literals;
- *interface* languages: what the app's own strings are translated into.
  ``active`` ones get new keys; ``frozen`` ones (Nepali) are kept as they are.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from functools import lru_cache

from languages_generated import REGISTRY


@dataclass(frozen=True)
class Language:
    code: str
    name: str
    native: str
    script: str
    dir: str
    content: bool
    interface: str
    normalizer: str
    wikidata: str | None
    font: str

    @property
    def is_rtl(self) -> bool:
        return self.dir == "rtl"


@lru_cache(maxsize=1)
def _by_code() -> dict[str, Language]:
    return {entry["code"]: Language(**entry) for entry in REGISTRY["languages"]}


def all_languages() -> tuple[Language, ...]:
    """Every registered language, in registry order."""
    return tuple(_by_code().values())


def get(code: str | None) -> Language | None:
    """The registered language for a tag, matching case-insensitively.

    ``"NE"`` finds ``ne`` and ``"ota-latn"`` finds ``ota-Latn``. An unknown tag
    with a registered primary subtag (``"tr-TR"``) falls back to that subtag.
    """
    if not code:
        return None
    wanted = str(code).strip()
    by_code = _by_code()
    for key, lang in by_code.items():
        if key.lower() == wanted.lower():
            return lang
    primary = wanted.split("-", 1)[0].lower()
    return by_code.get(primary)


def is_known(code: str | None) -> bool:
    return get(code) is not None


def canonical(code: str | None) -> str | None:
    """The registry spelling of a tag (``"OTA-latn"`` -> ``"ota-Latn"``), or None."""
    lang = get(code)
    if lang is None:
        return None
    # Keep an exact match; a region-only variant (tr-TR) maps to its primary tag.
    return lang.code


def default_content() -> str:
    return REGISTRY["default_content"]


def default_interface() -> str:
    return REGISTRY["default_interface"]


def content_codes() -> tuple[str, ...]:
    """Languages record text may be written in."""
    return tuple(lang.code for lang in all_languages() if lang.content)


def interface_codes(*, include_frozen: bool = True) -> tuple[str, ...]:
    """Interface languages. Frozen ones (Nepali) are served but get no new keys."""
    states = {"active", "frozen"} if include_frozen else {"active"}
    return tuple(lang.code for lang in all_languages() if lang.interface in states)


def wikidata_codes() -> tuple[str, ...]:
    """Wikidata language codes to import labels and descriptions in."""
    return tuple(lang.wikidata for lang in all_languages() if lang.content and lang.wikidata)


def from_wikidata(code: str) -> str | None:
    """The registry code for a Wikidata language code, or None if not imported."""
    for lang in all_languages():
        if lang.wikidata == code:
            return lang.code
    return None


#: Unicode ranges of the non-Latin scripts in the registry.
SCRIPT_RANGES = {
    "Deva": re.compile("[\u0900-\u097f]"),
    "Arab": re.compile("[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]"),
    "Tibt": re.compile("[\u0f00-\u0fff]"),
}


def script_matches(code: str | None, text: str | None) -> bool:
    """Whether ``text`` contains the script its language is written in.

    Authority data carries junk such as Latin-script values under ``ne``. A label
    in a language with a non-Latin script must contain at least one character of
    that script. Latin-script and unregistered languages always pass.
    """
    lang = get(code)
    pattern = SCRIPT_RANGES.get(lang.script) if lang else None
    return True if pattern is None else bool(pattern.search(text or ""))


def direction(code: str | None) -> str:
    """``"rtl"`` or ``"ltr"``; unknown tags are treated as left to right."""
    lang = get(code)
    return lang.dir if lang else "ltr"


def clean_map(value: Mapping | None) -> dict[str, str]:
    """A ``{lang: text}`` map with blank entries dropped and tags in registry spelling.

    Unregistered tags are kept as given, so imported data is not lost; the
    serializer is where unknown tags are refused.
    """
    out: dict[str, str] = {}
    for key, text in (value or {}).items():
        if text is None:
            continue
        text = str(text).strip()
        if not text:
            continue
        out[canonical(key) or str(key)] = text
    return out


def pick(value: Mapping | None, prefer: Iterable[str] = ()) -> tuple[str, str] | None:
    """The first ``(lang, text)`` from a language map, in the order asked for.

    Falls back to the default content language, then to the first entry, so a
    record always shows something when it has any text at all.
    """
    cleaned = clean_map(value)
    if not cleaned:
        return None
    order = [canonical(c) or c for c in prefer] + [default_content()]
    for code in order:
        if code in cleaned:
            return code, cleaned[code]
    first = next(iter(cleaned))
    return first, cleaned[first]
