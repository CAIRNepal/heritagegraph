"""Backfill record visibility for rows that exist before visibility did.

The schema migration adds ``visibility`` with the new-record default (``private``).
This data migration then preserves today's public surface exactly: a row that is
publicly served right now (published or legacy-unset status, public access tier)
becomes explicitly ``public`` and is flagged ``visibility_review_needed`` so a
curator can audit what was public by default. Every other row stays ``private``.

Nothing is deleted or rewritten besides these two columns, and a row is never made
public that the publication policy was not already serving. Reversing is a no-op:
the columns are dropped by reversing 0026, and no other data was touched.
"""

from django.db import migrations
from django.db.models import Q

PUBLISHED = ("accepted", "merged", "published")


def backfill(apps, schema_editor):
    app_config = apps.get_app_config("cidoc_data")
    currently_public = (
        Q(status__in=PUBLISHED) | Q(status__isnull=True) | Q(status="")
    ) & Q(access_tier="public")
    for model in app_config.get_models():
        field_names = {f.name for f in model._meta.concrete_fields}
        if not {"visibility", "visibility_review_needed", "status", "access_tier"} <= field_names:
            continue
        model.objects.filter(currently_public).update(
            visibility="public", visibility_review_needed=True
        )


class Migration(migrations.Migration):
    dependencies = [
        ("cidoc_data", "0026_record_visibility"),
    ]

    operations = [
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]
