"""Retired bundle upload (410), bundle download API and retention command.

Run:
    cd heritage_graph
    python manage.py test apps.heritage_data.tests.test_bundle_upload_api
"""

import hashlib
import io
import shutil
import tempfile
from datetime import timedelta
from pathlib import Path
from unittest import mock

from apps.heritage_data import bundle_storage, contributor_terms
from apps.heritage_data.authentication import (
    GoogleTokenAuthentication,
    SafeJWTAuthentication,
)
from apps.heritage_data.models import ContributionBundle, Project, ProjectMembership
from apps.heritage_data.views import ProjectViewSet
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .bundle_helpers import make_bundle

User = get_user_model()
UPLOAD = "/api/v1/data/projects/bundle-upload/"


def seed_bundle(owner, bundle_id="bundle-1", state=Project.STATE_IN_REVIEW):
    """Create a stored bundle directly (uploads are retired, data persists)."""
    files = make_bundle(
        bundle_id=bundle_id, extra={"provenance.ttl": f"# {bundle_id}\n".encode()}
    )
    archive = bundle_storage.build_archive(files)
    project = Project.objects.create(
        slug=f"bundle-{bundle_id}",
        title=f"Contribution {bundle_id}",
        owner=owner,
        visibility=Project.VISIBILITY_PRIVATE,
        state=state,
    )
    ProjectMembership.objects.create(
        project=project, user=owner, role=ProjectMembership.ROLE_OWNER
    )
    return ContributionBundle.objects.create(
        project=project,
        uploader=owner,
        bundle_id=bundle_id,
        named_graph="https://example.org/graph/contrib-1",
        sha256=hashlib.sha256(archive).hexdigest(),
        archive_path=bundle_storage.save_archive(project.id, archive),
        archive_size=len(archive),
    )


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

    def test_upload_is_gone_and_points_to_dataset_submissions(self):
        self.client.force_authenticate(self.user)
        r = self.client.post(UPLOAD, {}, format="multipart")
        self.assertEqual(r.status_code, 410)
        self.assertIn("error", r.data)
        self.assertIn("details", r.data)
        self.assertIn("/api/v1/data/dataset-submissions/", r.data["details"])
        self.assertEqual(Project.objects.count(), 0)

    def test_upload_is_gone_for_anonymous_too(self):
        r = self.client.post(UPLOAD, {}, format="multipart")
        self.assertEqual(r.status_code, 410)

    def test_download_uploader_and_reviewer(self):
        slug = seed_bundle(self.user).project.slug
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
        slug = seed_bundle(self.user).project.slug
        url = f"/api/v1/data/projects/{slug}/bundle/"
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.force_authenticate(None)
        with mock.patch.object(ProjectViewSet, "authentication_classes", PROD_AUTH):
            self.assertEqual(self.client.get(url).status_code, 401)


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
        cb = seed_bundle(self.user, bundle_id=f"b{n}", state=state)
        Project.objects.filter(pk=cb.project_id).update(
            updated_at=timezone.now() - timedelta(days=age_days)
        )
        return cb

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
