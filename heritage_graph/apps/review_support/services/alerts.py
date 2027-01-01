"""Following an accepted record and hearing about new flags (feature 19)."""

from apps.heritage_data.models import Notification
from apps.heritage_data.permissions import is_reviewer_or_staff

from ..models import AlertDelivery, RecordFollow
from . import Refused
from .common import is_accepted


def is_following(user, entity) -> bool:
    return RecordFollow.objects.filter(user=user, entity=entity).exists()


def follow(user, entity) -> None:
    if not is_accepted(entity):
        raise Refused("Only accepted records can be followed.")
    RecordFollow.objects.get_or_create(user=user, entity=entity)


def unfollow(user, entity) -> None:
    RecordFollow.objects.filter(user=user, entity=entity).delete()


def deliver(flag) -> None:
    follows = (
        RecordFollow.objects.filter(entity_id=flag.entity_id)
        .exclude(user_id=flag.flagged_by_id)
        .select_related("user", "entity")
    )
    what = (
        "A contradiction was recorded on"
        if flag.flag_type == "contradiction"
        else f"A flag ({flag.get_flag_type_display().lower()}) was added to"
    )
    for row in follows:
        # Someone who has since lost reviewer access is told nothing.
        if not (row.user.is_active and is_reviewer_or_staff(row.user)):
            continue
        _, new = AlertDelivery.objects.get_or_create(user=row.user, flag=flag)
        if not new:
            continue
        Notification.objects.create(
            user=row.user,
            actor_id=flag.flagged_by_id,
            notification_type="submission_update",
            message=f'{what} "{row.entity.name}".',
            entity=row.entity,
            link=f"/curation/review/{row.entity.entity_id}",
        )
