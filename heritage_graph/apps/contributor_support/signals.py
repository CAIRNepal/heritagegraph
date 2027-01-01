"""Keep later revisions as protected, and as complete, as the first one."""

from __future__ import annotations

from apps.heritage_data.models import Revision
from django.db.models.signals import pre_save
from django.dispatch import receiver

from .services import apply_floor, merge_attached_photos


@receiver(pre_save, sender=Revision, dispatch_uid="contributor_support_revision")
def protect_revision(sender, instance, raw=False, **kwargs):
    if raw or not instance._state.adding or not isinstance(instance.data, dict):
        return
    entity = instance.entity
    data = apply_floor(entity, instance.data)
    if entity.accepted_revision_id is None:
        data = merge_attached_photos(entity, data)
    instance.data = data
