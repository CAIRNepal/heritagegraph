import shutil
import tempfile

from apps.cidoc_data.models import ArchitecturalStructure, DataSource, HeritageAssertion
from apps.heritage_data.models import CulturalEntity
from apps.stories.models import Story
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

User = get_user_model()
BASE = "/api/v1/data/contributor-aids/"


def structure(name, **extra):
    fields = {"name": name, "status": "accepted", "contributor": "someone", **extra}
    return ArchitecturalStructure.objects.create(**fields)


def wrap(record, user, status="accepted"):
    return CulturalEntity.objects.create(
        name=record.name,
        description="",
        category="monument",
        status=status,
        contributor=user,
        cidoc_content_type=ContentType.objects.get_for_model(record),
        cidoc_object_id=record.pk,
    )


class ContributorAidsTests(APITestCase):
    def setUp(self):
        self.me = User.objects.create_user(email="me@example.org")
        self.other = User.objects.create_user(email="other@example.org")

    def test_anonymous_is_refused_everywhere(self):
        for path in (
            "record-access/?refs=hg-structure-1",
            "places/?lat=27.7&lng=85.3",
            "statement/",
            "where-used/",
        ):
            self.assertIn(self.client.get(BASE + path).status_code, (401, 403), path)

    def test_record_access_says_who_can_edit_and_hides_unpublished(self):
        theirs = structure("Theirs")
        mine = structure("Mine", contributor=self.me.username)
        hidden = structure("Hidden", status="pending_review")
        entity = wrap(theirs, self.other)
        wrap(mine, self.me, status="pending_review")
        self.client.force_authenticate(self.me)
        refs = ",".join(f"hg-structure-{r.pk}" for r in (theirs, mine, hidden))
        # Content types are looked up once and then cached.
        self.client.get(BASE + "record-access/", {"refs": refs})
        with self.assertNumQueries(3):
            data = self.client.get(BASE + "record-access/", {"refs": refs}).data[
                "results"
            ]
        self.assertNotIn(f"hg-structure-{hidden.pk}", data)
        self.assertEqual(
            data[f"hg-structure-{theirs.pk}"]["entity_id"], str(entity.entity_id)
        )
        self.assertFalse(data[f"hg-structure-{theirs.pk}"]["can_edit"])
        self.assertTrue(data[f"hg-structure-{mine.pk}"]["can_edit"])
        self.assertIsNone(data[f"hg-structure-{mine.pk}"]["entity_id"])
        self.assertEqual(self.client.get(BASE + "record-access/").status_code, 400)

    def test_places_returns_only_published_records_in_the_box(self):
        near = structure("Near", point="27.71, 85.32")
        structure("Far", point="28.9, 83.0")
        structure("Draft", point="27.71, 85.32", status="draft")
        self.client.force_authenticate(self.me)
        rows = self.client.get(BASE + "places/", {"lat": "27.7", "lng": "85.3"}).data[
            "results"
        ]
        self.assertEqual([r["pk"] for r in rows], [near.pk])
        for bad in ({}, {"lat": "nan", "lng": "1"}, {"lat": "200", "lng": "1"}):
            self.assertEqual(self.client.get(BASE + "places/", bad).status_code, 400)

    def test_statement_lists_only_your_published_work(self):
        done = wrap(structure("Done"), self.me)
        wrap(structure("Waiting"), self.me, status="pending_review")
        wrap(structure("Not mine"), self.other)
        self.client.force_authenticate(self.me)
        data = self.client.get(BASE + "statement/").data
        self.assertEqual([i["id"] for i in data["items"]], [str(done.entity_id)])
        self.assertIsNone(data["items"][0]["published_at"])
        self.assertFalse(data["truncated"])

    def test_where_used_follows_only_accepted_links_to_published_records(self):
        source = DataSource.objects.create(
            name="My book", source_type="published", contributed_by=self.me
        )
        cited, waiting = structure("Cites me"), structure("Pending claim")
        ct = ContentType.objects.get_for_model(ArchitecturalStructure)
        for record, state in ((cited, "accepted"), (waiting, "pending")):
            HeritageAssertion.objects.create(
                content_type=ct,
                object_id=record.pk,
                source=source,
                asserted_property="construction_date",
                asserted_value="1600",
                reconciliation_status=state,
                confidence="likely",
            )
        Story.objects.create(
            slug="a-story",
            subject_ref=f"hg-structure-{cited.pk}",
            subject_label="Cites me",
            subject_class="ArchitecturalStructure",
            facts_hash="x",
        )
        mine = structure("Added by me")
        wrap(mine, self.me)
        Story.objects.create(
            slug="mine",
            subject_ref=f"hg-structure-{mine.pk}",
            subject_label="Added by me",
            subject_class="ArchitecturalStructure",
            facts_hash="y",
        )

        self.client.force_authenticate(self.me)
        data = self.client.get(BASE + "where-used/").data
        self.assertEqual([r["name"] for r in data["records"]], ["Cites me"])
        self.assertEqual(data["records"][0]["sources"], ["My book"])
        self.assertEqual({s["slug"] for s in data["stories"]}, {"a-story", "mine"})

        self.client.force_authenticate(self.other)
        data = self.client.get(BASE + "where-used/").data
        self.assertEqual(data, {"records": [], "stories": []})

    def test_description_gap_counts_records_with_no_summary_at_all(self):
        structure("Bare", description="", note="")
        structure("Noted", description="", note="Seen in 2001")
        data = self.client.get(
            "/api/v1/graph/gaps/", {"kind": "structure", "field": "description"}
        ).data
        self.assertEqual([r["name"] for r in data["results"]], ["Bare"])

    def test_a_source_file_can_be_uploaded(self):
        root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, root, True)
        self.client.force_authenticate(self.me)
        with override_settings(MEDIA_ROOT=root):
            response = self.client.post(
                "/api/v1/cidoc/data_sources/",
                {
                    "name": "Spoken account",
                    "source_type": "oral_history",
                    "uploaded_file": SimpleUploadedFile("a.webm", b"abc", "audio/webm"),
                },
                format="multipart",
            )
        self.assertEqual(response.status_code, 201, response.content)
