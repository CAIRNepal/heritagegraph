"""May this reviewer record a decision on this record through the normal route?"""

from rest_framework.exceptions import PermissionDenied

from . import Refused
from .interest import has_declared
from .settlement import open_case

DECLARED = "declared_interest"
DISPUTED = "awaiting_settlement"


def can_decide(user, entity) -> tuple[bool, str, str]:
    """``(allowed, code, explanation)``. The self-review guard stays separate."""
    if has_declared(user, entity):
        return (
            False,
            DECLARED,
            "You declared an interest in this record, so you cannot decide on it.",
        )
    if open_case(entity) is not None:
        return (
            False,
            DISPUTED,
            "Two reviewers disagree about this record. Only an expert curator "
            "who made neither decision can settle it.",
        )
    return True, "", ""


def ensure_can_decide(user, *entities) -> None:
    """Raise 403 or 409. Call after the entity's row has been locked."""
    for entity in entities:
        allowed, code, detail = can_decide(user, entity)
        if not allowed:
            if code == DECLARED:
                raise PermissionDenied(detail, code=code)
            raise Refused(detail, code=code)


def guard_moderation(user, entity, action: str) -> None:
    """For the direct moderate route, which records no ``ReviewDecision``."""
    from apps.heritage_data.dual_review import approvals, status_for

    from .common import revision_under_review

    ensure_can_decide(user, entity)
    if (
        action == "reject"
        and status_for(entity)["required"]
        and set(approvals(entity, revision_under_review(entity))) - {user.username}
    ):
        raise Refused(
            "Another reviewer has approved this record. Reject it from the review "
            "workspace, where an expert curator can settle the disagreement."
        )
