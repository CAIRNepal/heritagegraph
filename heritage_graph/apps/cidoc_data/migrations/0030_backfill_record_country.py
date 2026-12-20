"""Existing records were all ingested from Nepal; label them so."""

from django.db import migrations


def backfill_nepal(apps, schema_editor):
    for model in apps.get_app_config("cidoc_data").get_models():
        if any(f.name == "country" for f in model._meta.get_fields()):
            model._default_manager.filter(country="").update(country="NP")


class Migration(migrations.Migration):
    dependencies = [("cidoc_data", "0029_record_country")]
    operations = [migrations.RunPython(backfill_nepal, migrations.RunPython.noop)]
