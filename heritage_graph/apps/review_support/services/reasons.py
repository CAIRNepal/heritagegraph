"""Optional reason codes stored beside a decision (feature 16)."""

from rest_framework.exceptions import ValidationError

from ..models import DecisionReason

REASON_CODES = tuple(code for code, _label in DecisionReason.CODES)


def clean_reason_code(value) -> str:
    """``""`` when none was sent, so existing API clients keep working."""
    if value in (None, ""):
        return ""
    if value not in REASON_CODES:
        raise ValidationError(
            {"reason_code": f"Choose one of: {', '.join(REASON_CODES)}."}
        )
    return value


def record_reason(decision, code: str) -> None:
    if code:
        DecisionReason.objects.update_or_create(
            decision=decision, defaults={"code": code}
        )
