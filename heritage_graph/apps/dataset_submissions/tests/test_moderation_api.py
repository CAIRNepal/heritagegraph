"""Moderator queue and reject API (ticket #158).

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions
"""

import shutil
import tempfile
from datetime import timedelta

from apps.dataset_submissions.models import DatasetSubmission
from apps.dataset_submissions.transitions import transition
from apps.heritage_data import contributor_terms
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .test_upload_api import BROKEN_TTL, CC_BY, URL, VALID_TTL

User = get_user_model()


@override_settings(CONTRIBUTOR_TERMS_REQUIRED=True)
class ModerationApiTests(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_mod_")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        o = override_settings(BUNDLE_STORAGE_ROOT=root)
        o.enable()
        self.addCleanup(o.disable)
        self.user = User.objects.create_user(username="up", email="up@example.com", password="pw")
        self.mod = User.objects.create_user(username="mo", email="mo@example.com", password="pw")
        self.mod.groups.add(Group.objects.get_or_create(name="Moderators")[0])
        for u in (self.user, self.mod):
            contributor_terms.accept(u)
        self.n = 0

    def upload(self, data=None):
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
        return r.data["id"]

    def reject(self, sid, **body):
        return self.client.post(f"{URL}{sid}/reject/", body, format="json")

    # --- queue ---------------------------------------------------------------

    def test_queue_lists_pending_and_import_failed_oldest_first(self):
        a = self.upload()
        b = self.upload()
        c = self.upload()
        failed = self.upload(BROKEN_TTL)
        sub = DatasetSubmission.objects.get(pk=c)
        transition(sub, "APPROVED", actor=self.mod)
        transition(sub, "IMPORT_FAILED", note="oxigraph down")
        now = timezone.now()
        for sid, age in ((a, 3), (b, 1), (c, 2)):
            DatasetSubmission.objects.filter(pk=sid).update(created_at=now - timedelta(days=age))
        self.client.force_authenticate(self.mod)
        r = self.client.get(f"{URL}queue/")
        self.assertEqual(r.status_code, 200)
        ids = [x["id"] for x in r.data["results"]]
        self.assertEqual(ids, [a, c, b])
        self.assertNotIn(failed, ids)

    def test_queue_and_own_list_can_be_searched(self):
        self.upload()
        second = self.upload()  # "Dataset 2"
        mine = self.client.get(URL, {"search": "dataset 2"}).data
        self.assertEqual([x["id"] for x in mine["results"]], [second])
        waiting = self.client.get(URL, {"status": "PENDING_REVIEW"}).data
        self.assertEqual(waiting["count"], 2)
        self.assertEqual(self.client.get(URL, {"status": "REJECTED"}).data["count"], 0)
        self.client.force_authenticate(self.mod)
        found = self.client.get(f"{URL}queue/", {"search": "dataset 2"}).data
        self.assertEqual([x["id"] for x in found["results"]], [second])

    def test_queue_excludes_other_statuses(self):
        sid = self.upload()
        transition(DatasetSubmission.objects.get(pk=sid), "REJECTED", actor=self.mod, note="no")
        self.client.force_authenticate(self.mod)
        self.assertEqual(self.client.get(f"{URL}queue/").data["results"], [])

    def test_queue_forbidden_for_non_moderators(self):
        self.upload()
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get(f"{URL}queue/").status_code, 403)
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(f"{URL}queue/").status_code, (401, 403))

    # --- moderator read access -------------------------------------------------

    def test_moderator_reads_and_downloads_any_submission(self):
        sid = self.upload(BROKEN_TTL)
        self.client.force_authenticate(self.mod)
        self.assertEqual(self.client.get(f"{URL}{sid}/").status_code, 200)
        r = self.client.get(f"{URL}{sid}/download/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(b"".join(r.streaming_content) if r.streaming else r.content, BROKEN_TTL)

    # --- reject ----------------------------------------------------------------

    def test_reject_moves_to_rejected_with_reason_and_one_event(self):
        sid = self.upload()
        self.client.force_authenticate(self.mod)
        r = self.reject(sid, reason="Missing provenance")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "REJECTED")
        sub = DatasetSubmission.objects.get(pk=sid)
        self.assertEqual(sub.events.count(), 3)  # SUBMITTED, PENDING_REVIEW, REJECTED
        ev = sub.events.order_by("created_at").last()
        self.assertEqual((ev.from_status, ev.to_status), ("PENDING_REVIEW", "REJECTED"))
        self.assertEqual(ev.actor, self.mod)
        self.assertEqual(ev.note, "Missing provenance")
        # contributor can read the reason
        self.client.force_authenticate(self.user)
        d = self.client.get(f"{URL}{sid}/")
        self.assertEqual(d.data["status"], "REJECTED")
        self.assertEqual(d.data["rejection_reason"], "Missing provenance")

    def test_event_actor_is_hidden_from_the_contributor_but_not_from_moderators(self):
        sid = self.upload()
        self.client.force_authenticate(self.mod)
        self.assertEqual(self.reject(sid, reason="Not enough detail").status_code, 200)

        self.client.force_authenticate(self.user)
        events = self.client.get(f"{URL}{sid}/").data["events"]
        self.assertEqual([e["actor"] for e in events], ["System", "System", "Moderator"])
        self.assertNotIn("mo@example.com", str(events))
        self.assertNotIn(self.mod.username, [e["actor"] for e in events])

        self.client.force_authenticate(self.mod)
        events = self.client.get(f"{URL}{sid}/").data["events"]
        self.assertEqual(events[-1]["actor"], self.mod.username)

    def test_reject_without_reason_is_400_and_changes_nothing(self):
        sid = self.upload()
        self.client.force_authenticate(self.mod)
        for body in ({}, {"reason": ""}, {"reason": "   "}):
            self.assertEqual(self.reject(sid, **body).status_code, 400)
        sub = DatasetSubmission.objects.get(pk=sid)
        self.assertEqual(sub.status, "PENDING_REVIEW")
        self.assertEqual(sub.events.count(), 2)

    def test_reject_forbidden_for_non_moderators(self):
        sid = self.upload()
        self.client.force_authenticate(self.user)  # the owner is still not a moderator
        self.assertEqual(self.reject(sid, reason="x").status_code, 403)
        self.assertEqual(DatasetSubmission.objects.get(pk=sid).status, "PENDING_REVIEW")

    def test_reject_from_other_status_is_409(self):
        failed = self.upload(BROKEN_TTL)
        self.client.force_authenticate(self.mod)
        r = self.reject(failed, reason="x")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(DatasetSubmission.objects.get(pk=failed).events.count(), 2)
        sid = self.upload()
        self.client.force_authenticate(self.mod)
        self.assertEqual(self.reject(sid, reason="x").status_code, 200)
        self.assertEqual(self.reject(sid, reason="again").status_code, 409)
