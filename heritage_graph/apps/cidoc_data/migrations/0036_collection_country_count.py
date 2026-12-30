"""Covering indexes for the country count of objects, manuscripts and documents.

As ``0032_catalog_list_indexes`` gives the older large tables: PostgreSQL only,
built ``CONCURRENTLY``, and safe to run again after an interrupted build.
"""

from django.db import migrations, models

TABLES = {
    "heritageobject": "object",
    "manuscript": "manuscript",
    "document": "document",
}


def country_count(short: str) -> models.Index:
    return models.Index(
        fields=["country"],
        include=["id", "status", "access_tier"],
        name=f"cidoc_{short}_country_count",
    )


def create(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    for model_name, short in TABLES.items():
        model = apps.get_model("cidoc_data", model_name)
        index = country_count(short)
        schema_editor.remove_index(model, index, concurrently=True)
        schema_editor.add_index(model, index, concurrently=True)


def drop(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    for model_name, short in TABLES.items():
        model = apps.get_model("cidoc_data", model_name)
        schema_editor.remove_index(model, country_count(short), concurrently=True)


class Migration(migrations.Migration):
    atomic = False

    dependencies = [("cidoc_data", "0035_catalog_facet_values")]

    operations = [migrations.RunPython(create, drop, atomic=False)]
