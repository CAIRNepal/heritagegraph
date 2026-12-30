"""Supports for rows imported before ``DatasetRowSupport`` existed.

A dataset supports the rows it created and the rows that name it as their source.
``facts`` and ``written`` stay empty: they are read from the stored file when
first needed.
"""

from django.conf import settings
from django.db import migrations
from django.utils import timezone

GRAPH_NAMESPACE = "https://cair-nepal.org/heritagegraph/graph/submission/"
WITHDRAWN = "draft"


def backfill(apps, schema_editor):
    ContentType = apps.get_model("contenttypes", "ContentType")
    Submission = apps.get_model("dataset_submissions", "DatasetSubmission")
    Created = apps.get_model("dataset_submissions", "DatasetCreatedRow")
    Support = apps.get_model("dataset_submissions", "DatasetRowSupport")
    State = apps.get_model("dataset_submissions", "DatasetRowState")
    namespace = getattr(settings, "DATASET_GRAPH_NAMESPACE", GRAPH_NAMESPACE)

    supports = {}  # (content type id, object id) -> submission ids
    created = set()
    for row in Created.objects.all().iterator():
        key = (row.content_type_id, row.object_id)
        supports.setdefault(key, set()).add(row.submission_id)
        created.add(key)

    by_pid = {f"{namespace}{s}": s for s in Submission.objects.values_list("pk", flat=True)}
    sourced = {}  # key -> (the submission the row names, its status)
    for model in apps.get_app_config("cidoc_data").get_models():
        names = {f.name for f in model._meta.concrete_fields}
        if not {"source", "status"} <= names:
            continue
        rows = model.objects.filter(source__pid__startswith=namespace)
        found = list(rows.values_list("pk", "source__pid", "status"))
        if not found:
            continue
        content_type, _ = ContentType.objects.get_or_create(
            app_label="cidoc_data", model=model._meta.model_name
        )
        for pk, pid, status in found:
            if pid in by_pid:
                key = (content_type.pk, str(pk))
                supports.setdefault(key, set()).add(by_pid[pid])
                sourced[key] = (by_pid[pid], status)

    now = timezone.now()
    for key, submissions in supports.items():
        holder, status = sourced.get(key, (None, None))
        # A dataset's own row that is back in draft was withdrawn.
        withdrawn = key in created and status == WITHDRAWN
        for submission in submissions:
            Support.objects.get_or_create(
                content_type_id=key[0],
                object_id=key[1],
                submission_id=submission,
                defaults={"withdrawn_at": now if withdrawn else None},
            )
        State.objects.get_or_create(
            content_type_id=key[0],
            object_id=key[1],
            defaults={
                "dataset_created": key in created,
                "withdrawn_by_id": holder if withdrawn else None,
            },
        )


class Migration(migrations.Migration):
    dependencies = [
        ("dataset_submissions", "0008_datasetrowstate_datasetrowsupport"),
        ("cidoc_data", "0037_architecturalstructure_alternate_names_and_more"),
    ]

    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
