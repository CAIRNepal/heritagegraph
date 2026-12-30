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

    # --- check before uploading -------------------------------------------

    def test_rules_and_validate_store_nothing(self):
        self.assertEqual(self.client.get(f"{URL}rules/").status_code, 200)  # published
        self.assertEqual(self.client.post(f"{URL}validate/").status_code, 401)
        self.client.force_authenticate(self.user)
        rules = self.client.get(f"{URL}rules/")
        self.assertEqual(rules.status_code, 200)
        self.assertIn(b"sh:", self.client.get(f"{URL}shapes/").content)
        self.assertEqual(rules.data["resource_ns"], f"{R}/")
        self.assertIn("monument", rules.data["classes"].values())
        # Older command line tools take every entry of "classes" as a record of
        # its own, and would publish the places they used to fold into one.
        place = "http://www.cidoc-crm.org/cidoc-crm/E53_Place"
        self.assertNotIn(place, rules.data["classes"])
        self.assertEqual(rules.data["place_classes"], {place: "location"})
        report = self.client.post(
            f"{URL}validate/",
            {"file": SimpleUploadedFile("data.ttl", BROKEN_TTL)},
            format="multipart",
        )
        self.assertEqual(report.status_code, 200)
        self.assertFalse(report.data["conforms"])
        self.assertEqual(DatasetSubmission.objects.count(), 0)

    def test_attachments_are_private_and_typed(self):
        self.client.force_authenticate(self.user)
        refused = self.upload(evidence=SimpleUploadedFile("e.exe", b"x"))
        self.assertEqual(refused.status_code, 400)
        created = self.upload(review_summary=SimpleUploadedFile("summary.md", b"checked"))
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data["attachments"][0]["name"], "review_summary")
        self.assertNotIn("storage_key", str(created.data["attachments"]))
        url = f"{URL}{created.data['id']}/attachments/review_summary/"
        self.assertEqual(self.client.get(url).content, b"checked")
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(url).status_code, 403)
        self.client.force_authenticate(self.mod)
        self.assertEqual(self.client.get(url).status_code, 200)

    def test_w3id_addresses_are_accepted_and_stored_as_ours(self):
        self.client.force_authenticate(self.user)
        data = VALID_TTL.replace(
            b"https://cair-nepal.org/heritagegraph/", b"https://w3id.org/heritagegraph/"
        )
        created = self.upload(data)
        self.assertEqual(created.data["status"], "PENDING_REVIEW", created.data)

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

    @override_settings(DATASET_MAX_UPLOAD_BYTES=2 * 1024 * 1024)
    def test_oversized_413_states_limit(self):
        self.client.force_authenticate(self.user)
        r = self.upload(b"#" * (2 * 1024 * 1024 + 1))
        self.assertEqual(r.status_code, 413)
        self.assertEqual(r.data["error"], "file_too_large")
        self.assertIn("2 MB", r.data["details"]["message"])
        self.assertEqual(r.data["details"]["limit_bytes"], 2 * 1024 * 1024)
        self.assertEqual(DatasetSubmission.objects.count(), 0)

    @override_settings(DATASET_MAX_TRIPLES=3)
    def test_triple_cap_refused_and_nothing_stored(self):
        self.client.force_authenticate(self.user)
        r = self.upload()  # 4 triples
        self.assertEqual(r.status_code, 400, r.data)
        self.assertEqual(r.data["error"], "too_many_triples")
        self.assertEqual(r.data["details"]["limit"], 3)
        self.assertEqual(DatasetSubmission.objects.count(), 0)
        self.assertEqual(list(self.root.rglob("original.ttl")), [])

    @override_settings(DATASET_MAX_TRIPLES=5)
    def test_triples_at_cap_accepted(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.upload().status_code, 201)

    @override_settings(DATASET_PARSE_TIMEOUT_SECONDS=-1)
    def test_time_limit_refused_and_nothing_stored(self):
        self.client.force_authenticate(self.user)
        r = self.upload()
        self.assertEqual(r.status_code, 400, r.data)
        self.assertEqual(r.data["error"], "validation_timeout")
        self.assertEqual(DatasetSubmission.objects.count(), 0)
        self.assertEqual(list(self.root.rglob("original.ttl")), [])

    def _assert_not_turtle(self, data, name="data.ttl"):
        self.client.force_authenticate(self.user)
        r = self.upload(data, name=name)
        self.assertEqual(r.status_code, 400, r.data)
        self.assertEqual(r.data["error"], "not_turtle")
        self.assertEqual(DatasetSubmission.objects.count(), 0)
        return r

    def test_jsonld_object_renamed_ttl_refused(self):
        self._assert_not_turtle(b'{"@context": "https://example.org/ctx", "@id": "x"}')

    def test_jsonld_array_renamed_ttl_refused(self):
        self._assert_not_turtle(b'  \n[{"@id": "http://a/b"}]')

    def test_rdfxml_refused(self):
        self._assert_not_turtle(b'<?xml version="1.0"?><rdf:RDF xmlns:rdf="x"></rdf:RDF>')
        self._assert_not_turtle(b'<rdf:RDF xmlns:rdf="x"></rdf:RDF>')

    def test_nquads_refused(self):
        self._assert_not_turtle(b"<http://a/s> <http://a/p> <http://a/o> <http://a/g> .\n")

    def test_trig_refused(self):
        self._assert_not_turtle(b"<http://a/g> { <http://a/s> <http://a/p> <http://a/o> . }\n")

    def test_utf8_bom_turtle_still_accepted(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.upload(b"\xef\xbb\xbf" + VALID_TTL).status_code, 201)

    def test_turtle_blank_node_start_is_not_mistaken_for_json(self):
        self.client.force_authenticate(self.user)
        ttl = f"[ <https://example.org/p> <{R}/monument/9> ] <https://example.org/q> 1 .".encode()
        self.assertEqual(self.upload(ttl).status_code, 201)

    def test_parsing_never_fetches_remote_content(self):
        from unittest import mock

        self.client.force_authenticate(self.user)
        ttl = (
            b"@base <http://remote.invalid/> .\n"
            b"<a> <http://www.w3.org/2002/07/owl#imports> <http://remote.invalid/onto> .\n"
        )
        with mock.patch("urllib.request.urlopen", side_effect=AssertionError("network")) as m:
            self.assertEqual(self.upload(ttl).status_code, 201)
            r = self.upload(b'{"@context": "http://remote.invalid/ctx", "@id": "x"}')
            self.assertEqual(r.data["error"], "not_turtle")
        m.assert_not_called()

    def test_duplicate_while_pending_or_imported_409_and_after_reject_allowed(self):
        self.client.force_authenticate(self.user)
        first = DatasetSubmission.objects.get(pk=self.upload().data["id"])
        self.assertEqual(self.upload().status_code, 409)
        DatasetSubmission.objects.filter(pk=first.pk).update(status="IMPORTED")
        self.assertEqual(self.upload().status_code, 409)
        DatasetSubmission.objects.filter(pk=first.pk).update(status="REJECTED")
        self.assertEqual(self.upload().status_code, 201)

    def test_upload_is_throttled_per_user(self):
        from unittest import mock

        from apps.dataset_submissions.throttles import DatasetUploadThrottle

        rates = dict(DatasetUploadThrottle.THROTTLE_RATES, dataset_upload="2/day")
        with mock.patch.object(DatasetUploadThrottle, "THROTTLE_RATES", rates):
            self.client.force_authenticate(self.user)
            for _ in range(2):
                self.assertNotEqual(self.upload(BROKEN_TTL).status_code, 429)
            self.assertEqual(self.upload(BROKEN_TTL).status_code, 429)
            self.client.force_authenticate(self.other)
            self.assertEqual(self.upload(BROKEN_TTL).status_code, 201)

    def test_duplicate_bytes_409(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.upload().status_code, 201)
        r = self.upload()
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"], "duplicate_file")

    def test_database_refuses_a_second_live_row_for_the_same_bytes(self):
        from django.db import IntegrityError, transaction

        self.client.force_authenticate(self.user)
        first = DatasetSubmission.objects.get(pk=self.upload().data["id"])

        def clone(status):
            return DatasetSubmission.objects.create(
                contributor=self.user, title="t", institution="i", licence=CC_BY,
                sha256=first.sha256, status=status,
            )

        for live in ("SUBMITTED", "PENDING_REVIEW", "APPROVED", "IMPORTED", "IMPORT_FAILED"):
            with self.assertRaises(IntegrityError), transaction.atomic():
                clone(live)
        # Terminal statuses never conflict, however many there are.
        clone("REJECTED")
        clone("VALIDATION_FAILED")
        clone("REJECTED")
        # Moving the live row into a terminal status frees the bytes.
        transition(first, "REJECTED", actor=self.mod, note="no")
        clone("PENDING_REVIEW")

    def test_upload_race_past_the_duplicate_check_is_still_a_409(self):
        from unittest import mock

        self.client.force_authenticate(self.user)
        self.assertEqual(self.upload().status_code, 201)
        # Both requests passed the check-then-insert check; the constraint decides.
        with mock.patch("apps.dataset_submissions.services._is_duplicate", return_value=False):
            r = self.upload()
        self.assertEqual(r.status_code, 409, r.data)
        self.assertEqual(r.data["error"], "duplicate_file")
        self.assertEqual(DatasetSubmission.objects.count(), 1)

    def test_resubmission_after_rejection_is_allowed(self):
        self.client.force_authenticate(self.user)
        first = DatasetSubmission.objects.get(pk=self.upload().data["id"])
        transition(first, "REJECTED", actor=self.mod, note="fix it")
        r = self.upload(resubmission_of=str(first.pk))
        self.assertEqual(r.status_code, 201, r.data)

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
        self.assertEqual(len(settings.DATASET_ALLOWED_LICENCES), 6)


@override_settings(CONTRIBUTOR_TERMS_REQUIRED=True)
class ResubmissionApiTests(APITestCase):
    """`resubmission_of` links a corrected upload to a failed or rejected one."""

    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        o = override_settings(BUNDLE_STORAGE_ROOT=root)
        o.enable()
        self.addCleanup(o.disable)
        self.user = User.objects.create_user(username="up", email="up@example.com", password="pw")
        self.other = User.objects.create_user(username="ot", email="ot@example.com", password="pw")
        for u in (self.user, self.other):
            contributor_terms.accept(u)

    def upload(self, data=VALID_TTL, **extra):
        body = {
            "title": "Corrected",
            "institution": "CAIR-Nepal",
            "licence": CC_BY,
            "file": SimpleUploadedFile("data.ttl", data),
        }
        body.update(extra)
        return self.client.post(URL, body, format="multipart")

    def failed(self, user=None):
        self.client.force_authenticate(user or self.user)
        return self.upload(BROKEN_TTL).data["id"]

    def test_resubmission_of_failed_sets_link(self):
        old = self.failed()
        r = self.upload(resubmission_of=old)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(str(r.data["resubmission_of"]), old)
        self.assertEqual(r.data["status"], "PENDING_REVIEW")

    def test_resubmission_of_rejected_allowed(self):
        self.client.force_authenticate(self.user)
        old = self.upload().data["id"]
        sub = DatasetSubmission.objects.get(pk=old)
        transition(sub, "REJECTED", actor=self.other, note="Out of scope")
        r = self.upload(resubmission_of=old)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(str(r.data["resubmission_of"]), old)

    def test_plain_upload_has_no_link(self):
        self.client.force_authenticate(self.user)
        self.assertIsNone(self.upload().data["resubmission_of"])

    def test_resubmission_of_pending_review_is_409(self):
        self.client.force_authenticate(self.user)
        ok = self.upload().data["id"]
        r = self.upload(BROKEN_TTL, resubmission_of=ok)
        self.assertEqual(r.status_code, 409, r.data)
        self.assertEqual(DatasetSubmission.objects.count(), 1)

    def test_resubmission_of_someone_elses_is_403(self):
        old = self.failed(self.other)
        self.client.force_authenticate(self.user)
        r = self.upload(resubmission_of=old)
        self.assertEqual(r.status_code, 403, r.data)
        self.assertEqual(DatasetSubmission.objects.count(), 1)

    def test_resubmission_of_unknown_id_is_400(self):
        self.client.force_authenticate(self.user)
        r = self.upload(resubmission_of="00000000-0000-0000-0000-000000000000")
        self.assertEqual(r.status_code, 400, r.data)

    def test_resubmission_of_malformed_id_is_400(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.upload(resubmission_of="nope").status_code, 400)
