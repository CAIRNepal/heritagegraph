"""The only code that decides a suggestion's fate.

Status is never assigned elsewhere. ``accept`` is the only writer of a record's
``translations`` for a suggestion, and it enforces the review rules: a reviewer
decides, never the author, and never on a translation of text that has since
changed.
"""

from __future__ import annotations

from apps.cidoc_data import translations
from apps.cidoc_data.permissions import is_privileged_curator
from django.db import transaction
from django.utils import timezone

from .models import TranslationSuggestion


class ReviewError(Exception):
    """A decision that the rules do not allow; ``code`` becomes the API error."""

    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def _check_reviewer(suggestion: TranslationSuggestion, reviewer) -> None:
    if not is_privileged_curator(reviewer):
        raise ReviewError("forbidden", "Only reviewers can decide a translation.", 403)
    if suggestion.created_by_id == reviewer.pk and not reviewer.is_superuser:
        raise ReviewError("own_suggestion", "Another reviewer has to decide your suggestion.", 403)


def _locked(suggestion: TranslationSuggestion) -> TranslationSuggestion:
    row = TranslationSuggestion.objects.select_for_update().get(pk=suggestion.pk)
    if row.status != TranslationSuggestion.Status.PENDING:
        raise ReviewError("not_pending", f"This suggestion is already {row.status}.", 409)
    return row


@transaction.atomic
def accept(suggestion: TranslationSuggestion, reviewer, note: str = "") -> TranslationSuggestion:
    row = _locked(suggestion)
    _check_reviewer(row, reviewer)
    record = row.target
    if record is None:
        raise ReviewError("record_gone", "The record no longer exists.", 409)
    model = type(record)
    if row.slot not in translations.translatable_fields(model):
        raise ReviewError("bad_slot", "This field cannot be translated.")
    if str(getattr(record, row.slot, "") or "").strip() != row.source_text.strip():
        raise ReviewError(
            "source_changed",
            "The record's text changed after this was suggested. Reject it and suggest again.",
            409,
        )
    merged = {slot: dict(by_lang) for slot, by_lang in (record.translations or {}).items()}
    merged.setdefault(row.slot, {})[row.language] = row.text
    cleaned, errors = translations.clean_translations(model, merged)
    if errors:
        raise ReviewError("invalid", f"The translation is not valid: {errors}")
    record.translations = cleaned
    record.save(update_fields=["translations"])
    return _close(row, TranslationSuggestion.Status.ACCEPTED, reviewer, note)


@transaction.atomic
def reject(suggestion: TranslationSuggestion, reviewer, note: str = "") -> TranslationSuggestion:
    row = _locked(suggestion)
    _check_reviewer(row, reviewer)
    return _close(row, TranslationSuggestion.Status.REJECTED, reviewer, note)


def _close(row: TranslationSuggestion, status: str, reviewer, note: str) -> TranslationSuggestion:
    row.status = status
    row.reviewed_by = reviewer
    row.reviewed_at = timezone.now()
    row.review_note = note.strip()[:2000]
    row.save(update_fields=["status", "reviewed_by", "reviewed_at", "review_note", "updated_at"])
    return row
