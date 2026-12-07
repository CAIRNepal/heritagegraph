from django.db import migrations, models


class Migration(migrations.Migration):
    """A removed source keeps its row and says so, instead of vanishing from citations."""

    dependencies = [
        ("cidoc_data", "0027_datasource_license_iri"),
    ]

    operations = [
        migrations.AddField(
            model_name="datasource",
            name="removed_at",
            field=models.DateTimeField(
                blank=True,
                help_text="Set when the source was taken down. Leave blank for a live source.",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="datasource",
            name="removal_reason",
            field=models.TextField(
                blank=True,
                help_text="Why it was removed (shown publicly next to the preserved citation).",
            ),
        ),
    ]
