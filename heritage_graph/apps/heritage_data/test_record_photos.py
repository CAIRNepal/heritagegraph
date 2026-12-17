"""Photographs on published records, published versions, and versioned citations.

Seam: the HTTP API (DRF test client) plus the review decision
(``accept_contribution`` / ``reject_contribution``), asserting stored state and
what anonymous visitors of the public catalog can see.
"""

import io
import shutil
import tempfile

from apps.cidoc_data.models import Deity
from apps.heritage_data.gallery_media import derivative_storage_name, gallery_storage
from apps.heritage_data.models import (
    CulturalEntity,
    Media,
    PublishedVersion,
    ReviewerRole,
)
from apps.heritage_data.record_photos import rendition_name
from apps.heritage_data.record_versions import (
    backfill_published_versions,
    versions_of,
)
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from PIL import Image
from rest_framework.test import APIClient, APITestCase

User = get_user_model()

DEITIES = "/api/v1/cidoc/deities/"
PUBLIC = "/api/v1/cidoc/public/records/"
CC_BY_SA = "https://creativecommons.org/licenses/by-sa/4.0/"
GPS_IFD = 0x8825


def jpeg(width=2400, height=1600, color=(150, 40, 30), gps=False) -> bytes:
    img = Image.new("RGB", (width, height), color)
    buf = io.BytesIO()
    if gps:
        exif = Image.Exif()
        exif[0x010F] = "PhoneMaker"  # Make
        exif[GPS_IFD] = {1: "N", 2: (27.0, 42.0, 30.0)}  # GPSLatitudeRef, GPSLatitude
        img.save(buf, format="JPEG", exif=exif.tobytes())
    else:
        img.save(buf, format="JPEG")
    return buf.getvalue()


def upload(name="temple.jpg", data=None):
    return SimpleUploadedFile(name, data or jpeg(), content_type="image/jpeg")


def meta(**overrides):
    body = {
        "license": CC_BY_SA,
        "credit": "Sita Shrestha",
        "consent_basis": "own_work",
        "alt_text": "The temple's three-tiered roof seen from the courtyard",
        "caption": "North face, morning",
    }
    body.update(overrides)
    return body


def client(user=None):
    c = APIClient()
    if user is not None:
        c.force_authenticate(user)
    return c


def body(resp):
    if getattr(resp, "streaming", False):
        return b"".join(resp.streaming_content)
    return resp.content


def wrapper_for(instance):
    ct = ContentType.objects.get_for_model(type(instance))
    return (
        CulturalEntity.objects.filter(cidoc_content_type=ct, cidoc_object_id=instance.pk)
        .order_by("-created_at")
        .first()
    )


@override_settings(RDF_SYNC_ENABLED=False, CONTRIBUTOR_TERMS_REQUIRED=False)
class RecordPhotoTestCase(APITestCase):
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

    def setUp(self):
        self.author = User.objects.create_user("author", password="x")
        self.photographer = User.objects.create_user("photographer", password="x")
        self.stranger = User.objects.create_user("stranger", password="x")
        self.reviewer = User.objects.create_user("reviewer", password="x")
        ReviewerRole.objects.create(user=self.reviewer, role="community_reviewer")
        self.deity = self.publish_new_deity("Taleju Bhawani")

    # -- helpers -------------------------------------------------------------

    def publish_new_deity(self, name):
        """A record contributed and accepted through the normal review flow."""
        resp = client(self.author).post(
            DEITIES, {"name": name, "source_citation": "Field visit, 2024."}, format="json"
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        deity = Deity.objects.get(pk=resp.json()["id"])
        wrapper_for(deity).accept_contribution(self.reviewer, "ok")
        deity.refresh_from_db()
        self.assertEqual(deity.status, "accepted")
        return deity

    def propose(self, deity=None, user=None, files=None, **fields):
        deity = deity or self.deity
        data = {**meta(), **fields}
        data["file"] = files if files is not None else [upload()]
        return client(user or self.photographer).post(
            f"{DEITIES}{deity.pk}/photos/", data, format="multipart"
        )

    def accept(self, deity=None):
        deity = deity or self.deity
        wrapper_for(deity).accept_contribution(self.reviewer, "photos ok")
        deity.refresh_from_db()

    def ref(self, deity=None):
        return f"hg-deity-{(deity or self.deity).pk}"

    def public(self, suffix=""):
        return client().get(f"{PUBLIC}{self.ref()}/{suffix}")

    def rendition_url(self, media, width=960):
        return f"/api/v1/data/gallery-media/{media.pk}/derivatives/{rendition_name(width)}/"

    def original_url(self, media):
        return f"/api/v1/data/gallery-media/{media.pk}/file/"


class ProposePhotoTests(RecordPhotoTestCase):
    def test_proposal_stores_photo_and_stages_change_without_touching_record(self):
        resp = self.propose()
        self.assertEqual(resp.status_code, 202, resp.content)
        payload = resp.json()
        self.assertEqual(payload["status"], "pending_review")
        media = Media.objects.get(pk=payload["photos"][0]["media_id"])

        self.assertTrue(media.is_record_photo)
        self.assertEqual(len(media.sha256), 64)
        self.assertEqual(media.license, CC_BY_SA)
        self.assertEqual(media.credit, "Sita Shrestha")
        self.assertEqual(media.uploaded_by, self.photographer)
        self.assertEqual((media.width, media.height), (2400, 1600))
        for width in (500, 960, 1600):
            self.assertTrue(
                gallery_storage().exists(derivative_storage_name(media, rendition_name(width)))
            )

        self.deity.refresh_from_db()
        self.assertEqual(self.deity.media, [])  # live record unchanged until review
        wrapper = wrapper_for(self.deity)
        self.assertEqual(wrapper.status, "pending_review")
        staged = wrapper.current_revision.data
        self.assertEqual(staged["_change"], "photos")
        self.assertEqual(
            staged["media"], [{"media_id": media.pk, "sha256": media.sha256, "kind": "upload"}]
        )
        # the reviewer sees what they must judge without opening the file
        review = staged["_photos"][0]
        self.assertEqual(review["credit"], "Sita Shrestha")
        self.assertEqual(review["license_label"], "CC BY-SA 4.0")
        self.assertEqual(review["consent_basis"], "own_work")
        self.assertEqual(review["rendition_path"], self.rendition_url(media))

    def test_several_files_share_or_split_metadata(self):
        resp = self.propose(
            files=[upload("a.jpg"), upload("b.jpg", jpeg(color=(1, 2, 3)))],
            alt_text=["West gate", "Roof struts"],
        )
        self.assertEqual(resp.status_code, 202, resp.content)
        ids = [p["media_id"] for p in resp.json()["photos"]]
        rows = {m.pk: m for m in Media.objects.filter(pk__in=ids)}
        self.assertEqual([rows[i].alt_text for i in ids], ["West gate", "Roof struts"])
        self.assertEqual({rows[i].credit for i in ids}, {"Sita Shrestha"})

    def test_pending_photo_is_not_public(self):
        media_id = self.propose().json()["photos"][0]["media_id"]
        media = Media.objects.get(pk=media_id)
        self.assertEqual(client().get(self.rendition_url(media)).status_code, 404)
        self.assertEqual(client(self.stranger).get(self.rendition_url(media)).status_code, 404)
        self.assertEqual(self.public().json()["media"], [])
        # the uploader and reviewers can see it to follow and judge it
        self.assertEqual(client(self.photographer).get(self.rendition_url(media)).status_code, 200)
        self.assertEqual(client(self.reviewer).get(self.rendition_url(media)).status_code, 200)

    def test_metadata_is_required(self):
        for field in ("license", "credit", "consent_basis", "alt_text"):
            resp = self.propose(**{field: ""})
            self.assertEqual(resp.status_code, 400, field)
            self.assertIn(field, resp.json())
        self.assertEqual(self.propose(license="https://example.org/my-licence").status_code, 400)
        self.assertEqual(self.propose(consent_basis="because").status_code, 400)
        self.assertFalse(Media.objects.exists())
        self.assertEqual(wrapper_for(self.deity).status, "accepted")

    def test_non_images_and_oversized_files_are_refused(self):
        resp = self.propose(files=[SimpleUploadedFile("x.jpg", b"not an image")])
        self.assertEqual(resp.status_code, 400)
        self.assertIn("file", resp.json())
        with override_settings(RECORD_PHOTO_MAX_BYTES=1000):
            self.assertEqual(self.propose().status_code, 400)
        self.assertEqual(self.propose(files=[]).status_code, 400)
        self.assertFalse(Media.objects.exists())

    def test_anonymous_cannot_propose(self):
        resp = client().post(
            f"{DEITIES}{self.deity.pk}/photos/", {**meta(), "file": upload()}, format="multipart"
        )
        self.assertIn(resp.status_code, (401, 403))
        self.assertFalse(Media.objects.exists())

    def test_unpublished_record_is_refused(self):
        resp = client(self.author).post(
            DEITIES, {"name": "Draft deity", "source_citation": "A book."}, format="json"
        )
        draft = Deity.objects.get(pk=resp.json()["id"])
        self.assertEqual(self.propose(deity=draft, user=self.author).status_code, 409)

    def test_second_proposal_waits_for_the_first_decision(self):
        self.assertEqual(self.propose().status_code, 202)
        resp = self.propose(user=self.stranger)
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(resp.json()["code"], "change_pending")
        self.assertEqual(Media.objects.count(), 1)

    def test_rejected_proposal_publishes_nothing(self):
        media_id = self.propose().json()["photos"][0]["media_id"]
        wrapper_for(self.deity).reject_contribution(self.reviewer, "blurry")
        self.deity.refresh_from_db()
        self.assertEqual(self.deity.status, "accepted")
        self.assertEqual(self.deity.media, [])
        self.assertEqual(versions_of(self.deity).count(), 1)
        media = Media.objects.get(pk=media_id)
        self.assertEqual(client().get(self.rendition_url(media)).status_code, 404)

    def test_edit_cannot_reference_another_records_photo(self):
        other = self.publish_new_deity("Bhairav")
        media_id = self.propose(deity=other).json()["photos"][0]["media_id"]
        self.accept(other)
        resp = client(self.author).patch(
            f"{DEITIES}{self.deity.pk}/",
            {"media": [{"media_id": media_id, "kind": "upload"}]},
            format="json",
        )
        self.assertEqual(resp.status_code, 400, resp.content)
        self.assertIn("media", resp.json())


class AcceptedPhotoTests(RecordPhotoTestCase):
    def setUp(self):
        super().setUp()
        self.media = Media.objects.get(pk=self.propose().json()["photos"][0]["media_id"])
        self.accept()

    def test_accept_publishes_photo_as_a_new_version(self):
        self.assertNotIn("_photos", self.deity.media)
        self.assertEqual(
            self.deity.media,
            [{"media_id": self.media.pk, "sha256": self.media.sha256, "kind": "upload"}],
        )
        numbers = list(versions_of(self.deity).values_list("number", flat=True))
        self.assertEqual(numbers, [2, 1])
        latest = versions_of(self.deity).first()
        self.assertEqual(latest.change_summary, "Added 1 photograph")
        self.assertEqual(latest.published_by, self.reviewer)
        self.assertEqual(latest.media, self.deity.media)

    def test_public_record_lists_photo_with_credit_licence_and_checksum(self):
        payload = self.public().json()
        self.assertEqual(len(payload["media"]), 1)
        item = payload["media"][0]
        self.assertTrue(item["hosted"])
        self.assertEqual(item["url"], self.rendition_url(self.media, 1600))
        self.assertEqual(item["thumb_url"], self.rendition_url(self.media, 500))
        self.assertEqual(item["medium_url"], self.rendition_url(self.media, 960))
        self.assertEqual(item["license"], "CC BY-SA 4.0")
        self.assertEqual(item["license_url"], CC_BY_SA)
        self.assertEqual(item["artist"], "Sita Shrestha")
        self.assertEqual(item["alt"], self.media.alt_text)
        self.assertEqual(item["sha256"], self.media.sha256)
        self.assertEqual(payload["image"]["media_id"], self.media.pk)  # card image

    def test_anonymous_gets_renditions_but_not_the_original(self):
        r = client().get(self.rendition_url(self.media))
        self.assertEqual(r.status_code, 200)
        with Image.open(io.BytesIO(body(r))) as img:
            self.assertEqual(img.format, "JPEG")
            self.assertEqual(img.width, 960)
        self.assertEqual(client().get(self.original_url(self.media)).status_code, 404)
        self.assertEqual(client(self.stranger).get(self.original_url(self.media)).status_code, 404)
        self.assertEqual(client(self.photographer).get(self.original_url(self.media)).status_code, 200)

    def test_has_image_filter_finds_the_record(self):
        results = client().get(f"{PUBLIC}?has_image=1&category=").json()["results"]
        self.assertIn(self.ref(), [r["id"] for r in results])


class ExifTests(RecordPhotoTestCase):
    def test_public_renditions_drop_gps_and_camera_data(self):
        resp = self.propose(files=[upload("gps.jpg", jpeg(gps=True))])
        media = Media.objects.get(pk=resp.json()["photos"][0]["media_id"])
        with gallery_storage().open(media.file.name) as fh, Image.open(fh) as original:
            # the original is kept as uploaded, GPS included
            self.assertTrue(original.getexif().get_ifd(GPS_IFD))
        self.accept()
        for width in (500, 960, 1600):
            data = body(client().get(self.rendition_url(media, width)))
            with Image.open(io.BytesIO(data)) as img:
                exif = img.getexif()
                self.assertNotIn(GPS_IFD, exif)
                self.assertFalse(exif.get_ifd(GPS_IFD))
                self.assertNotIn(0x010F, exif)


class VersionAndCitationTests(RecordPhotoTestCase):
    def test_first_acceptance_is_version_one(self):
        info = self.public().json()["version"]
        self.assertEqual(info["number"], 1)
        self.assertEqual(info["latest"], 1)
        self.assertTrue(info["is_latest"])
        self.assertEqual(info["photo_count"], 0)

    def test_older_versions_keep_their_own_facts_and_photos(self):
        media = Media.objects.get(pk=self.propose().json()["photos"][0]["media_id"])
        self.accept()  # version 2: photo added
        resp = client(self.author).patch(
            f"{DEITIES}{self.deity.pk}/", {"name": "Taleju"}, format="json"
        )
        self.assertEqual(resp.status_code, 200, resp.content)
        self.accept()  # version 3: renamed

        listing = self.public("versions/").json()
        self.assertEqual(listing["id"], self.ref())
        self.assertEqual([v["number"] for v in listing["versions"]], [3, 2, 1])
        self.assertEqual([v["photo_count"] for v in listing["versions"]], [1, 1, 0])

        v1 = self.public("versions/1/").json()
        self.assertEqual(v1["name"], "Taleju Bhawani")
        self.assertEqual(v1["media"], [])
        self.assertEqual(v1["version"]["number"], 1)
        self.assertFalse(v1["version"]["is_latest"])
        self.assertEqual(v1["version"]["latest"], 3)

        v2 = self.public("versions/2/").json()
        self.assertEqual(v2["name"], "Taleju Bhawani")
        self.assertEqual([m["media_id"] for m in v2["media"]], [media.pk])

        current = self.public().json()
        self.assertEqual(current["name"], "Taleju")
        self.assertEqual(current["version"]["number"], 3)
        self.assertTrue(current["version"]["is_latest"])

        self.deity.refresh_from_db()
        self.assertEqual(self.deity.name, "Taleju")  # viewing old versions saved nothing

    def test_rejected_edits_do_not_consume_version_numbers(self):
        client(self.author).patch(f"{DEITIES}{self.deity.pk}/", {"name": "Wrong"}, format="json")
        wrapper_for(self.deity).reject_contribution(self.reviewer, "no")
        client(self.author).patch(f"{DEITIES}{self.deity.pk}/", {"name": "Right"}, format="json")
        self.accept()
        self.assertEqual(
            list(versions_of(self.deity).values_list("number", flat=True)), [2, 1]
        )

    def test_unknown_version_is_404(self):
        self.assertEqual(self.public("versions/9/").status_code, 404)
        self.assertEqual(
            client().get(f"{PUBLIC}hg-deity-999999/versions/").status_code, 404
        )

    def test_record_published_before_versions_gets_version_one_then_two(self):
        legacy = Deity.objects.create(
            name="Legacy Ganesh", status="accepted", contributor="seed", source_citation="Seed"
        )
        self.assertFalse(versions_of(legacy).exists())
        resp = self.propose(deity=legacy)
        self.assertEqual(resp.status_code, 202, resp.content)
        self.accept(legacy)
        versions = list(versions_of(legacy))
        self.assertEqual([v.number for v in versions], [2, 1])
        self.assertEqual(versions[1].media, [])
        self.assertIsNone(versions[1].revision)

    def test_photo_only_change_to_unsourced_legacy_record_can_be_accepted(self):
        legacy = Deity.objects.create(name="Unsourced Kali", status="accepted", contributor="seed")
        self.assertEqual(self.propose(deity=legacy).status_code, 202)
        self.accept(legacy)
        self.assertEqual(len(legacy.media), 1)

    def test_backfill_command_is_idempotent(self):
        Deity.objects.create(name="Seed Shiva", status="accepted", contributor="seed")
        Deity.objects.create(name="Draft Vishnu", status="pending_review", contributor="seed")
        Deity.objects.create(
            name="Hidden Devi", status="accepted", contributor="seed", access_tier="restricted"
        )
        self.assertEqual(backfill_published_versions([Deity]), 1)
        self.assertEqual(backfill_published_versions([Deity]), 0)
        call_command("backfill_published_versions", stdout=io.StringIO())
        self.assertEqual(
            PublishedVersion.objects.filter(snapshot__name="Seed Shiva").count(), 1
        )
        self.assertFalse(PublishedVersion.objects.filter(snapshot__name="Draft Vishnu").exists())
        self.assertFalse(PublishedVersion.objects.filter(snapshot__name="Hidden Devi").exists())


class WithdrawalTests(RecordPhotoTestCase):
    def setUp(self):
        super().setUp()
        self.media = Media.objects.get(pk=self.propose().json()["photos"][0]["media_id"])
        self.accept()
        self.url = f"/api/v1/data/gallery-media/{self.media.pk}/withdraw/"

    def test_reviewer_withdraws_photo_from_every_version(self):
        resp = client(self.reviewer).post(
            self.url, {"reason": "The family asked for its removal."}, format="json"
        )
        self.assertEqual(resp.status_code, 200, resp.content)

        for suffix in ("", "versions/2/"):
            payload = self.public(suffix).json()
            self.assertEqual(payload["media"], [], suffix)
            self.assertEqual(
                payload["withdrawn_media"],
                [
                    {
                        "media_id": self.media.pk,
                        "withdrawn_at": resp.json()["withdrawn_at"],
                        "reason": "The family asked for its removal.",
                    }
                ],
            )
        self.assertEqual(client().get(self.rendition_url(self.media)).status_code, 404)
        # version history itself is unchanged: the citation still resolves
        self.assertEqual(versions_of(self.deity).first().media[0]["media_id"], self.media.pk)

    def test_only_reviewers_withdraw_and_a_reason_is_required(self):
        self.assertEqual(
            client(self.photographer).post(self.url, {"reason": "x"}, format="json").status_code,
            403,
        )
        self.assertIn(client().post(self.url, {"reason": "x"}).status_code, (401, 403))
        self.assertEqual(client(self.reviewer).post(self.url, {}, format="json").status_code, 400)
        self.media.refresh_from_db()
        self.assertIsNone(self.media.withdrawn_at)

    def test_withdrawing_twice_is_a_conflict(self):
        c = client(self.reviewer)
        self.assertEqual(c.post(self.url, {"reason": "a"}, format="json").status_code, 200)
        self.assertEqual(c.post(self.url, {"reason": "b"}, format="json").status_code, 409)
