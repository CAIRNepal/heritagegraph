"""Who someone is to a record: shared by every rule in this app."""

from apps.cidoc_data.canonical_status import CanonicalStatus, to_canonical_status
from apps.heritage_data.dual_review import ACCEPT_VERDICTS
from apps.heritage_data.models import ReviewDecision
from apps.heritage_data.reviewer_roles import CURATOR

FINAL_VERDICTS = (*ACCEPT_VERDICTS, "reject")


def revision_under_review(entity):
    return entity.current_revision or entity.get_latest_revision()


def is_pending(entity) -> bool:
    return to_canonical_status(entity.status) == CanonicalStatus.PENDING_REVIEW


def is_accepted(entity) -> bool:
    return to_canonical_status(entity.status) == CanonicalStatus.ACCEPTED


def is_curator(user) -> bool:
    """Holds an active expert-curator role."""
    role = getattr(user, "reviewer_role", None)
    return bool(user.is_active and role and role.is_active and role.role == CURATOR)


def decisions_on(entity, revision):
    return ReviewDecision.objects.filter(entity=entity, revision_reviewed=revision)


def display_name(user) -> str:
    return f"{user.first_name} {user.last_name}".strip() or user.username


def person(user) -> dict:
    return {
        "id": str(user.pk),
        "username": user.username,
        "name": display_name(user),
    }
