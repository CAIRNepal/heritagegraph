"""Contribution bundle upload/download API and retention command.

Run:
    cd heritage_graph
    python manage.py test apps.heritage_data.tests.test_bundle_upload_api
"""

import io
import shutil
import tempfile
from datetime import timedelta
from pathlib import Path
from unittest import mock

from apps.heritage_data import contributor_terms
from apps.heritage_data.authentication import (
    GoogleTokenAuthentication,
    SafeJWTAuthentication,
)
from apps.heritage_data.models import ContributionBundle, Project
from apps.heritage_data.views import ProjectViewSet
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .bundle_helpers import make_bundle, make_zip

User = get_user_model()
UPLOAD = "/api/v1/data/projects/bundle-upload/"
CONFIRM = {
    "confirm_rights": "true",
    "confirm_reviewed": "true",
    "confirm_sensitivity": "true",
}


def _files(bundle):
    return [SimpleUploadedFile(n, d) for n, d in bundle.items()]


# Production authenticator order: its first class sends WWW-Authenticate, so
# anonymous callers get 401 (the dev chain starts with a header auth that
# makes DRF answer 403).
PROD_AUTH = [GoogleTokenAuthentication, SafeJWTAuthentication]


@override_settings(CONTRIBUTOR_TERMS_REQUIRED=True)
class BundleApiTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.root = tempfile.mkdtemp(prefix="hg_bundles_")
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        override = override_settings(BUNDLE_STORAGE_ROOT=self.root)
        override.enable()
        self.addCleanup(override.disable)
        self.user = User.objects.create_user(
            username="up", email="up@example.com", password="pw"
        )
        self.other = User.objects.create_user(
            username="ot", email="ot@example.com", password="pw"
        )
        self.staff = User.objects.create_user(
            username="st", email="st@example.com", password="pw", is_staff=True
        )
        for u in (self.user, self.other, self.staff):
            contributor_terms.accept(u)

    def post(self, bundle=None, extra=None, as_zip=False):
        bundle = bundle if bundle is not None else make_bundle()
        data = dict(CONFIRM)
        data.update(extra or {})
        if as_zip:
            data["files"] = SimpleUploadedFile("bundle.zip", make_zip(bundle))
        else:
            data["files"] = _files(bundle)
        return self.client.post(UPLOAD, data, format="multipart")

    def test_anonymous_401(self):
        with mock.patch.object(ProjectViewSet, "authentication_classes", PROD_AUTH):
            self.assertEqual(self.post().status_code, 401)

    def test_no_terms_consent_403(self):
        u = User.objects.create_user(
            username="nt", email="nt@example.com", password="pw"
        )
        self.client.force_authenticate(u)
        r = self.post()
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data["code"], "contributor_terms_required")

    def test_missing_confirmations_400(self):
        self.client.force_authenticate(self.user)
        data = {"confirm_rights": "true", "files": _files(make_bundle())}
        r = self.client.post(UPLOAD, data, format="multipart")
        self.assertEqual(r.status_code, 400)
        codes = {e["code"] for e in r.data["errors"]}
        self.assertEqual(codes, {"confirmation_required"})
        self.assertEqual(len(r.data["errors"]), 2)
        self.assertEqual(Project.objects.count(), 0)

    def test_valid_upload_creates_private_in_review_project(self):
        self.client.force_authenticate(self.user)
        r = self.post(extra={"title": "My temple", "license": "CC0-1.0"})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "in_review")
        self.assertEqual(r.data["bundle_id"], "bundle-1")
        self.assertEqual(r.data["summary"]["quad_count"], 1)
        project = Project.objects.get(pk=r.data["project_id"])
        self.assertEqual(project.state, Project.STATE_IN_REVIEW)
        self.assertEqual(project.visibility, Project.VISIBILITY_PRIVATE)
        self.assertEqual(project.owner, self.user)
        self.assertEqual(project.title, "My temple")
        self.assertEqual(project.license, "CC0-1.0")
        self.assertIsNotNone(project.submitted_at)
        cb = project.contribution_bundle
        self.assertEqual(cb.uploader, self.user)
        self.assertEqual(len(cb.sha256), 64)
        self.assertEqual(cb.confirmations["confirm_rights"], True)

    def test_zip_upload(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.post(as_zip=True).status_code, 201)

    def test_default_license_and_title(self):
        self.client.force_authenticate(self.user)
        r = self.post()
        self.assertEqual(Project.objects.get().license, Project.LICENSE_CC_BY)
        self.assertEqual(r.status_code, 201)

    def test_bad_license_400(self):
        self.client.force_authenticate(self.user)
        r = self.post(extra={"license": "WTFPL"})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["errors"][0]["code"], "invalid_license")

    def test_invalid_bundle_lists_all_errors(self):
        self.client.force_authenticate(self.user)
        bundle = make_bundle(extra={"evil.sh": b"x"})
        bundle["provenance.ttl"] = b"changed"
        r = self.post(bundle)
        self.assertEqual(r.status_code, 400)
        codes = {e["code"] for e in r.data["errors"]}
        self.assertTrue({"unexpected_file", "checksum_mismatch"} <= codes)
        self.assertEqual(Project.objects.count(), 0)

    def test_no_files_400(self):
        self.client.force_authenticate(self.user)
        r = self.client.post(UPLOAD, dict(CONFIRM), format="multipart")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["errors"][0]["code"], "empty_bundle")

    def test_upload_size_cap(self):
        self.client.force_authenticate(self.user)
        with override_settings(BUNDLE_MAX_UPLOAD_BYTES=10):
            r = self.post()
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["errors"][0]["code"], "too_large")

    def test_duplicate_bundle_id_409(self):
        self.client.force_authenticate(self.user)
        first = self.post()
        other = make_bundle(nq=None, extra={"provenance.ttl": b"# different\n"})
        r = self.post(other)
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["existing_project_id"], first.data["project_id"])

    def test_duplicate_conflict_hides_other_users_project_id(self):
        self.client.force_authenticate(self.user)
        self.post()
        self.client.force_authenticate(self.other)
        r = self.post()
        self.assertEqual(r.status_code, 409)
        self.assertNotIn("existing_project_id", r.data)

    def test_duplicate_sha256_409(self):
        self.client.force_authenticate(self.user)
        self.post()
        r = self.post()
        self.assertEqual(r.status_code, 409)
        self.assertIn("detail", r.data)

    def test_stored_outside_media_and_public_paths(self):
        self.client.force_authenticate(self.user)
        self.post()
        cb = ContributionBundle.objects.get()
        stored = Path(self.root, cb.archive_path).resolve()
        self.assertTrue(stored.is_file())
        for public in (settings.MEDIA_ROOT, settings.STATIC_ROOT):
            self.assertFalse(stored.is_relative_to(Path(public).resolve()))
        self.assertFalse(
            Path(self.root)
            .resolve()
            .is_relative_to(Path(settings.MEDIA_ROOT).resolve())
        )

    def test_download_uploader_and_reviewer(self):
        self.client.force_authenticate(self.user)
        slug = Project.objects.get(pk=self.post().data["project_id"]).slug
        url = f"/api/v1/data/projects/{slug}/bundle/"
        for who in (self.user, self.staff):
            self.client.force_authenticate(who)
            r = self.client.get(url)
            self.assertEqual(r.status_code, 200)
            self.assertIn("private", r["Cache-Control"])
            body = b"".join(r.streaming_content)
            self.assertTrue(body.startswith(b"PK"))
            self.assertIn("attachment", r["Content-Disposition"])

    def test_download_other_user_404_and_anonymous_401(self):
        self.client.force_authenticate(self.user)
        slug = Project.objects.get(pk=self.post().data["project_id"]).slug
        url = f"/api/v1/data/projects/{slug}/bundle/"
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.force_authenticate(None)
        with mock.patch.object(ProjectViewSet, "authentication_classes", PROD_AUTH):
            self.assertEqual(self.client.get(url).status_code, 401)

    def test_throttle_429(self):
        self.client.force_authenticate(self.user)
        for _ in range(10):
            self.assertEqual(
                self.client.post(UPLOAD, {}, format="multipart").status_code, 400
            )
        self.assertEqual(
            self.client.post(UPLOAD, {}, format="multipart").status_code, 429
        )


@override_settings(CONTRIBUTOR_TERMS_REQUIRED=True)
class PurgeCommandTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.root = tempfile.mkdtemp(prefix="hg_bundles_")
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        override = override_settings(BUNDLE_STORAGE_ROOT=self.root)
        override.enable()
        self.addCleanup(override.disable)
        self.user = User.objects.create_user(
            username="up", email="up@example.com", password="pw"
        )
        contributor_terms.accept(self.user)
        self.client.force_authenticate(self.user)

    def _upload(self, n, state, age_days):
        bundle = make_bundle(
            bundle_id=f"b{n}", extra={"provenance.ttl": f"# {n}\n".encode()}
        )
        data = dict(CONFIRM)
        data["files"] = _files(bundle)
        r = self.client.post(UPLOAD, data, format="multipart")
        self.assertEqual(r.status_code, 201, r.data)
        project = Project.objects.get(pk=r.data["project_id"])
        Project.objects.filter(pk=project.pk).update(
            state=state, updated_at=timezone.now() - timedelta(days=age_days)
        )
        return ContributionBundle.objects.get(project=project)

    def _exists(self, cb):
        return Path(self.root, cb.archive_path).exists()

    def test_dry_run_then_apply(self):
        old_withdrawn = self._upload(1, Project.STATE_WITHDRAWN, 200)
        recent_withdrawn = self._upload(2, Project.STATE_WITHDRAWN, 5)
        old_in_review = self._upload(3, Project.STATE_IN_REVIEW, 200)

        call_command("purge_contribution_bundles", stdout=io.StringIO())
        self.assertTrue(self._exists(old_withdrawn))

        call_command("purge_contribution_bundles", "--apply", stdout=io.StringIO())
        self.assertFalse(self._exists(old_withdrawn))
        self.assertTrue(self._exists(recent_withdrawn))
        self.assertTrue(self._exists(old_in_review))
        old_withdrawn.refresh_from_db()
        self.assertEqual(old_withdrawn.archive_path, "")
        self.assertIsNotNone(old_withdrawn.files_purged_at)
        self.assertTrue(ContributionBundle.objects.filter(pk=old_withdrawn.pk).exists())
