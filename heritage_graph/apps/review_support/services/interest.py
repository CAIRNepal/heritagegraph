"""Declaring a connection to a record (feature 18)."""

from apps.heritage_data import review_queue
from apps.heritage_data.models import CulturalEntity
from django.db import transaction
from django.utils import timezone

from ..models import InterestDeclaration, SupportLog
from . import Refused


def declared_reviewer_ids(entity):
    return InterestDeclaration.objects.filter(
        entity=entity, withdrawn_at__isnull=True
    ).values_list("reviewer_id", flat=True)


def has_declared(user, entity) -> bool:
    return InterestDeclaration.objects.filter(
        entity=entity, reviewer=user, withdrawn_at__isnull=True
    ).exists()


def exclude_declared(queryset, user):
    """Drop records ``user`` has declared an interest in from an entity queryset."""
    return queryset.exclude(
        pk__in=InterestDeclaration.objects.filter(
            reviewer=user, withdrawn_at__isnull=True
        ).values("entity_id")
    )


def queue_counts_for(user) -> dict:
    """``review_queue.queue_counts`` without the records ``user`` has left."""
    base = exclude_declared(review_queue.pending_entities(), user)
    counts = {
        name: review_queue.filter_queue(base, name).count()
        for name in ("new_claims", "conflicts", "flagged", "expiring")
    }
    counts["total"] = base.count()
    return counts


@transaction.atomic
def declare(user, entity, reason="") -> InterestDeclaration:
    # The decision view locks the same row, so a declaration and a decision
    # made at the same moment happen one after the other.
    CulturalEntity.objects.select_for_update().get(pk=entity.pk)
    if has_declared(user, entity):
        raise Refused("You have already declared an interest in this record.")
    row = InterestDeclaration.objects.create(
        entity=entity, reviewer=user, reason=reason.strip()
    )
    SupportLog.objects.create(entity=entity, actor=user, kind="interest_declared")
    return row


@transaction.atomic
def withdraw(user, entity) -> None:
    CulturalEntity.objects.select_for_update().get(pk=entity.pk)
    updated = InterestDeclaration.objects.filter(
        entity=entity, reviewer=user, withdrawn_at__isnull=True
    ).update(withdrawn_at=timezone.now(), updated_at=timezone.now())
    if not updated:
        raise Refused("You have not declared an interest in this record.")
    SupportLog.objects.create(entity=entity, actor=user, kind="interest_withdrawn")
