"""Every consent and visibility rule, asked for over the API."""

import io
import shutil
import tempfile
from datetime import timedelta
from unittest import mock

from apps.cidoc_data.models import Deity, Festival, Person
from apps.cidoc_data.publication_policy import (
    is_published_for_rdf,
    unpublished_resource_iris,
)
from apps.cidoc_data.rdf_publish import resource_uri_for_instance
from apps.contributor_support import privacy
from apps.contributor_support.models import FieldNote, SupportPhoto
from apps.heritage_data.models import CulturalEntity, Media, ReviewerRole
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APITestCase

BASE = "/api/v1/contribute-support"
CIDOC = "/api/v1/cidoc"
User = get_user_model()
TMP = tempfile.mkdtemp()


def jpeg_with_gps(name="p.jpg"):
    img = Image.new("RGB", (40, 30), (120, 60, 30))
    exif = Image.Exif()
    exif[0x8825] = {1: "N", 2: (27.0, 42.0, 1.0), 3: "E", 4: (85.0, 18.0, 2.0)}
    exif[0x010F] = "PhoneMaker"
    buf = io.BytesIO()
    img.save(
        buf,
        "JPEG",
        exif=exif,
        comment=b"GPSCOMMENT",
        xmp=b"<x:xmpmeta>GPSXMP</x:xmpmeta>",
    )
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/jpeg")


def assert_no_location(test, data: bytes):
    with Image.open(io.BytesIO(data)) as img:
        test.assertEqual(dict(img.getexif()), {})
    for needle in (b"GPSXMP", b"GPSCOMMENT", b"PhoneMaker"):
        test.assertNotIn(needle, data)


def photo_meta(**extra):
    return {
        "license": "https://creativecommons.org/licenses/by/4.0/",
        "credit": "A. Contributor",
        "consent_basis": "own_work",
        "alt_text": "A stone shrine",
        **extra,
    }


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=False,
    GALLERY_MEDIA_PRIVATE_ROOT=TMP,
    RDF_SYNC_ENABLED=False,
)
class Base(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP, ignore_errors=True)

    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_user(
            username="owner", email="owner@x.org", password="pw"
        )
        self.other = User.objects.create_user(
            username="other", email="other@x.org", password="pw"
        )
        self.reviewer = User.objects.create_user(
            username="rev", email="rev@x.org", password="pw"
        )
        self.reviewer2 = User.objects.create_user(
            username="rev2", email="rev2@x.org", password="pw"
        )
        for u in (self.reviewer, self.reviewer2):
            ReviewerRole.objects.create(user=u, role="domain_expert", is_active=True)

    def as_(self, user):
        self.client.force_authenticate(user)
        return self.client

    def submit(self, tier=None, name="Ztier Shrine", resource="persons", **extra):
        body = {"name": name, "source_citation": "Seen on site", **extra}
        if tier:
            body["access_tier"] = tier
        res = self.as_(self.owner).post(f"{CIDOC}/{resource}/", body, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        entity = CulturalEntity.objects.get(pk=res.data["cultural_entity_id"])
        return entity, res.data["id"]

    def accept(self, entity):
        entity.refresh_from_db()
        if privacy.record_of(entity).access_tier != "public":
            from apps.heritage_data.models import ReviewDecision

            ReviewDecision.objects.create(
                entity=entity,
                revision_reviewed=entity.current_revision,
                reviewer=self.reviewer2,
                verdict="accept",
            )
        entity.accept_contribution(self.reviewer)
        entity.refresh_from_db()


class VisibilityTests(Base):
    def test_restricted_from_first_save_stays_off_every_public_cidoc_surface(self):
        entity, pk = self.submit("community_only", name="Zsecret Shrine")
        row = Person.objects.get(pk=pk)
        self.assertEqual(row.access_tier, "community_only")
        self.assertFalse(is_published_for_rdf(row))
        self.accept(entity)
        row.refresh_from_db()
        self.assertEqual((row.status, row.access_tier), ("accepted", "community_only"))
        self.assertFalse(is_published_for_rdf(row))
        self.assertIn(resource_uri_for_instance(row), unpublished_resource_iris())
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f"{CIDOC}/persons/{pk}/").status_code, 404)
        for url in (
            f"{CIDOC}/persons/?search=Zsecret",
            f"{CIDOC}/persons/?status=accepted",
            f"{CIDOC}/search/?q=Zsecret",
            f"{CIDOC}/discovery/?type=persons&q=Zsecret",
            f"{CIDOC}/public/records/?q=Zsecret",
            f"{CIDOC}/public/suggest/?q=Zsecret",
            "/api/v1/search/?q=Zsecret",
        ):
            res = self.client.get(url)
            self.assertNotIn(b"Zsecret Shrine", res.content, url)

    def test_public_graph_write_is_refused(self):
        entity, pk = self.submit("sensitive_indigenous")
        with (
            override_settings(RDF_SYNC_ENABLED=True),
            mock.patch("apps.cidoc_data.rdf_signals.persist_slot_projection") as write,
        ):
            with self.captureOnCommitCallbacks(execute=True):
                self.accept(entity)
        write.assert_not_called()

    def test_who_may_change_visibility(self):
        entity, pk = self.submit()
        url = f"{BASE}/records/{entity.pk}/visibility/"
        tighten = {"visibility": "community", "reason": "Family shrine"}
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(url, tighten).status_code, 401)
        self.assertEqual(self.client.get(url).status_code, 401)
        self.assertEqual(self.as_(self.other).post(url, tighten).status_code, 403)
        self.assertEqual(self.as_(self.other).get(url).status_code, 403)
        no_reason = self.as_(self.owner).post(url, {"visibility": "community"})
        self.assertEqual(no_reason.status_code, 400)
        res = self.as_(self.owner).post(url, tighten)
        self.assertEqual(
            (res.status_code, res.data["access_tier"]), (200, "community_only")
        )
        loosen = self.as_(self.owner).post(url, {"visibility": "public"})
        self.assertEqual(loosen.status_code, 403)
        self.assertEqual(Person.objects.get(pk=pk).access_tier, "community_only")
        stricter = self.as_(self.owner).post(
            url, {"visibility": "sensitive", "reason": "Not for outsiders"}
        )
        self.assertEqual(stricter.status_code, 200)
        back = self.as_(self.reviewer).post(url, {"visibility": "public"})
        self.assertEqual((back.status_code, back.data["access_tier"]), (200, "public"))
        self.assertEqual(Person.objects.get(pk=pk).care_labels, [])

    def test_tightening_survives_review_and_later_edits(self):
        entity, pk = self.submit()
        self.as_(self.owner).post(
            f"{BASE}/records/{entity.pk}/visibility/",
            {"visibility": "sensitive", "reason": "Not for outsiders"},
        )
        res = self.as_(self.owner).patch(
            f"{CIDOC}/persons/{pk}/", {"biography": "More"}, format="json"
        )
        self.assertLess(res.status_code, 300, res.content)
        entity.refresh_from_db()
        self.assertEqual(
            entity.current_revision.data["access_tier"], "sensitive_indigenous"
        )
        self.accept(entity)
        self.assertEqual(Person.objects.get(pk=pk).access_tier, "sensitive_indigenous")

    def test_wrapper_filter_hides_restricted_records_from_everyone_else(self):
        entity, _ = self.submit("restricted")
        self.accept(entity)
        rows = CulturalEntity.objects.all()
        f = privacy.exclude_restricted_wrappers
        from django.contrib.auth.models import AnonymousUser

        self.assertNotIn(entity, f(rows, AnonymousUser()))
        self.assertNotIn(entity, f(rows, self.other))
        self.assertIn(entity, f(rows, self.owner))
        self.assertIn(entity, f(rows, self.reviewer))

    def test_accepted_restricted_record_is_absent_from_the_entity_api(self):
        entity, _ = self.submit("community_only", name="Zsecret Wrapper")
        self.accept(entity)
        self.client.force_authenticate(None)
        for url in (
            "/data/api/cultural-entities/",
            "/api/v1/data/cultural-entities/",
            f"/api/v1/data/cultural-entities/{entity.pk}/",
        ):
            self.assertNotIn(b"Zsecret Wrapper", self.client.get(url).content, url)


class OralAccountTests(Base):
    NAME = "Hira Maharjan"

    def add(self, entity, **values):
        body = {
            "speaker_name": self.NAME,
            "how_known": "told",
            "place": "Patan",
            **values,
        }
        return self.as_(self.owner).post(
            f"{BASE}/records/{entity.pk}/oral-accounts/", body, format="json"
        )

    def public_body(self, entity, user=None):
        self.client.force_authenticate(user)
        return self.client.get(f"{BASE}/records/{entity.pk}/oral-accounts/")

    def test_permissions(self):
        entity, _ = self.submit()
        url = f"{BASE}/records/{entity.pk}/oral-accounts/"
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(url, {"how_known": "told"}).status_code, 401)
        self.assertEqual(
            self.as_(self.other).post(url, {"how_known": "told"}).status_code, 403
        )
        account = self.add(entity).data["id"]
        detail = f"{BASE}/oral-accounts/{account}/"
        self.assertEqual(self.as_(self.other).delete(detail).status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.delete(detail).status_code, 401)
        # Pending record: invisible to outsiders, full to owner and reviewer.
        self.assertEqual(self.public_body(entity).status_code, 401)
        self.assertEqual(self.public_body(entity, self.other).status_code, 404)
        for user in (self.owner, self.reviewer):
            self.assertEqual(
                self.public_body(entity, user).data["results"][0]["speaker_name"],
                self.NAME,
            )

    def test_name_is_public_only_with_both_consents(self):
        cases = [
            ({}, 0, False),
            ({"agreed_to": "review_only", "naming": "named"}, 0, False),
            ({"agreed_to": "publish"}, 1, False),
            ({"agreed_to": "publish", "naming": "anonymous"}, 1, False),
            ({"agreed_to": "publish", "naming": "named"}, 1, True),
        ]
        for values, count, named in cases:
            entity, _ = self.submit(name=f"Rec {len(values)} {values.get('naming')}")
            self.add(entity, **values)
            self.accept(entity)
            for user in (None, self.other):
                res = self.public_body(entity, user)
                self.assertEqual(len(res.data["results"]), count, values)
                self.assertEqual(self.NAME.encode() in res.content, named, values)

    def test_restricted_record_or_change_after_review_hides_the_account(self):
        entity, _ = self.submit()
        account = self.add(entity, agreed_to="publish", naming="named").data["id"]
        self.accept(entity)
        self.assertEqual(len(self.public_body(entity).data["results"]), 1)
        self.as_(self.owner).patch(
            f"{BASE}/oral-accounts/{account}/", {"place": "Bhaktapur"}
        )
        self.assertEqual(self.public_body(entity).data["results"], [])
        hidden, _ = self.submit("restricted", name="Hidden one")
        self.add(hidden, agreed_to="publish", naming="named")
        self.accept(hidden)
        res = self.public_body(hidden)
        self.assertNotIn(self.NAME.encode(), res.content)

    def test_name_never_reaches_the_revision_or_public_record(self):
        entity, pk = self.submit()
        self.add(entity, agreed_to="publish", naming="anonymous")
        self.accept(entity)
        self.client.force_authenticate(None)
        for url in (
            f"{CIDOC}/persons/{pk}/",
            f"{CIDOC}/persons/{pk}/page/",
            f"/api/v1/data/cultural-entities/{entity.pk}/",
        ):
            self.assertNotIn(self.NAME.encode(), self.client.get(url).content, url)


class RecordPhotoTests(Base):
    def post(self, entity, user, **meta):
        return self.as_(user).post(
            f"{BASE}/records/{entity.pk}/photos/",
            {"file": jpeg_with_gps(), **photo_meta(**meta)},
            format="multipart",
        )

    def rendition(self, media_id, user=None):
        self.client.force_authenticate(user)
        return self.client.get(
            f"/api/v1/data/gallery-media/{media_id}/derivatives/w960.jpg/"
        )

    def test_private_until_the_record_is_accepted_then_stripped(self):
        entity, pk = self.submit(resource="deities", name="Photo Deity")
        url = f"{BASE}/records/{entity.pk}/photos/"
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(url, {}).status_code, 401)
        self.assertEqual(self.post(entity, self.other).status_code, 403)
        self.assertEqual(self.post(entity, self.owner, credit="").status_code, 400)
        res = self.post(entity, self.owner)
        self.assertEqual(res.status_code, 201, res.content)
        media_id = res.data["photos"][0]
        entity.refresh_from_db()
        # The reviewer sees it with the record, through the existing panel.
        self.assertEqual(
            entity.current_revision.data["_photos"][0]["media_id"], media_id
        )
        self.assertGreaterEqual(self.rendition(media_id).status_code, 400)
        self.assertGreaterEqual(self.rendition(media_id, self.other).status_code, 400)
        self.assertEqual(self.rendition(media_id, self.reviewer).status_code, 200)
        # A later edit of the draft keeps the photo.
        self.as_(self.owner).patch(
            f"{CIDOC}/deities/{pk}/", {"description": "x"}, format="json"
        )
        entity.refresh_from_db()
        self.assertEqual(entity.current_revision.data["media"][0]["media_id"], media_id)
        self.accept(entity)
        self.assertEqual(Deity.objects.get(pk=pk).media[0]["media_id"], media_id)
        public = self.rendition(media_id)
        self.assertEqual(public.status_code, 200)
        assert_no_location(self, b"".join(public.streaming_content))
        self.assertEqual(self.post(entity, self.owner).status_code, 400)

    def test_photo_of_a_restricted_record_never_becomes_public(self):
        entity, _ = self.submit("restricted", resource="deities", name="Hidden Deity")
        media_id = self.post(entity, self.owner).data["photos"][0]
        self.accept(entity)
        self.assertEqual(Media.objects.get(pk=media_id).access_tier, "restricted")
        self.assertGreaterEqual(self.rendition(media_id).status_code, 400)

    def test_a_bad_file_is_reported(self):
        entity, _ = self.submit()
        res = self.as_(self.owner).post(
            f"{BASE}/records/{entity.pk}/photos/",
            {"file": SimpleUploadedFile("a.jpg", b"nope"), **photo_meta()},
            format="multipart",
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("file", res.data)


class InscriptionTests(Base):
    def post(self, entity, user, **extra):
        return self.as_(user).post(
            f"{BASE}/records/{entity.pk}/inscriptions/",
            {
                "position": "Base, east face",
                "lines": ["line one", "line two"],
                "reading": "I think it dates the tank",
                "file": jpeg_with_gps(),
                **photo_meta(),
                **extra,
            },
            format="multipart",
        )

    def test_reviewed_before_public_and_reading_kept_apart(self):
        entity, _ = self.submit()
        url = f"{BASE}/records/{entity.pk}/inscriptions/"
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(url, {}).status_code, 401)
        self.assertEqual(self.post(entity, self.other).status_code, 404)
        res = self.post(entity, self.owner)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["lines"], ["line one", "line two"])
        pk, photo = res.data["id"], res.data["photo_id"]
        self.accept(entity)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(url).data["results"], [])
        self.assertEqual(self.client.get(f"{BASE}/photos/{photo}/").status_code, 401)
        review = f"{BASE}/inscriptions/{pk}/review/"
        self.assertEqual(
            self.as_(self.other).post(review, {"decision": "approved"}).status_code, 403
        )
        self.assertEqual(
            self.as_(self.owner).post(review, {"decision": "approved"}).status_code, 403
        )
        self.assertEqual(
            self.as_(self.reviewer).post(review, {"decision": "approved"}).status_code,
            200,
        )
        self.client.force_authenticate(None)
        self.assertEqual(len(self.client.get(url).data["results"]), 1)
        image = self.client.get(f"{BASE}/photos/{photo}/")
        self.assertEqual(image.status_code, 200)
        assert_no_location(self, image.content)

    def test_needs_photo_and_a_line(self):
        entity, _ = self.submit()
        self.assertEqual(self.post(entity, self.owner, lines=[""]).status_code, 400)
        res = self.post(entity, self.owner, file="")
        self.assertEqual(res.status_code, 400)


class FieldNoteTests(Base):
    def create(self, **extra):
        return self.as_(self.owner).post(
            f"{BASE}/field-notes/",
            {
                "text": "Old spout by the lane",
                "latitude": 27.671234,
                "longitude": 85.324567,
                **extra,
            },
            format="multipart",
        )

    def test_private_and_blurred_unless_chosen(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f"{BASE}/field-notes/").status_code, 401)
        self.assertEqual(self.client.post(f"{BASE}/field-notes/", {}).status_code, 401)
        rough = self.create(file=jpeg_with_gps()).data
        self.assertEqual((rough["latitude"], rough["longitude"]), (27.67, 85.32))
        exact = self.create(location_exact="true").data
        self.assertEqual(exact["latitude"], 27.671234)
        self.assertEqual(rough["owner"], "owner")
        self.assertEqual(
            self.as_(self.other).get(f"{BASE}/field-notes/").data["results"], []
        )
        self.assertEqual(
            self.as_(self.other).get(f"{BASE}/field-notes/?all=1").data["results"], []
        )
        self.assertEqual(
            len(
                self.as_(self.reviewer)
                .get(f"{BASE}/field-notes/?all=1")
                .data["results"]
            ),
            2,
        )
        detail = f"{BASE}/field-notes/{rough['id']}/"
        self.assertEqual(self.as_(self.other).delete(detail).status_code, 403)
        photo = f"{BASE}/photos/{rough['photo_id']}/"
        self.assertEqual(self.as_(self.other).get(photo).status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(photo).status_code, 401)
        body = self.as_(self.owner).get(photo)
        assert_no_location(self, body.content)

    def test_convert_by_owner_or_reviewer_credits_the_owner(self):
        note = self.create().data
        url = f"{BASE}/field-notes/{note['id']}/"
        body = {"name": "Lane spout", "category": "monument"}
        self.assertEqual(self.as_(self.other).post(url, body).status_code, 403)
        res = self.as_(self.reviewer).post(url, body)
        self.assertEqual(res.status_code, 201, res.content)
        entity = CulturalEntity.objects.get(pk=res.data["entity_id"])
        self.assertEqual(
            (entity.contributor, entity.status), (self.owner, "pending_review")
        )
        self.assertNotIn("coordinates", entity.current_revision.data)
        self.assertEqual(self.as_(self.owner).post(url, body).status_code, 400)
        self.assertEqual(FieldNote.objects.get().entity, entity)
        self.assertEqual(SupportPhoto.objects.count(), 0)


class SightingTests(Base):
    def setUp(self):
        super().setUp()
        self.festival = Festival.objects.create(name="Indra Jatra", status="accepted")

    def post(self, user, **extra):
        return self.as_(user).post(
            f"{BASE}/sightings/",
            {
                "kind": "festival",
                "id": self.festival.pk,
                "observed_on": timezone.now().date().isoformat(),
                "note": "Chariot went past the square",
                **extra,
            },
            format="multipart",
        )

    def approved(self):
        self.client.force_authenticate(None)
        return self.client.get(f"{BASE}/sightings/?kind=festival&id={self.festival.pk}")

    def test_reviewed_before_public(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(f"{BASE}/sightings/", {}).status_code, 401)
        future = (timezone.now().date() + timedelta(days=30)).isoformat()
        self.assertEqual(self.post(self.owner, observed_on=future).status_code, 400)
        res = self.post(self.owner, file=jpeg_with_gps(), **photo_meta())
        self.assertEqual(res.status_code, 201, res.content)
        pk, photo = res.data["id"], res.data["photo_id"]
        self.assertEqual(self.approved().data["results"], [])
        self.assertEqual(self.client.get(f"{BASE}/photos/{photo}/").status_code, 401)
        self.assertEqual(
            self.client.get(f"{BASE}/sightings/?pending=1").status_code, 401
        )
        self.assertEqual(
            self.as_(self.other).get(f"{BASE}/sightings/?pending=1").status_code, 403
        )
        review = f"{BASE}/sightings/{pk}/review/"
        self.assertEqual(
            self.as_(self.owner).post(review, {"decision": "approved"}).status_code, 403
        )
        self.assertEqual(
            self.as_(self.reviewer).post(review, {"decision": "approved"}).status_code,
            200,
        )
        self.assertEqual(len(self.approved().data["results"]), 1)
        self.assertEqual(self.client.get(f"{BASE}/photos/{photo}/").status_code, 200)
        self.festival.access_tier = "community_only"
        self.festival.save()
        self.assertEqual(self.approved().status_code, 404)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f"{BASE}/photos/{photo}/").status_code, 401)

    def test_reviewer_cannot_approve_their_own(self):
        pk = self.post(self.reviewer).data["id"]
        res = self.as_(self.reviewer).post(
            f"{BASE}/sightings/{pk}/review/", {"decision": "approved"}
        )
        self.assertEqual(res.status_code, 403)

    def test_only_published_observances(self):
        hidden = Festival.objects.create(
            name="Zhidden Jatra", status="accepted", access_tier="restricted"
        )
        self.assertEqual(self.post(self.owner, id=hidden.pk).status_code, 404)
        self.client.force_authenticate(None)
        res = self.client.get(f"{BASE}/observances/?q=Jatra")
        self.assertEqual([r["name"] for r in res.data["results"]], ["Indra Jatra"])


class PublicOutputTests(Base):
    """main's newer public outputs, and its newer record types."""

    def test_restricted_records_are_absent_from_catalog_sitemap_and_facets(self):
        cases = [
            ("persons", "person"),
            ("objects", "object"),
            ("manuscripts", "manuscript"),
            ("documents", "document"),
        ]
        for resource, kind in cases:
            name = f"Zclosed {kind}"
            entity, pk = self.submit("community_only", name=name, resource=resource)
            self.accept(entity)
            self.client.force_authenticate(None)
            ref = f"hg-{kind}-{pk}"
            for url in (
                f"{CIDOC}/public/records/?q=Zclosed&facets=1",
                f"{CIDOC}/public/records/?facets=1",
                f"{CIDOC}/public/record-ids/",
                f"{CIDOC}/public/suggest/?q=Zclosed",
                f"{CIDOC}/search/?q=Zclosed",
                "/api/v1/search/?q=Zclosed",
            ):
                res = self.client.get(url)
                self.assertEqual(res.status_code, 200, url)
                self.assertNotIn(name.encode(), res.content, url)
                self.assertNotIn(f'"{ref}"'.encode(), res.content, url)
            body = self.client.get(f"{CIDOC}/public/records/?q=Zclosed&facets=1").json()
            self.assertEqual(body["results"], [], body)
            self.assertEqual(body.get("total", body.get("count")), 0, body)
            for url in (
                f"{CIDOC}/{resource}/{pk}/",
                f"{CIDOC}/public/records/{ref}/",
                f"{CIDOC}/public/records/{ref}/versions/",
            ):
                self.assertEqual(self.client.get(url).status_code, 404, url)

    def test_nothing_about_a_private_record_class_is_public(self):
        from apps.cidoc_data.models import KumariTenure

        row = KumariTenure.objects.create(name="Zprivate tenure", status="accepted")
        entity = CulturalEntity.objects.create(
            name="Zprivate tenure",
            description="",
            category="ritual",
            status="accepted",
            contributor=self.owner,
            cidoc_content_type=ContentType.objects.get_for_model(KumariTenure),
            cidoc_object_id=row.pk,
        )
        self.as_(self.owner).post(
            f"{BASE}/records/{entity.pk}/oral-accounts/",
            {
                "how_known": "told",
                "speaker_name": "Zname",
                "agreed_to": "publish",
                "naming": "named",
            },
        )
        from apps.heritage_data.models import Activity

        Activity.objects.create(
            entity=entity, user=self.reviewer, activity_type="accepted"
        )
        self.assertFalse(privacy.record_is_public(entity))
        self.assertEqual(
            self.as_(self.other)
            .get(f"{BASE}/records/{entity.pk}/oral-accounts/")
            .status_code,
            404,
        )
        found = self.as_(self.other).get(f"{BASE}/records/?q=Zprivate").data["results"]
        self.assertEqual(found, [])

    def test_record_of_a_closed_project_keeps_its_consent_data_inside(self):
        from apps.heritage_data.models import Project, ProjectEntity

        entity, _ = self.submit(name="Zproject shrine")
        self.accept(entity)
        project = Project.objects.create(
            title="Closed", slug="closed", owner=self.owner, visibility="private"
        )
        ProjectEntity.objects.create(
            project=project, entity=entity, added_by=self.owner
        )
        self.assertFalse(privacy.record_is_public(entity))
