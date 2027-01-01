"""Keep hidden and restricted records out of public reach.

Saving an accepted ``CulturalEntity`` projects its linked record without
checking the record's access tier, which would put a hidden record back.
"""

import logging

from apps.cidoc_data.models import MetaData
from apps.heritage_data.models import CulturalEntity
from django.conf import settings
from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)


@receiver(
    post_save, sender=CulturalEntity, dispatch_uid="stewardship-withhold-restricted"
)
def withhold_restricted_record(sender, instance, **kwargs):
    if not getattr(settings, "RDF_SYNC_ENABLED", False):
        return
    pk = instance.pk

    def _run():
        from apps.cidoc_data.rdf_publish import (
            delete_subject_from_store,
            resource_uri_for_instance,
        )
        from apps.graph.kg_engine.engine import _linked_cidoc_instance

        try:
            entity = CulturalEntity.objects.filter(pk=pk).first()
            linked = _linked_cidoc_instance(entity) if entity else None
            if (
                linked is not None
                and getattr(linked, "access_tier", "public") != "public"
            ):
                delete_subject_from_store(uri=resource_uri_for_instance(linked))
        except Exception:
            logger.exception("Could not withhold the record of entity %s", pk)

    # Registered after heritage_data's own receiver, so it runs after it.
    transaction.on_commit(_run)


@receiver(pre_save, dispatch_uid="stewardship-keep-hidden")
def keep_hidden(sender, instance, update_fields=None, raw=False, **kwargs):
    """A hidden record stays hidden until it is restored.

    An accepted revision, a PATCH or an import can carry ``access_tier:
    public``; none of them is a decision to undo a takedown.
    """
    if raw or instance._state.adding or not issubclass(sender, MetaData):
        return
    if update_fields is not None and "access_tier" not in update_fields:
        return
    # Only a change to public can undo a hide; a bulk import of public rows
    # must not pay for a lookup each.
    if instance.access_tier != "public" or instance.stored_access_tier == "public":
        return
    from .models import RecordHide
    from .services import HIDDEN_TIER

    if RecordHide.objects.filter(
        record_type=sender._meta.model_name,
        record_id=instance.pk,
        restored_at__isnull=True,
    ).exists():
        instance.access_tier = HIDDEN_TIER
