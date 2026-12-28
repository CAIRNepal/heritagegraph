"""Multilingual record content (ADR 0003).

A record's own text fields (``name``, ``note``, ``description``...) are single
strings written in ``content_language``. The same text in other languages lives
in ``translations``::

    {"note": {"tr": "…", "ne": "…"}, "description": {"ne": "…"}}

Which slots may be translated is decided by the ontology: a slot annotated
``translatable: true`` in ``ontology/HeritageGraph.yaml``. Which languages are
allowed is decided by the language registry (``tools/languages.yaml``).
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any

import languages
import yaml

from .linkml_loader import _schema_path

#: Longest translation kept for one slot in one language.
MAX_TRANSLATION_CHARS = 20_000


@lru_cache(maxsize=1)
def translatable_slots() -> frozenset[str]:
    """Slot names the ontology marks ``translatable: true``."""
    path = _schema_path()
    if not path.is_file():
        return frozenset({"name", "note", "description"})
    schema = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    out = set()
    for name, slot in (schema.get("slots") or {}).items():
        ann = (slot or {}).get("annotations") or {}
        value = ann.get("translatable")
        if isinstance(value, dict):  # long form: {tag: translatable, value: true}
            value = value.get("value")
        if str(value).strip().lower() in ("1", "true", "yes", "on"):
            out.add(name)
    return frozenset(out)


#: Slots whose other-language values live elsewhere: a record's name in other
#: languages is its ``labels`` map, not ``translations["name"]``.
NOT_IN_TRANSLATIONS = frozenset({"name"})


def translatable_fields(model) -> tuple[str, ...]:
    """Slots of ``model`` that may appear in ``translations``, in model order.

    Translatable slots that are text columns on the model, except ``name``
    (other-language names are the ``labels`` map).
    """
    slots = translatable_slots() - NOT_IN_TRANSLATIONS
    return tuple(
        f.name
        for f in model._meta.concrete_fields
        if f.name in slots and f.get_internal_type() in ("CharField", "TextField")
    )


def validate_language_tag(value: Any, *, allow_blank: bool = True) -> str:
    """A registered content language in registry spelling, or ``""`` if blank.

    Raises ``ValueError`` with a message for anything else.
    """
    text = str(value or "").strip()
    if not text:
        if allow_blank:
            return ""
        raise ValueError("Choose a language.")
    lang = languages.get(text)
    if lang is None or not lang.content:
        raise ValueError(f"'{text}' is not a supported content language.")
    return lang.code


def clean_label_map(value: Any) -> tuple[dict[str, str], dict[str, str]]:
    """Validate a ``{lang: text}`` map. Returns ``(cleaned, errors)``.

    Tags must be registered content languages, and text in a language with a
    non-Latin script must contain that script (a Latin string is not a Nepali
    label).
    """
    if value in (None, ""):
        return {}, {}
    if not isinstance(value, dict):
        return {}, {"_": "Expected an object of language tag to text."}
    cleaned: dict[str, str] = {}
    errors: dict[str, str] = {}
    for raw_tag, text in value.items():
        try:
            tag = validate_language_tag(raw_tag, allow_blank=False)
        except ValueError as exc:
            errors[str(raw_tag)] = str(exc)
            continue
        if text is None or str(text).strip() == "":
            continue
        if not isinstance(text, str):
            errors[tag] = "Expected text."
            continue
        text = text.strip()
        if len(text) > MAX_TRANSLATION_CHARS:
            errors[tag] = f"Keep it under {MAX_TRANSLATION_CHARS} characters."
            continue
        if not languages.script_matches(tag, text):
            lang = languages.get(tag)
            errors[tag] = f"{lang.name} text must be written in its own script."
            continue
        cleaned[tag] = text
    return cleaned, errors


def clean_translations(model, value: Any) -> tuple[dict[str, dict[str, str]], dict[str, Any]]:
    """Validate a ``{slot: {lang: text}}`` map for ``model``. Returns ``(cleaned, errors)``."""
    if value in (None, ""):
        return {}, {}
    if not isinstance(value, dict):
        return {}, {"_": "Expected an object of field name to translations."}
    allowed = set(translatable_fields(model))
    cleaned: dict[str, dict[str, str]] = {}
    errors: dict[str, Any] = {}
    for slot, per_lang in value.items():
        if slot not in allowed:
            errors[str(slot)] = "This field cannot be translated."
            continue
        langs, lang_errors = clean_label_map(per_lang)
        if lang_errors:
            errors[slot] = lang_errors
        if langs:
            cleaned[slot] = langs
    return cleaned, errors


def text_in(instance, slot: str, prefer: list[str] | tuple[str, ...] = ()) -> tuple[str, str] | None:
    """``(lang, text)`` for ``slot`` on ``instance`` in the first preferred language.

    The record's own value counts as written in ``content_language`` (or the
    registry default when that is blank). Falls back to the own value.
    """
    own = str(getattr(instance, slot, "") or "").strip()
    own_lang = getattr(instance, "content_language", "") or languages.default_content()
    options: dict[str, str] = {}
    if own:
        options[own_lang] = own
    for tag, text in ((getattr(instance, "translations", None) or {}).get(slot) or {}).items():
        options.setdefault(tag, text)
    picked = languages.pick(options, prefer)
    return picked
