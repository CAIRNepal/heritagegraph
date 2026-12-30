"""Indexes for the public catalog's name-ordered lists and country counts.

PostgreSQL only: the ordering index is on a regular expression, which on SQLite
is a Python function of Django's connection that an index must not depend on,
and SQLite has no covering ``INCLUDE`` columns.

Built ``CONCURRENTLY`` so records can be written meanwhile, hence
``atomic = False``. A build that was interrupted leaves an invalid index behind,
so each one is dropped first and the migration can simply run again.
"""

from django.db import migrations, models
from django.db.models import Case, IntegerField, Value, When

#: As ``public_catalog_views.NOT_A_LETTER_FIRST``. The planner uses the index
#: only while the list's ORDER BY is this exact expression.
NOT_A_LETTER_FIRST = r"^[ -@\[-`{-~]"

#: model name -> short name used in its indexes. The tables large enough to matter.
TABLES = {
    "architecturalstructure": "structure",
    "location": "location",
    "person": "person",
}


def indexes(short: str) -> list[models.Index]:
    return [
        models.Index(
            Case(
                When(name__regex=NOT_A_LETTER_FIRST, then=Value(1)),
                default=Value(0),
                output_field=IntegerField(),
            ),
            "name",
            "id",
            name=f"cidoc_{short}_name_order",
        ),
        # Holds every column the count per country reads.
        models.Index(
            fields=["country"],
            include=["id", "status", "access_tier"],
            name=f"cidoc_{short}_country_count",
        ),
    ]


def create(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    for model_name, short in TABLES.items():
        model = apps.get_model("cidoc_data", model_name)
        for index in indexes(short):
            schema_editor.remove_index(model, index, concurrently=True)
            schema_editor.add_index(model, index, concurrently=True)


def drop(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    for model_name, short in TABLES.items():
        model = apps.get_model("cidoc_data", model_name)
        for index in indexes(short):
            schema_editor.remove_index(model, index, concurrently=True)


class Migration(migrations.Migration):
    atomic = False

    dependencies = [
        ("cidoc_data", "0031_record_content_language_and_translations"),
    ]

    operations = [migrations.RunPython(create, drop, atomic=False)]
