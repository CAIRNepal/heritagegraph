"""Gated gallery media: every file is served through one authorized endpoint.

Seam: the HTTP API (DRF test client). Fixtures are real ``Media`` rows linked
to a ``CulturalEntity`` wrapper that points at a CIDOC entity, at every
combination of media tier and parent visibility, requested by anonymous,
ordinary, owner and staff viewers.
"""

import shutil
import tempfile
from pathlib import Path

from apps.cidoc_data.models import Deity
from apps.heritage_data.gallery_media import (
    derivative_storage_name,
    gallery_storage,
    legacy_media_fallback,
    move_legacy_gallery_files,
)
from apps.heritage_data.models import CulturalEntity, Media
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.files.base import ContentFile
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

User = get_user_model()

BYTES = b"\xff\xd8\xffZleak-image-bytes"
THUMB = b"thumb-bytes"


def _url(media, derivative=None):
    base = f"/api/v1/data/gallery-media/{media.pk}/"
    return base + (f"derivatives/{derivative}/" if derivative else "file/")


def _client(user=None):
    c = APIClient()
    if user is not None:
        c.force_authenticate(user)
    return c


def _body(resp):
    if getattr(resp, "streaming", False):
        return b"".join(resp.streaming_content)
    return resp.content


class GalleryMediaTests(APITestCase):
    @classmethod
    def setUpClass(cls):
        cls._root = tempfile.mkdtemp()
        cls._override = override_settings(
            GALLERY_MEDIA_PRIVATE_ROOT=cls._root, GALLERY_MEDIA_ACCEL_PREFIX=""
        )
        cls._override.enable()
        super().setUpClass()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        cls._override.disable()
        shutil.rmtree(cls._root, ignore_errors=True)

    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_user("owner", password="x")
        cls.dave = User.objects.create_user("dave", password="x")
        cls.staff = User.objects.create_user("staffer", password="x", is_staff=True)

        def parent(tier):
            deity = Deity.objects.create(
                name=f"Zleak-parent-{tier}",
                status="accepted",
                visibility="public",
                access_tier=tier,
                contributor="carol",
            )
            return CulturalEntity.objects.create(
                name=f"wrapper-{tier}",
                description="d",
                category="other",
                contributor=cls.owner,
                cidoc_content_type=ContentType.objects.get_for_model(Deity),
                cidoc_object_id=deity.pk,
            )

        cls.public_parent = parent("public")
        cls.restricted_parent = parent("restricted")

        def media(entity, tier, **kw):
            m = Media(cultural_entity=entity, media_type="image", **kw)
            if tier is not None:
                m.access_tier = tier
            m.file.save("pic.jpg", ContentFile(BYTES), save=False)
            m.save()
            gallery_storage().save(
                derivative_storage_name(m, "thumb.jpg"), ContentFile(THUMB)
            )
            return m

        cls.public_media = media(cls.public_parent, "public")
        cls.restricted_media = media(cls.public_parent, "restricted")
        cls.public_media_hidden_parent = media(cls.restricted_parent, "public")
        cls.default_tier_media = media(cls.public_parent, None)

    # -- tier default ------------------------------------------------------
    def test_new_media_defaults_to_restricted(self):
        self.assertEqual(self.default_tier_media.access_tier, "restricted")
        self.assertEqual(Media._meta.get_field("access_tier").default, "restricted")

    # -- anonymous ---------------------------------------------------------
    def test_anonymous_gets_public_file_with_private_cache_headers(self):
        r = _client().get(_url(self.public_media))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(_body(r), BYTES)
        cc = r["Cache-Control"]
        self.assertIn("private", cc)
        self.assertNotIn("public", cc)
        self.assertIn("Cookie", r["Vary"])
        self.assertIn("Authorization", r["Vary"])

    def test_anonymous_gets_public_derivative(self):
        r = _client().get(_url(self.public_media, "thumb.jpg"))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(_body(r), THUMB)
        self.assertIn("private", r["Cache-Control"])

    def test_anonymous_cannot_get_restricted_file_or_derivative(self):
        for url in (
            _url(self.restricted_media),
            _url(self.restricted_media, "thumb.jpg"),
            _url(self.default_tier_media),
        ):
            r = _client().get(url)
            self.assertEqual(r.status_code, 404, url)
            self.assertNotIn(BYTES, r.content)
            self.assertNotIn(THUMB, r.content)

    def test_public_media_of_restricted_parent_is_hidden(self):
        for url in (
            _url(self.public_media_hidden_parent),
            _url(self.public_media_hidden_parent, "thumb.jpg"),
        ):
            self.assertEqual(_client().get(url).status_code, 404)
            self.assertEqual(_client(self.dave).get(url).status_code, 404)

    def test_missing_media_and_bad_derivative_names_are_404(self):
        self.assertEqual(
            _client().get("/api/v1/data/gallery-media/999999/file/").status_code, 404
        )
        self.assertEqual(
            _client().get(_url(self.public_media, "nope.jpg")).status_code, 404
        )
        self.assertEqual(
            _client().get(_url(self.public_media, "..%2Fpic.jpg")).status_code, 404
        )

    # -- other viewers -----------------------------------------------------
    def test_ordinary_user_sees_public_only(self):
        c = _client(self.dave)
        self.assertEqual(c.get(_url(self.public_media)).status_code, 200)
        self.assertEqual(c.get(_url(self.restricted_media)).status_code, 404)

    def test_owner_and_staff_get_restricted_file(self):
        for user in (self.owner, self.staff):
            r = _client(user).get(_url(self.restricted_media))
            self.assertEqual(r.status_code, 200)
            self.assertEqual(_body(r), BYTES)
            self.assertIn("private", r["Cache-Control"])

    # -- hand-off to the web server ---------------------------------------
    def test_accel_redirect_handoff_when_configured(self):
        with override_settings(GALLERY_MEDIA_ACCEL_PREFIX="/_gallery_private/"):
            r = _client().get(_url(self.public_media))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.content, b"")
        self.assertEqual(
            r["X-Accel-Redirect"], f"/_gallery_private/{self.public_media.file.name}"
        )
        self.assertIn("private", r["Cache-Control"])
        # no handoff header for a viewer who is not authorized
        with override_settings(GALLERY_MEDIA_ACCEL_PREFIX="/_gallery_private/"):
            r = _client().get(_url(self.restricted_media))
        self.assertEqual(r.status_code, 404)
        self.assertNotIn("X-Accel-Redirect", r)

    # -- old public path ---------------------------------------------------
    def test_file_is_not_stored_under_public_media_root(self):
        public_root = tempfile.mkdtemp()
        try:
            with override_settings(MEDIA_ROOT=public_root):
                m = Media(cultural_entity=self.public_parent, media_type="image")
                m.file.save("fresh.jpg", ContentFile(b"x"), save=True)
                self.assertFalse(any(Path(public_root).rglob("*.jpg")))
                self.assertTrue(Path(self._root, m.file.name).exists())
                with self.assertRaises(ValueError):
                    m.file.url  # no public URL exists for gallery files
        finally:
            shutil.rmtree(public_root, ignore_errors=True)

    def test_move_command_relocates_legacy_public_files(self):
        public_root = Path(tempfile.mkdtemp())
        try:
            legacy = public_root / self.restricted_media.file.name
            legacy.parent.mkdir(parents=True, exist_ok=True)
            legacy.write_bytes(b"legacy")
            gone = Path(self._root, self.restricted_media.file.name)
            gone.unlink()
            with override_settings(MEDIA_ROOT=str(public_root)):
                moved = move_legacy_gallery_files()
                self.assertEqual(moved, 1)
                self.assertFalse(legacy.exists())
                self.assertEqual(gone.read_bytes(), b"legacy")
                self.assertEqual(move_legacy_gallery_files(), 0)  # idempotent
        finally:
            gone.write_bytes(BYTES)
            shutil.rmtree(public_root, ignore_errors=True)

    # -- legacy MetaData.media list ---------------------------------------
    def test_legacy_metadata_media_inherits_parent_visibility(self):
        shown = Deity.objects.get(name="Zleak-parent-public")
        hidden = Deity.objects.get(name="Zleak-parent-restricted")
        for d in (shown, hidden):
            d.media = [{"url": "https://example.org/a.jpg"}]
            d.save()
        self.assertEqual(
            legacy_media_fallback(shown, self.dave),
            [{"url": "https://example.org/a.jpg"}],
        )
        self.assertEqual(legacy_media_fallback(hidden, self.dave), [])
        self.assertEqual(legacy_media_fallback(hidden, None), [])
        self.assertEqual(
            legacy_media_fallback(hidden, self.staff),
            [{"url": "https://example.org/a.jpg"}],
        )
