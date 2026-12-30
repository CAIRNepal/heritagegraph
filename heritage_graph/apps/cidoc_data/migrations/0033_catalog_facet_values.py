"""Explore filter values of the collection kinds, and their name-order indexes.

The name-order index is PostgreSQL only, like the one the large older tables
have: it is on the expression the public list orders by.
"""

import uuid

from django.db import migrations, models
from django.db.models import Case, IntegerField, Value, When

#: As ``public_catalog_views.NOT_A_LETTER_FIRST``.
NOT_A_LETTER_FIRST = r"^[ -@\[-`{-~]"

TABLES = {
    "heritageobject": "object",
    "manuscript": "manuscript",
    "document": "document",
}


def name_order(short: str) -> models.Index:
    return models.Index(
        Case(
            When(name__regex=NOT_A_LETTER_FIRST, then=Value(1)),
            default=Value(0),
            output_field=IntegerField(),
        ),
        "name",
        "id",
        name=f"cidoc_{short}_name_order",
    )


def create(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        for model_name, short in TABLES.items():
            schema_editor.add_index(
                apps.get_model("cidoc_data", model_name), name_order(short)
            )


def drop(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        for model_name, short in TABLES.items():
            schema_editor.remove_index(
                apps.get_model("cidoc_data", model_name), name_order(short)
            )


class Migration(migrations.Migration):
    dependencies = [("cidoc_data", "0032_nepal_collection_records")]

    operations = [
        migrations.CreateModel(
            name="CatalogFacetValue",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("kind", models.CharField(max_length=16)),
                ("object_id", models.PositiveBigIntegerField()),
                ("facet", models.CharField(max_length=32)),
                ("value", models.CharField(max_length=255)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "cidoc_catalog_facet_value",
                "ordering": ["kind", "facet", "value", "object_id"],
                "indexes": [
                    models.Index(
                        fields=["kind", "object_id"], name="cidoc_facet_record"
                    )
                ],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("kind", "facet", "value", "object_id"),
                        name="cidoc_facet_value_unique",
                    )
                ],
            },
        ),
        migrations.RunPython(create, drop),
    ]
