"""Keep the dataset support table in step with assertion decisions."""

from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.cidoc_data.models import HeritageAssertion

from .models import DatasetAssertionSupport


@receiver(post_save, sender=HeritageAssertion)
def forget_retirement_once_accepted(sender, instance, **kwargs) -> None:
    """A link accepted again is no longer one a withdrawal retired."""
    if instance.reconciliation_status == "accepted":
        DatasetAssertionSupport.objects.filter(
            assertion=instance, retired_assertion=True
        ).update(retired_assertion=False)
