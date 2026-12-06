"""Large uploads are stored as SUBMITTED and validated by ``validate_submissions``.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions
"""

import shutil
import tempfile
from io import StringIO
from pathlib import Path

from apps.dataset_submissions.models import DatasetSubmission, DatasetSubmissionEvent
from apps.dataset_submissions.services import ATTEMPT_NOTE, validate_pending
from apps.dataset_submissions.tests.test_upload_api import (
    BROKEN_TTL,
    CC_BY,
    URL,
    VALID_TTL,
)
from apps.heritage_data import contributor_terms
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

User = get_user_model()


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=True,
    DATASET_BACKGROUND_VALIDATION_MIN_BYTES=1,  # every upload goes to the background
)
class BackgroundValidationTests(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_bg_")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        o = override_settings(BUNDLE_STORAGE_ROOT=root)
        o.enable()
        self.addCleanup(o.disable)
        self.root = Path(root)
        self.user = User.objects.create_user(
            username="up", email="up@example.com", password="pw"
        )
        contributor_terms.accept(self.user)
        self.client.force_authenticate(self.user)

    def upload(self, data=VALID_TTL):
        return self.client.post(
            URL,
            {
                "title": "Bhaktapur monuments",
                "institution": "CAIR-Nepal",
                "licence": CC_BY,
                "contains_sensitive": "false",
                "file": SimpleUploadedFile("data.ttl", data),
            },
            format="multipart",
        )

    def test_large_upload_is_stored_and_answered_before_validation(self):
        r = self.upload()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "SUBMITTED")
        self.assertIsNone(r.data["triple_count"])
        self.assertTrue(list(self.root.rglob("original.ttl")))

    @override_settings(DATASET_BACKGROUND_VALIDATION_MIN_BYTES=10 * 1024 * 1024)
    def test_small_upload_is_still_validated_in_the_request(self):
        r = self.upload()
        self.assertEqual(r.data["status"], "PENDING_REVIEW")

    def test_worker_moves_a_valid_file_to_pending_review(self):
        sub_id = self.upload().data["id"]
        self.assertEqual(validate_pending(), 1)
        sub = DatasetSubmission.objects.get(pk=sub_id)
        self.assertEqual(sub.status, "PENDING_REVIEW")
        self.assertEqual(sub.triple_count, 5)
        self.assertTrue(sub.validation_report["conforms"])

    def test_worker_records_a_parse_failure(self):
        sub_id = self.upload(BROKEN_TTL).data["id"]
        validate_pending()
        sub = DatasetSubmission.objects.get(pk=sub_id)
        self.assertEqual(sub.status, "VALIDATION_FAILED")
        self.assertTrue(sub.validation_report["parse"]["error"])

    @override_settings(DATASET_BACKGROUND_TIMEOUT_SECONDS=-1)
    def test_worker_turns_a_timeout_into_validation_failed_not_an_error(self):
        sub_id = self.upload().data["id"]
        validate_pending()
        sub = DatasetSubmission.objects.get(pk=sub_id)
        self.assertEqual(sub.status, "VALIDATION_FAILED")
        self.assertIn("longer than", sub.validation_report["parse"]["error"])

    @override_settings(DATASET_MAX_TRIPLES=3)
    def test_worker_turns_too_many_triples_into_validation_failed(self):
        sub_id = self.upload().data["id"]
        validate_pending()
        sub = DatasetSubmission.objects.get(pk=sub_id)
        self.assertEqual(sub.status, "VALIDATION_FAILED")
        self.assertIn("more than 3", sub.validation_report["parse"]["error"])

    @override_settings(DATASET_PARSE_TIMEOUT_SECONDS=-1)
    def test_worker_uses_its_own_budget_not_the_request_budget(self):
        sub_id = self.upload().data["id"]
        validate_pending()
        self.assertEqual(
            DatasetSubmission.objects.get(pk=sub_id).status, "PENDING_REVIEW"
        )

    @override_settings(DATASET_BACKGROUND_MAX_ATTEMPTS=2)
    def test_gives_up_on_a_file_that_keeps_killing_the_worker(self):
        sub = DatasetSubmission.objects.get(pk=self.upload().data["id"])
        for _ in range(2):  # two starts that never finished (the process died)
            DatasetSubmissionEvent.objects.create(
                submission=sub,
                from_status="SUBMITTED",
                to_status="SUBMITTED",
                note=ATTEMPT_NOTE,
            )
        validate_pending()
        sub.refresh_from_db()
        self.assertEqual(sub.status, "VALIDATION_FAILED")
        self.assertIn("after 2 attempts", sub.validation_report["parse"]["error"])

    def test_each_start_is_recorded_as_an_event(self):
        sub_id = self.upload().data["id"]
        validate_pending()
        notes = list(
            DatasetSubmissionEvent.objects.filter(submission_id=sub_id).values_list(
                "to_status", "note"
            )
        )
        self.assertEqual(
            notes,
            [
                ("SUBMITTED", "Uploaded; validation queued"),
                ("SUBMITTED", ATTEMPT_NOTE),
                ("PENDING_REVIEW", "Validation passed"),
            ],
        )

    def test_command_runs_one_pass(self):
        sub_id = self.upload().data["id"]
        out = StringIO()
        call_command("validate_submissions", stdout=out)
        self.assertIn("Validated 1 submission", out.getvalue())
        self.assertEqual(
            DatasetSubmission.objects.get(pk=sub_id).status, "PENDING_REVIEW"
        )

    def test_already_validated_submissions_are_left_alone(self):
        self.upload()
        validate_pending()
        self.assertEqual(validate_pending(), 0)
