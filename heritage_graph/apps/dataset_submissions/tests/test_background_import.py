"""Large submissions are imported by ``validate_submissions``, not by the request.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions
"""

import shutil
import tempfile
from io import StringIO
from unittest import mock

from apps.cidoc_data import public_catalog as cat
from apps.dataset_submissions import importer
from apps.dataset_submissions.models import DatasetSubmission
from apps.dataset_submissions.services import (
    import_one,
    import_pending,
    validate_pending,
)
from apps.dataset_submissions.tests.test_catalog_sync_api import SAMPLE
from apps.dataset_submissions.tests.test_upload_api import CC_BY, URL, VALID_TTL
from apps.heritage_data import contributor_terms
from apps.search import indexing
from apps.search.models import SearchDocument, SearchSuggestion
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

User = get_user_model()
COMMAND = "apps.dataset_submissions.management.commands.validate_submissions"

# Above every small fixture, below the padded TTL.
THRESHOLD = 5000


def padded(data: bytes) -> bytes:
    return data + b"#" * THRESHOLD + b"\n"


@override_settings(CONTRIBUTOR_TERMS_REQUIRED=True)
class Base(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_import_")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        o = override_settings(BUNDLE_STORAGE_ROOT=root)
        o.enable()
        self.addCleanup(o.disable)
        self.user = User.objects.create_user(
            username="up", email="up@example.com", password="pw"
        )
        self.moderator = User.objects.create_user(
            username="mo", email="mo@example.com", password="pw"
        )
        self.moderator.groups.add(Group.objects.get_or_create(name="Moderators")[0])
        for user in (self.user, self.moderator):
            contributor_terms.accept(user)
        self.n = 0

    def make_submission(self, data=None):
        self.n += 1
        data = data if data is not None else VALID_TTL + f"# {self.n}\n".encode()
        self.client.force_authenticate(self.user)
        r = self.client.post(
            URL,
            {
                "title": f"Dataset {self.n}",
                "institution": "CAIR-Nepal",
                "licence": CC_BY,
                "file": SimpleUploadedFile("d.ttl", data),
            },
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)
        return DatasetSubmission.objects.get(pk=r.data["id"])

    def post(self, sub, verb="approve"):
        self.client.force_authenticate(self.moderator)
        body = {"acknowledged_existing": True}  # the fixtures share subjects
        return self.client.post(f"{URL}{sub.pk}/{verb}/", body, format="json")


@override_settings(DATASET_BACKGROUND_VALIDATION_MIN_BYTES=THRESHOLD)
class BackgroundImportTests(Base):
    def large(self, data=VALID_TTL):
        sub = self.make_submission(padded(data))
        validate_pending()
        sub.refresh_from_db()
        self.assertEqual(sub.status, "PENDING_REVIEW", sub.validation_report)
        return sub

    def status(self, sub):
        return DatasetSubmission.objects.get(pk=sub.pk).status

    def last_note(self, sub):
        return sub.events.order_by("-created_at").first().note

    def attempts(self, sub):
        return sub.events.filter(note=importer.IMPORT_ATTEMPT_NOTE).count()

    def test_large_approve_returns_without_importing(self):
        sub = self.large()
        with mock.patch.object(importer, "import_submission") as imported:
            r = self.post(sub)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "APPROVED")
        imported.assert_not_called()

    def test_worker_imports_it(self):
        sub = self.large()
        self.post(sub)
        approved_at = sub.events.get(to_status="APPROVED").created_at
        out = StringIO()
        # It closes stale connections, which would end the test's transaction.
        with mock.patch(f"{COMMAND}.close_old_connections"):
            call_command("validate_submissions", stdout=out)
        self.assertEqual(self.status(sub), "IMPORTED")
        self.assertIn("Imported 1 submission(s).", out.getvalue())
        self.assertEqual(self.attempts(sub), 1)
        # Provenance still carries the approval time, not the attempt's.
        self.assertEqual(importer._approval_time(sub), approved_at)
        self.assertEqual(import_pending(), 0)

    def test_small_approve_still_imports_in_the_request(self):
        sub = self.make_submission()
        r = self.post(sub)
        self.assertEqual(r.data["status"], "IMPORTED")
        self.assertEqual(self.attempts(sub), 0)

    def test_worker_leaves_a_small_approved_submission_alone(self):
        sub = self.make_submission()
        with mock.patch.object(importer, "import_locked"):  # the request "is importing"
            self.post(sub)
        self.assertEqual(self.status(sub), "APPROVED")
        self.assertEqual(import_pending(), 0)
        self.assertEqual(self.status(sub), "APPROVED")

    def test_oldest_is_imported_first(self):
        first = self.large()
        second = self.large(VALID_TTL + b"# second\n")
        self.post(second)
        self.post(first)
        self.assertEqual(import_pending(limit=1), 1)
        self.assertEqual(self.status(first), "IMPORTED")
        self.assertEqual(self.status(second), "APPROVED")

    def test_an_imported_submission_is_not_imported_again(self):
        sub = self.make_submission()
        self.post(sub)
        with mock.patch.object(importer, "import_submission") as imported:
            self.assertIsNone(importer.import_locked(sub.pk))
            self.assertIsNone(import_one(sub.pk))
        imported.assert_not_called()

    def test_a_failing_import_ends_in_import_failed_and_can_be_retried(self):
        sub = self.large()
        self.post(sub)
        with mock.patch.object(
            importer, "load_original", side_effect=RuntimeError("boom")
        ):
            self.assertEqual(import_pending(), 1)
        self.assertEqual(self.status(sub), "IMPORT_FAILED")
        self.assertIn("boom", self.last_note(sub))

        r = self.post(sub, "retry-import")
        self.assertEqual(r.data["status"], "APPROVED")
        import_pending()
        self.assertEqual(self.status(sub), "IMPORTED")

    def test_retry_of_a_queued_large_import_does_not_run_it(self):
        sub = self.large()
        self.post(sub)
        with mock.patch.object(importer, "import_submission") as imported:
            r = self.post(sub, "retry-import")
        self.assertEqual(r.data["status"], "APPROVED")
        imported.assert_not_called()

    @override_settings(DATASET_BACKGROUND_MAX_ATTEMPTS=2)
    def test_attempts_are_bounded(self):
        sub = self.large()
        self.post(sub)
        # Dies without reaching a new status, as an out-of-memory kill would.
        with mock.patch.object(
            importer, "import_locked", side_effect=MemoryError
        ) as run:
            for _ in range(4):
                import_pending()
        self.assertEqual(run.call_count, 2)
        self.assertEqual(self.attempts(sub), 2)
        self.assertEqual(self.status(sub), "IMPORT_FAILED")
        self.assertIn("after 2 attempts", self.last_note(sub))

        # A retry starts a new count.
        later = timezone.now() + timezone.timedelta(seconds=1)
        with mock.patch("django.utils.timezone.now", return_value=later):
            self.post(sub, "retry-import")
            import_pending()
        self.assertEqual(self.status(sub), "IMPORTED")

    def test_attempts_are_not_listed_as_activity(self):
        sub = self.large()
        self.post(sub)
        import_pending()
        r = self.client.get("/api/v1/data/dataset-submissions/activity/?type=accepted")
        rows = r.data["results"] if isinstance(r.data, dict) else r.data
        self.assertEqual(len(rows), 2, rows)  # approved, imported


class BatchedSearchIndexTests(Base):
    """The batched index writes the same rows as one ``index_record`` per record."""

    @staticmethod
    def index_rows():
        skip = {"id", "created_at", "updated_at"}
        return [
            sorted(
                (
                    {k: v for k, v in row.items() if k not in skip}
                    for row in model.objects.values()
                ),
                key=repr,
            )
            for model in (SearchDocument, SearchSuggestion)
        ]

    def test_batched_index_matches_per_record_index(self):
        sub = self.make_submission(SAMPLE)
        with self.captureOnCommitCallbacks(execute=True):
            r = self.post(sub)
        self.assertEqual(r.data["status"], "IMPORTED", r.data)
        batched = self.index_rows()
        self.assertTrue(batched[0])

        SearchDocument.objects.all().delete()
        SearchSuggestion.objects.all().delete()
        for kind in cat.KINDS:
            for obj in kind.model.objects.all():
                indexing.index_record(kind, obj)
        self.assertEqual(batched, self.index_rows())
