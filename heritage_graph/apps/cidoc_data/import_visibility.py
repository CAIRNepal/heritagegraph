"""Visibility for records that data-import pipelines intend to publish.

New records default to ``private``, so an import that produces curated public data
must say so explicitly: pass ``visibility=PUBLIC_VISIBILITY`` when creating a row.
That never bypasses publication: a record still needs a published status and a
public access tier to be served (see ``publication_policy``).

On re-import of an existing row the pipeline must not undo a human decision. A
curator may have made a record restricted or private (for example because it is
culturally sensitive), so :func:`publish_imported_row` only makes a row public when
no human has ever set its visibility.
"""

from __future__ import annotations

from apps.cidoc_data.models import VISIBILITY_PUBLIC, VisibilityAuditEvent

PUBLIC_VISIBILITY = VISIBILITY_PUBLIC


def publish_imported_row(obj, source_label: str) -> bool:
    """Make an existing imported row public unless a human decided otherwise.

    Returns True when the row's visibility was changed (and an audit event with
    no human actor was written). Saves only the ``visibility`` column.
    """
    if obj.visibility == PUBLIC_VISIBILITY:
        return False
    human_decision = VisibilityAuditEvent.objects.filter(
        model_label=obj._meta.label,
        object_id=str(obj.pk),
        actor__isnull=False,
    ).exists()
    if human_decision:
        return False
    old = obj.visibility
    obj.visibility = PUBLIC_VISIBILITY
    obj.save(update_fields=["visibility"])
    VisibilityAuditEvent.objects.create(
        model_label=obj._meta.label,
        object_id=str(obj.pk),
        old_visibility=old,
        new_visibility=PUBLIC_VISIBILITY,
        actor=None,
        actor_label=source_label,
        reason="import pipeline publishes curated data",
    )
    return True
