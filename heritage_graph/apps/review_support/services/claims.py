"""A reviewer's private checklist of the claims in one revision (feature 2)."""

from django.db import transaction
from rest_framework.exceptions import ValidationError

from ..models import ClaimCheck
from . import Refused
from .common import revision_under_review

# Bookkeeping, not claims: matches ``ELSEWHERE`` in the review page.
_NOT_CLAIMS = {"source_citation", "field_sources", "media", "access_tier"}


def claim_keys(revision) -> set:
    data = revision.data if revision and isinstance(revision.data, dict) else {}
    return {k for k in data if not k.startswith("_") and k not in _NOT_CLAIMS}


def checks_for(entity, reviewer) -> dict:
    revision = revision_under_review(entity)
    if revision is None:
        return {}
    return dict(
        ClaimCheck.objects.filter(revision=revision, reviewer=reviewer).values_list(
            "claim_key", "state"
        )
    )


@transaction.atomic
def save_checks(entity, reviewer, revision_id, checks: dict) -> dict:
    revision = revision_under_review(entity)
    if revision is None or str(revision.pk) != str(revision_id):
        raise Refused("The record has changed. Reload it and check the new text.")
    if not isinstance(checks, dict) or not checks:
        raise ValidationError({"checks": "Send at least one claim and its state."})
    states = {value for value, _label in ClaimCheck.STATES}
    unknown = set(checks) - claim_keys(revision)
    if unknown:
        raise ValidationError(
            {"checks": f"Not claims of this revision: {', '.join(sorted(unknown))}."}
        )
    for key, state in checks.items():
        if state not in states:
            raise ValidationError({"checks": f"Unknown state for {key}."})
        ClaimCheck.objects.update_or_create(
            revision=revision,
            reviewer=reviewer,
            claim_key=key,
            defaults={"entity": entity, "state": state},
        )
    return checks_for(entity, reviewer)
