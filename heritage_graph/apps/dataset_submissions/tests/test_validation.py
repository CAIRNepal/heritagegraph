"""Validation report contents, driven through the upload API.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions
"""

import shutil
import sys
import tempfile
import time
from pathlib import Path
from unittest import mock

from apps.dataset_submissions.exceptions import ValidationTimeout
from apps.dataset_submissions.models import DatasetSubmission
from apps.heritage_data import contributor_terms
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

User = get_user_model()
URL = "/api/v1/data/dataset-submissions/"
CC_BY = "https://creativecommons.org/licenses/by/4.0/"
FIXTURES = Path(__file__).parent / "fixtures"
R = "https://cair-nepal.org/heritagegraph/resource/"
LABEL = "http://www.w3.org/2000/01/rdf-schema#label"


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


@override_settings(CONTRIBUTOR_TERMS_REQUIRED=True)
class ValidationReportTests(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        o = override_settings(BUNDLE_STORAGE_ROOT=root)
        o.enable()
        self.addCleanup(o.disable)
        self.user = User.objects.create_user(username="up", email="up@example.com", password="pw")
        contributor_terms.accept(self.user)
        self.client.force_authenticate(self.user)

    def upload(self, data):
        if isinstance(data, str):
            data = fixture(data)
        r = self.client.post(
            URL,
            {
                "title": "T",
                "description": "D",
                "institution": "I",
                "licence": CC_BY,
                "contains_sensitive": "false",
                "file": SimpleUploadedFile("data.ttl", data),
            },
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def report(self, data):
        sub = self.upload(data)
        return sub["status"], sub["validation_report"]

    # --- passing ----------------------------------------------------------

    def test_valid_file_conforms(self):
        status, rep = self.report("valid.ttl")
        self.assertEqual(status, "PENDING_REVIEW", rep)
        self.assertTrue(rep["conforms"])
        self.assertEqual(rep["shacl"]["violations"], [])
        self.assertEqual(rep["namespace_errors"], [])

    # --- syntax -----------------------------------------------------------

    def test_syntax_error_reports_line_and_message(self):
        status, rep = self.report("syntax_error.ttl")
        self.assertEqual(status, "VALIDATION_FAILED")
        self.assertFalse(rep["parse"]["ok"])
        self.assertEqual(rep["parse"]["line"], 5)
        self.assertIn("string literal", rep["parse"]["error"])
        self.assertNotIn("b'", rep["parse"]["error"])  # no raw bytes dump

    def test_truncated_file_reports_last_line(self):
        _, rep = self.report(b"@prefix a: <http://a/> .\na:b a:c ")
        self.assertFalse(rep["parse"]["ok"])
        self.assertEqual(rep["parse"]["line"], 2)

    def test_invalid_utf8_reports_line(self):
        _, rep = self.report(b"# ok\n# ok\n<http://a/b> <http://a/c> \xff .\n")
        self.assertFalse(rep["parse"]["ok"])
        self.assertEqual(rep["parse"]["line"], 3)

    # --- SHACL ------------------------------------------------------------

    def test_missing_labels_all_listed_with_record_and_property(self):
        status, rep = self.report("missing_label.ttl")
        self.assertEqual(status, "VALIDATION_FAILED")
        found = {(v["focus_node"], v["path"]) for v in rep["shacl"]["violations"]}
        self.assertIn((R + "structure/nameless", LABEL), found)
        self.assertIn((R + "deity/nameless", LABEL), found)
        self.assertNotIn(R + "structure/ok", {f for f, _ in found})
        v = next(v for v in rep["shacl"]["violations"] if v["focus_node"].endswith("deity/nameless"))
        self.assertEqual(v["severity"], "Violation")
        self.assertIn("label", v["message"])
        self.assertEqual(set(v), {"focus_node", "path", "message", "severity", "value"})

    def test_unsupported_class_violates_dataset_profile(self):
        status, rep = self.report("unsupported_class.ttl")
        self.assertEqual(status, "VALIDATION_FAILED")
        self.assertEqual({v["focus_node"] for v in rep["shacl"]["violations"]}, {R + "thing/1"})

    def test_inference_is_off(self):
        # A subclass of a supported class must not be inferred as supported.
        ttl = (
            b"@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n"
            b"@prefix hg: <https://cair-nepal.org/heritagegraph/> .\n"
            b"hg:Sub rdfs:subClassOf hg:Deity .\n"
            b"<" + R.encode() + b"x/1> a hg:Sub ; rdfs:label 'x' .\n"
        )
        status, _ = self.report(ttl)
        self.assertEqual(status, "VALIDATION_FAILED")

    # --- fail closed ------------------------------------------------------

    def _assert_fails_closed(self):
        status, rep = self.report("valid.ttl")
        self.assertEqual(status, "VALIDATION_FAILED")
        self.assertFalse(rep["conforms"])
        self.assertTrue(rep["shacl"]["violations"])
        self.assertIn("could not run", rep["shacl"]["violations"][0]["message"])

    def test_missing_shapes_file_fails_closed(self):
        with override_settings(DATASET_SHAPES_PATH="/nonexistent/shapes.ttl"):
            self._assert_fails_closed()

    def test_missing_profile_file_fails_closed(self):
        with mock.patch(
            "apps.dataset_submissions.validation.PROFILE_SHAPES_PATH",
            Path("/nonexistent/profile.ttl"),
        ):
            self._assert_fails_closed()

    def test_pyshacl_error_fails_closed(self):
        with mock.patch("pyshacl.validate", side_effect=RuntimeError("boom")):
            self._assert_fails_closed()

    def test_pyshacl_not_installed_fails_closed(self):
        with mock.patch.dict(sys.modules, {"pyshacl": None}):
            self._assert_fails_closed()

    # --- namespace --------------------------------------------------------

    def test_out_of_namespace_and_bad_character_subjects(self):
        status, rep = self.report("out_of_namespace.ttl")
        self.assertEqual(status, "VALIDATION_FAILED")
        errs = {e["subject"]: e["message"] for e in rep["namespace_errors"]}
        self.assertEqual(len(errs), 2, errs)
        self.assertIn("namespace", errs["https://example.org/structure/elsewhere"])
        self.assertIn("character", errs[R + "structure/bad^char"])
        self.assertEqual(rep["shacl"]["violations"], [])

    def test_failed_submission_stores_report(self):
        sub = self.upload("missing_label.ttl")
        row = DatasetSubmission.objects.get(pk=sub["id"])
        self.assertEqual(row.status, "VALIDATION_FAILED")
        self.assertEqual(
            row.validation_report["shacl"]["violations"],
            sub["validation_report"]["shacl"]["violations"],
        )


class ValidationDeadlineTests(SimpleTestCase):
    """The time budget also applies between validation steps (not inside pyshacl)."""

    TTL = b"@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n<http://x/a> rdfs:label 'a' .\n"

    @override_settings(DATASET_PARSE_TIMEOUT_SECONDS=0.05)
    def test_step_that_starts_after_the_budget_fails_with_validation_timeout(self):
        from apps.dataset_submissions import validation

        ran = []

        def slow(ctx):
            time.sleep(0.1)

        def later(ctx):
            ran.append("later")

        with mock.patch.object(validation, "STEPS", [validation.parse_step, slow, later]):
            with self.assertRaises(ValidationTimeout):
                validation.validate_turtle(self.TTL)
        self.assertEqual(ran, [])

    @override_settings(DATASET_PARSE_TIMEOUT_SECONDS=30)
    def test_fast_validation_is_unaffected(self):
        from apps.dataset_submissions import validation

        with mock.patch.object(validation, "STEPS", [validation.parse_step, validation.count_step]):
            report = validation.validate_turtle(self.TTL)
        self.assertEqual(report["counts"]["triples"], 1)
