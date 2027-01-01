"""The only way to write the admin action log."""

from django.db import transaction

from .models import AdminAction


def record(
    actor,
    action,
    category,
    target_type,
    target_id,
    *,
    label="",
    reason="",
    details=None,
):
    """Append one entry. Must run inside the transaction of the change it records."""
    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError(
            "The action log must be written inside the change's transaction."
        )
    return AdminAction.objects.create(
        actor_id=actor.pk if actor is not None and actor.is_authenticated else None,
        action=action,
        category=category,
        target_type=target_type,
        target_id=str(target_id),
        target_label="" if target_type == "user" else str(label)[:255],
        reason=reason,
        details=details or {},
    )
