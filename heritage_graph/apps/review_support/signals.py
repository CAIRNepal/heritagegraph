"""Tell followers when a contradiction or flag is added to an accepted record."""

import logging

from apps.heritage_data.models import ReviewFlag
from django.db import DatabaseError, transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)


@receiver(post_save, sender=ReviewFlag, dispatch_uid="review_support_flag_alert")
def alert_followers(sender, instance, created, raw=False, **kwargs):
    if not created or raw:
        return
    from .services.alerts import deliver

    try:
        # A savepoint: a failed alert must never stop the flag being raised.
        with transaction.atomic():
            deliver(instance)
    except DatabaseError:
        logger.exception("Evidence alerts for flag %s were not delivered", instance.pk)
