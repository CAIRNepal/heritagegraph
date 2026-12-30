"""A partial index on accepted relationship claims.

Built ``CONCURRENTLY`` on PostgreSQL so claims can be written meanwhile, hence
``atomic = False``. An interrupted build leaves an invalid index behind, so it
is dropped first and the migration can simply run again.
"""

from django.db import migrations, models


class AddIndexOnline(migrations.AddIndex):
    """``AddIndex``, concurrently where the database can."""

    def database_forwards(self, app_label, schema_editor, from_state, to_state):
        if schema_editor.connection.vendor != "postgresql":
            return super().database_forwards(
                app_label, schema_editor, from_state, to_state
            )
        model = to_state.apps.get_model(app_label, self.model_name)
        schema_editor.remove_index(model, self.index, concurrently=True)
        schema_editor.add_index(model, self.index, concurrently=True)

    def database_backwards(self, app_label, schema_editor, from_state, to_state):
        if schema_editor.connection.vendor != "postgresql":
            return super().database_backwards(
                app_label, schema_editor, from_state, to_state
            )
        model = from_state.apps.get_model(app_label, self.model_name)
        schema_editor.remove_index(model, self.index, concurrently=True)


class Migration(migrations.Migration):
    atomic = False

    dependencies = [("cidoc_data", "0032_catalog_list_indexes")]

    operations = [
        AddIndexOnline(
            model_name="heritageassertion",
            index=models.Index(
                fields=[
                    "asserted_property",
                    "content_type",
                    "object_id",
                    "object_content_type",
                    "object_object_id",
                    "contributed_by",
                    "id",
                ],
                condition=models.Q(
                    reconciliation_status="accepted",
                    asserted_property__startswith="relationship.",
                ),
                name="cidoc_claim_relationship",
            ),
        ),
    ]
