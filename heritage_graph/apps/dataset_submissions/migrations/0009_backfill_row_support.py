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


def _withdrawn_datasets(apps) -> set:
    """Submissions that were unpublished: an approved request, or retired supports."""
    Request = apps.get_model("dataset_submissions", "DatasetWithdrawalRequest")
    Edge = apps.get_model("dataset_submissions", "DatasetAssertionSupport")
    return set(
        Request.objects.filter(status="approved").values_list("submission_id", flat=True)
    ) | set(
        Edge.objects.filter(withdrawn_at__isnull=False).values_list("submission_id", flat=True)
    )


def backfill(apps, schema_editor):
    ContentType = apps.get_model("contenttypes", "ContentType")
    Submission = apps.get_model("dataset_submissions", "DatasetSubmission")
    Created = apps.get_model("dataset_submissions", "DatasetCreatedRow")
    Support = apps.get_model("dataset_submissions", "DatasetRowSupport")
    State = apps.get_model("dataset_submissions", "DatasetRowState")
    namespace = getattr(settings, "DATASET_GRAPH_NAMESPACE", GRAPH_NAMESPACE)

    supports: dict = {}  # (content type id, object id) -> submission ids
    created: dict = {}  # -> the submission that created the row
    for type_id, object_id, submission in Created.objects.values_list(
        "content_type_id", "object_id", "submission_id"
    ).iterator():
        supports.setdefault((type_id, object_id), set()).add(submission)
        created[(type_id, object_id)] = submission

    by_pid = {f"{namespace}{s}": s for s in Submission.objects.values_list("pk", flat=True)}
    statuses: dict = {}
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
                statuses[key] = status

    now = timezone.now()
    gone = _withdrawn_datasets(apps)
    new_supports, new_states = [], []
    for key, submissions in supports.items():
        creator = created.get(key)
        # In draft because its dataset was withdrawn, not because a curator drafted it.
        withdrawn = creator in gone and statuses.get(key) == WITHDRAWN
        new_supports += [
            Support(
                content_type_id=key[0],
                object_id=key[1],
                submission_id=submission,
                withdrawn_at=now if submission in gone else None,
            )
            for submission in submissions
        ]
        new_states.append(
            State(
                content_type_id=key[0],
                object_id=key[1],
                dataset_created=key in created,
                withdrawn_by_id=creator if withdrawn else None,
            )
        )
    Support.objects.bulk_create(new_supports, batch_size=1000, ignore_conflicts=True)
    State.objects.bulk_create(new_states, batch_size=1000, ignore_conflicts=True)


class Migration(migrations.Migration):
    dependencies = [
        ("dataset_submissions", "0008_datasetrowstate_datasetrowsupport"),
        ("cidoc_data", "0037_architecturalstructure_alternate_names_and_more"),
    ]

    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
