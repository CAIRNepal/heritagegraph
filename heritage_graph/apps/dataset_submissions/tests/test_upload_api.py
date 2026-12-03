"""Dataset submission upload/list/detail/download API and the transition table.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions
"""

import hashlib
import shutil
import tempfile
from pathlib import Path

from apps.dataset_submissions.exceptions import TransitionConflict
from apps.dataset_submissions.models import (
    DatasetSubmission,
    DatasetSubmissionEvent,
)
from apps.dataset_submissions.transitions import transition
from apps.heritage_data import contributor_terms
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

User = get_user_model()
URL = "/api/v1/data/dataset-submissions/"
CC_BY = "https://creativecommons.org/licenses/by/4.0/"
R = "https://cair-nepal.org/heritagegraph/resource"

VALID_TTL = f"""@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix hg: <https://cair-nepal.org/heritagegraph/> .
<{R}/monument/1> a hg:ArchitecturalStructure ;
    rdfs:label "Nyatapola" ;
    rdfs:comment "Five-storey temple" .
<{R}/monument/2> a hg:BuddhistMonument ;
    rdfs:label "Bhairabnath" .
""".encode()  # 5 triples, 2 subjects

BROKEN_TTL = b'<http://a/b> <http://a/c> "unterminated .\n'


@override_settings(CONTRIBUTOR_TERMS_REQUIRED=True)
class DatasetSubmissionApiTests(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        o = override_settings(BUNDLE_STORAGE_ROOT=root)
        o.enable()
        self.addCleanup(o.disable)
        self.root = Path(root)
        self.user = User.objects.create_user(username="up", email="up@example.com", password="pw")
        self.other = User.objects.create_user(username="ot", email="ot@example.com", password="pw")
        self.mod = User.objects.create_user(username="mo", email="mo@example.com", password="pw")
        self.mod.groups.add(Group.objects.create(name="Moderators"))
        for u in (self.user, self.other, self.mod):
            contributor_terms.accept(u)

    def upload(self, data=VALID_TTL, name="data.ttl", **extra):
        body = {
            "title": "Bhaktapur monuments",
            "description": "Inventory",
            "institution": "CAIR-Nepal",
            "licence": CC_BY,
            "contains_sensitive": "false",
            "file": SimpleUploadedFile(name, data),
        }
        body.update(extra)
        return self.client.post(URL, body, format="multipart")

    # --- upload -----------------------------------------------------------

    def test_valid_upload_is_pending_review_with_counts(self):
        self.client.force_authenticate(self.user)
        r = self.upload()
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "PENDING_REVIEW")
        self.assertEqual(r.data["triple_count"], 5)
        self.assertEqual(r.data["subject_count"], 2)
        self.assertTrue(r.data["validation_report"]["parse"]["ok"])
        self.assertEqual(r.data["licence"], CC_BY)

    def test_original_bytes_stored_unchanged_with_hash(self):
        self.client.force_authenticate(self.user)
        r = self.upload()
        sub = DatasetSubmission.objects.get(pk=r.data["id"])
        stored = self.root / "submissions" / str(sub.id) / "original.ttl"
        self.assertEqual(stored.read_bytes(), VALID_TTL)
        self.assertEqual(sub.sha256, hashlib.sha256(VALID_TTL).hexdigest())
        self.assertEqual(r.data["sha256"], sub.sha256)

    def test_events_one_per_status_change(self):
        self.client.force_authenticate(self.user)
        r = self.upload()
        steps = [(e["from_status"], e["to_status"]) for e in r.data["events"]]
        self.assertEqual(steps, [("", "SUBMITTED"), ("SUBMITTED", "PENDING_REVIEW")])

    def test_parse_failure_goes_to_validation_failed(self):
        self.client.force_authenticate(self.user)
        r = self.upload(BROKEN_TTL)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "VALIDATION_FAILED")
        self.assertFalse(r.data["validation_report"]["parse"]["ok"])
        self.assertTrue(r.data["validation_report"]["parse"]["error"])
        self.assertIsNone(r.data["triple_count"])

    def test_non_ttl_extension_400(self):
        self.client.force_authenticate(self.user)
        r = self.upload(name="data.jsonld")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["error"], "invalid_file_type")
        self.assertEqual(DatasetSubmission.objects.count(), 0)

    def test_bad_licence_400(self):
        self.client.force_authenticate(self.user)
        r = self.upload(licence="https://example.org/wtfpl")
        self.assertEqual(r.status_code, 400)

    @override_settings(DATASET_MAX_UPLOAD_BYTES=10)
    def test_oversized_413(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.upload().status_code, 413)

    def test_duplicate_bytes_409(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.upload().status_code, 201)
        r = self.upload()
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"], "duplicate_file")

    def test_duplicate_of_failed_submission_allowed(self):
        self.client.force_authenticate(self.user)
        self.upload(BROKEN_TTL)
        self.assertEqual(self.upload(BROKEN_TTL).status_code, 201)

    def test_terms_required_403(self):
        u = User.objects.create_user(username="nt", email="nt@example.com", password="pw")
        self.client.force_authenticate(u)
        r = self.upload()
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data["code"], "contributor_terms_required")

    def test_anonymous_rejected(self):
        self.assertIn(self.upload().status_code, (401, 403))

    # --- read access --------------------------------------------------------

    def test_list_is_own_only_newest_first(self):
        self.client.force_authenticate(self.user)
        a = self.upload(VALID_TTL).data["id"]
        b = self.upload(BROKEN_TTL).data["id"]
        self.client.force_authenticate(self.other)
        self.upload(VALID_TTL + b"# other\n")
        self.client.force_authenticate(self.user)
        r = self.client.get(URL, {"mine": "true"})
        self.assertEqual([x["id"] for x in r.data["results"]], [b, a])

    def test_other_contributor_gets_403_on_detail_and_download(self):
        self.client.force_authenticate(self.user)
        sid = self.upload().data["id"]
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f"{URL}{sid}/").status_code, 403)
        self.assertEqual(self.client.get(f"{URL}{sid}/download/").status_code, 403)

    def test_owner_and_moderator_can_read_and_download(self):
        self.client.force_authenticate(self.user)
        sid = self.upload().data["id"]
        for u in (self.user, self.mod):
            self.client.force_authenticate(u)
            self.assertEqual(self.client.get(f"{URL}{sid}/").status_code, 200)
            r = self.client.get(f"{URL}{sid}/download/")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r["Content-Type"], "text/turtle")
            self.assertIn("attachment", r["Content-Disposition"])
            self.assertEqual(r.content, VALID_TTL)


class TransitionTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="u", email="u@example.com", password="pw")
        self.mod = User.objects.create_user(username="m", email="m@example.com", password="pw")
        self.sub = DatasetSubmission(
            contributor=self.user,
            title="t",
            institution="i",
            licence=CC_BY,
            sha256="0" * 64,
        )
        transition(self.sub, "SUBMITTED", None, "Uploaded")

    def test_outside_table_conflicts_and_writes_no_event(self):
        with self.assertRaises(TransitionConflict) as cm:
            transition(self.sub, "IMPORTED", None)
        self.assertEqual(cm.exception.http_status, 409)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.status, "SUBMITTED")
        self.assertEqual(self.sub.events.count(), 1)

    def test_stale_instance_cannot_override_current_status(self):
        stale = DatasetSubmission.objects.get(pk=self.sub.pk)
        transition(self.sub, "PENDING_REVIEW", None)
        with self.assertRaises(TransitionConflict):
            transition(stale, "VALIDATION_FAILED", None)

    def test_moderator_transitions_need_actor_and_reject_needs_reason(self):
        transition(self.sub, "PENDING_REVIEW", None)
        with self.assertRaises(TransitionConflict):
            transition(self.sub, "APPROVED", None)
        from apps.dataset_submissions.exceptions import SubmissionValidationError

        with self.assertRaises(SubmissionValidationError):
            transition(self.sub, "REJECTED", self.mod, "  ")
        transition(self.sub, "REJECTED", self.mod, "Out of scope")
        self.assertEqual(self.sub.rejection_reason, "Out of scope")
        self.assertEqual(self.sub.events.count(), 3)

    def test_status_cannot_be_changed_outside_transition(self):
        self.sub.status = "IMPORTED"
        with self.assertRaises(RuntimeError):
            self.sub.save()

    def test_events_are_immutable(self):
        ev = self.sub.events.first()
        ev.note = "tampered"
        with self.assertRaises(RuntimeError):
            ev.save()
        with self.assertRaises(RuntimeError):
            ev.delete()
        with self.assertRaises(RuntimeError):
            DatasetSubmissionEvent.objects.all().update(note="x")
        with self.assertRaises(RuntimeError):
            DatasetSubmissionEvent.objects.all().delete()

    def test_licences_setting(self):
        self.assertEqual(len(settings.DATASET_ALLOWED_LICENCES), 3)
