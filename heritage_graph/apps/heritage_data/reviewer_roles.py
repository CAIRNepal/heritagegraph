"""Changing who may review: the one path every reviewer-role write goes through.

``assign``, ``revoke``, PATCH, PUT and DELETE on ``reviewer-roles`` all end in the
same access change, so the lockout guards and the group sync live here rather
than in each view action.
"""

import logging

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import transaction
from django.db.models import Q
from rest_framework import status
from rest_framework.exceptions import APIException, PermissionDenied

from .models import ReviewerRole

logger = logging.getLogger(__name__)
User = get_user_model()

REVIEW_GROUPS = ("Reviewers", "Moderators")
CURATOR = "expert_curator"
# Lowest access first; ROLE_CHOICES is declared in this order.
ROLE_RANK = {role: rank for rank, (role, _) in enumerate(ReviewerRole.ROLE_CHOICES)}

_in_review_group = Q(
    pk__in=User.objects.filter(groups__name__in=REVIEW_GROUPS).values("pk")
)

# The ``?access=`` filters of the user directory, also used for their counts.
ACCESS_FILTERS = {
    "reviewer": Q(reviewer_role__is_active=True) | _in_review_group,
    "curator": Q(reviewer_role__is_active=True, reviewer_role__role=CURATOR),
    "staff": Q(is_staff=True),
    "inactive": Q(is_active=False),
    # The role was removed but a review group still opens the curation pages.
    "leftover": Q(reviewer_role__is_active=False, is_staff=False) & _in_review_group,
}


class LastCuratorError(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = (
        "This is the only active expert curator. "
        "Make someone else an expert curator first."
    )
    default_code = "last_curator"


def active_curators():
    """Expert curators who can still sign in."""
    return ReviewerRole.objects.filter(
        role=CURATOR, is_active=True, user__is_active=True
    )


def role_lock(actor, role, curator_ids=None):
    """Why ``actor`` may not lower or remove ``role``: "self", "last_curator" or None.

    ``curator_ids`` (user ids) saves a query per row when a list is serialized.
    """
    if role is None or not role.is_active:
        return None
    if role.user_id == actor.pk:
        return "self"
    if role.role == CURATOR:
        if curator_ids is None:
            curator_ids = active_curators().values_list("user_id", flat=True)
        if set(curator_ids) == {role.user_id}:
            return "last_curator"
    return None


def _guard(actor, current, new_role, new_active):
    if current is None or not current.is_active:
        return
    if new_active and ROLE_RANK[new_role] >= ROLE_RANK.get(current.role, 0):
        return
    lock = role_lock(actor, current)
    if lock == "self":
        raise PermissionDenied(
            "You cannot lower or remove your own reviewer role. "
            "Ask another expert curator or a staff member."
        )
    if lock == "last_curator":
        raise LastCuratorError()


def _lock_rows(user):
    """Serialize role changes, so two curators cannot demote each other at once."""
    User.objects.select_for_update().get(pk=user.pk)
    rows = ReviewerRole.objects.select_for_update().filter(
        Q(user=user) | Q(role=CURATOR, is_active=True)
    )
    return next((r for r in rows.order_by("pk") if r.user_id == user.pk), None)


def sync_review_groups(user, role_name):
    """Match group membership to the role; ``None`` means no reviewer access."""
    wanted = set()
    if role_name:
        wanted.add("Reviewers")
        if ROLE_RANK[role_name] >= ROLE_RANK["domain_expert"]:
            wanted.add("Moderators")
    for group in Group.objects.filter(name__in=REVIEW_GROUPS):
        if group.name in wanted:
            user.groups.add(group)
        else:
            user.groups.remove(group)


@transaction.atomic
def set_reviewer_role(actor, user, *, role=None, is_active=True, expertise_areas=None):
    """Grant, change, restore or deactivate a role. Returns ``(role, created)``.

    Anything left as ``None`` keeps what is recorded. ``assigned_by`` names who
    gave the access, so deactivating does not overwrite it.
    """
    current = _lock_rows(user)
    created = current is None
    record = current or ReviewerRole(user=user)
    new_role = role or record.role
    _guard(actor, current, new_role, is_active)

    record.role = new_role
    record.is_active = is_active
    if is_active:
        record.assigned_by = actor
    if expertise_areas is not None:
        record.expertise_areas = expertise_areas
    record.save()
    sync_review_groups(user, new_role if is_active else None)
    logger.info(
        "Reviewer role of user %s set to %s (active=%s) by user %s",
        user.pk,
        new_role,
        is_active,
        actor.pk,
    )
    return record, created


@transaction.atomic
def delete_reviewer_role(actor, user):
    current = _lock_rows(user)
    if current is None:
        return
    _guard(actor, current, current.role, False)
    current.delete()
    sync_review_groups(user, None)
    logger.info("Reviewer role of user %s deleted by user %s", user.pk, actor.pk)
