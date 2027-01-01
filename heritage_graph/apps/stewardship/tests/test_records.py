import tempfile

from apps.cidoc_data.models import ArchitecturalStructure, HeritageAssertion, Person
from apps.contributor_support.privacy import exclude_restricted_wrappers
from apps.graph import open_data
from apps.graph.kg_engine.engine import get_kg_engine
from apps.graph.kg_engine.uris import GraphPartition, resource_uri_for_instance
from apps.heritage_data.models import CulturalEntity
from apps.stewardship.models import AdminAction, RecordHide, TakedownReport
from apps.stories.models import Story
from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.test import override_settings

from .base import API, StewardshipTestCase

_STORE = tempfile.mkdtemp(prefix="hg_stewardship_oxigraph_")

LIVE_GRAPH = override_settings(
    OXIGRAPH_STORE_PATH=_STORE,
    RDF_SYNC_ENABLED=True,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)


def _temple(name="Zztemple of Testing", **extra):
    return ArchitecturalStructure.objects.create(name=name, status="accepted", **extra)


@LIVE_GRAPH
class TakedownTest(StewardshipTestCase):
    def setUp(self):
        super().setUp()
        with self.captureOnCommitCallbacks(execute=True):
            self.temple = _temple()
            self.person = Person.objects.create(
                name="Zzbuilder Person", status="accepted"
            )
            ct = ContentType.objects.get_for_model
            HeritageAssertion.objects.create(
                content_type=ct(Person),
                object_id=self.person.pk,
                object_content_type=ct(ArchitecturalStructure),
                object_object_id=self.temple.pk,
                asserted_property="relationship.built",
                reconciliation_status="accepted",
                contributed_by="someone",
                confidence="certain",
            )
        self.ref = f"hg-structure-{self.temple.pk}"

    def in_graph(self):
        """Triples of the public graph that mention the temple, either end."""
        uri = resource_uri_for_instance(self.temple)
        graph = GraphPartition.PUBLIC.uri()
        return [
            t
            for t in get_kg_engine().store.iter_named_graph_triples(graph)
            if uri in (t[0], t[2])
        ]

    def public_api(self):
        return (
            self.anonymous()
            .get(f"/api/v1/cidoc/public/records/{self.ref}/")
            .status_code
        )

    def searchable(self):
        body = self.anonymous().get("/api/v1/search/?q=Zztemple").json()
        return "Zztemple" in str(body.get("results"))

    def report(self, client=None, **extra):
        data = {
            "record": self.ref,
            "concern": "cultural",
            "explanation": "This should not be public.",
            "contact": "reporter@example.org",
            **extra,
        }
        return (client or self.anonymous()).post(API + "/reports/", data, format="json")

    def test_anyone_can_report_and_nothing_is_hidden(self):
        response = self.report()
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(self.report(self.as_user(self.member)).status_code, 201)
        self.assertEqual(self.public_api(), 200)
        self.temple.refresh_from_db()
        self.assertEqual(self.temple.access_tier, "public")

    def test_only_published_records_can_be_reported(self):
        draft = ArchitecturalStructure.objects.create(
            name="Draft", status="pending_review"
        )
        self.assertEqual(
            self.report(record=f"hg-structure-{draft.pk}").status_code, 400
        )
        self.assertEqual(self.report(concern="nope").status_code, 400)
        self.assertEqual(self.report(explanation="short").status_code, 400)

    def test_reports_are_rate_limited(self):
        codes = [self.report().status_code for _ in range(6)]
        self.assertEqual(codes[-1], 429)
        self.assertEqual(codes[:5], [201] * 5)

    def test_contacts_only_for_staff_and_curators(self):
        self.report()
        self.assert_closed_to("/reports/", [self.member])
        for user in (self.staff, self.curator):
            row = self.as_user(user).get(API + "/reports/").json()["results"][0]
            self.assertEqual(row["contact"], "reporter@example.org")
        log_text = str(self.as_user(self.curator).get(API + "/log/").json())
        self.assertNotIn("reporter@example.org", log_text)

    def test_triage_needs_a_reason_to_dismiss(self):
        self.report()
        url = f"{API}/reports/{TakedownReport.objects.get().pk}/triage/"
        client = self.as_user(self.curator)
        self.assertEqual(
            client.post(url, {"status": "dismissed"}, format="json").status_code, 400
        )
        self.assertEqual(
            client.post(
                url, {"status": "dismissed", "note": "Checked"}, format="json"
            ).status_code,
            200,
        )
        self.assertTrue(AdminAction.objects.filter(action="report_dismissed").exists())

    def test_hide_removes_record_from_api_search_and_graph_then_restore_returns_it(
        self,
    ):
        self.assertEqual(self.public_api(), 200)
        self.assertTrue(self.searchable())
        self.assertTrue(
            any(
                t[0] != resource_uri_for_instance(self.temple) for t in self.in_graph()
            ),
            "the incoming edge should be published before hiding",
        )
        self.report()
        report = TakedownReport.objects.get()
        url = f"{API}/reports/{report.pk}/hide/"
        self.assertEqual(
            self.as_user(self.member)
            .post(url, {"reason": "x"}, format="json")
            .status_code,
            403,
        )
        self.assertEqual(
            self.as_user(self.curator).post(url, {}, format="json").status_code, 400
        )
        with self.captureOnCommitCallbacks(execute=True):
            response = self.as_user(self.curator).post(
                url, {"reason": "Community asked"}, format="json"
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "actioned")
        self.assertEqual(self.public_api(), 404)
        self.assertFalse(self.searchable())
        self.assertEqual(self.in_graph(), [])

        hide = RecordHide.objects.get()
        with self.captureOnCommitCallbacks(execute=True):
            response = self.as_user(self.staff).post(
                f"{API}/hides/{hide.pk}/restore/", {"reason": "Resolved"}, format="json"
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.public_api(), 200)
        self.assertTrue(self.searchable())
        self.assertTrue(self.in_graph())
        self.assertEqual(
            set(AdminAction.objects.values_list("action", flat=True)),
            {"report_filed", "record_hidden", "report_actioned", "record_restored"},
        )

    def test_an_ordinary_save_cannot_undo_a_hide(self):
        self.as_user(self.staff).post(
            API + "/hides/",
            {
                "record_type": "architecturalstructure",
                "record_id": self.temple.pk,
                "reason": "Family asked",
            },
            format="json",
        )
        self.assertEqual(RecordHide.objects.count(), 1)
        record = type(self.temple).objects.get(pk=self.temple.pk)
        record.access_tier = "public"
        record.save()
        record.refresh_from_db()
        self.assertEqual(record.access_tier, "restricted")
        # Again on the same object, now that it has been refreshed.
        record.access_tier = "public"
        record.save()
        record.refresh_from_db()
        self.assertEqual(record.access_tier, "restricted")
        self.assertEqual(self.public_api(), 404)

    def test_hiding_withdraws_stories_and_empties_the_cached_dump(self):
        def story(slug, **extra):
            return Story.objects.create(
                slug=slug,
                subject_label="x",
                subject_class="x",
                facts_hash=slug,
                **extra,
            )

        told = story("told", subject_ref=self.ref)
        mentions = story(
            "mentions", subject_ref="hg-person-999", packet={"target": {"id": self.ref}}
        )
        unrelated = story("unrelated", subject_ref=self.ref + "9")
        with tempfile.TemporaryDirectory() as folder:
            with override_settings(GRAPH_SNAPSHOT_DIR=folder):
                open_data.build_snapshot()
                with self.captureOnCommitCallbacks(execute=True):
                    self.as_user(self.staff).post(
                        API + "/hides/",
                        {
                            "record_type": "architecturalstructure",
                            "record_id": self.temple.pk,
                            "reason": "r",
                        },
                        format="json",
                    )
                _info, dump = open_data.snapshot()
                self.assertNotIn(
                    resource_uri_for_instance(self.temple), dump.read_text("utf-8")
                )
        for row, status in (
            (told, "withdrawn"),
            (mentions, "withdrawn"),
            (unrelated, "published"),
        ):
            row.refresh_from_db()
            self.assertEqual(row.status, status, row.slug)
        anonymous = self.anonymous()
        self.assertEqual(anonymous.get("/api/v1/stories/told/").status_code, 404)

    def test_tightening_in_the_console_takes_effect_everywhere(self):
        url = f"{API}/records/architecturalstructure.{self.temple.pk}/access/"
        with self.captureOnCommitCallbacks(execute=True):
            response = self.as_user(self.curator).post(
                url, {"access_tier": "community_only", "reason": "Asked"}, format="json"
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.public_api(), 404)
        self.assertFalse(self.searchable())
        self.assertEqual(self.in_graph(), [])

    def outputs(self):
        """Every anonymous catalog output that could still name the temple."""
        cache.clear()
        client = self.anonymous()

        def get(path):
            return client.get("/api/v1/cidoc/public/" + path)

        listing = get("records/?category=monuments&facets=1").json()
        person = get(f"records/hg-person-{self.person.pk}/")
        self.assertEqual(person.status_code, 200)
        return {
            "sitemap ids": self.ref in str(get("record-ids/").json()),
            "listing": self.temple.name in str(listing["results"]),
            "facets": "Zztype" in str(listing.get("facets")),
            "suggest": self.temple.name in str(get("suggest/?q=Zztemple").json()),
            "versions": get(f"records/{self.ref}/versions/").status_code == 200,
            "linked record": self.temple.name in str(person.json()),
            "featured": self.temple.name
            in str(client.get("/api/v1/cidoc/featured/").json()),
        }, listing.get("total", listing.get("count"))

    def test_hide_and_tighten_leave_every_public_catalog_output(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.temple.structure_type = "Zztype"
            self.temple.save()
        before, total = self.outputs()
        for name in (
            "sitemap ids",
            "listing",
            "facets",
            "suggest",
            "versions",
            "linked record",
        ):
            self.assertTrue(before[name], f"{name} should show the temple first")
        url = f"{API}/records/architecturalstructure.{self.temple.pk}/access/"
        hide = {
            "record_type": "architecturalstructure",
            "record_id": self.temple.pk,
            "reason": "r",
        }
        tighten = {"access_tier": "community_only", "reason": "r"}
        for label, path, body in (
            ("hidden", API + "/hides/", hide),
            ("tightened", url, tighten),
        ):
            with self.captureOnCommitCallbacks(execute=True):
                response = self.as_user(self.staff).post(path, body, format="json")
            self.assertIn(response.status_code, (200, 201), response.content)
            after, now = self.outputs()
            self.assertEqual([k for k, shown in after.items() if shown], [], label)
            self.assertEqual(now, total - 1, label)
            with self.captureOnCommitCallbacks(execute=True):
                client = self.as_user(self.staff)
                row = RecordHide.objects.filter(restored_at__isnull=True).first()
                if row:
                    back = client.post(
                        f"{API}/hides/{row.pk}/restore/", {"reason": "r"}, format="json"
                    )
                else:
                    public = {"access_tier": "public", "reason": "r"}
                    back = client.post(url, public, format="json")
            self.assertEqual(back.status_code, 200, back.content)
            self.assertTrue(
                self.outputs()[0]["listing"], "restore should bring it back"
            )

    def test_saving_the_entity_wrapper_does_not_put_a_hidden_record_back(self):
        with self.captureOnCommitCallbacks(execute=True):
            entity = CulturalEntity.objects.create(
                name=self.temple.name,
                description="d",
                category="monument",
                status="accepted",
                contributor=self.member,
                cidoc_content_type=ContentType.objects.get_for_model(
                    ArchitecturalStructure
                ),
                cidoc_object_id=self.temple.pk,
            )
        with self.captureOnCommitCallbacks(execute=True):
            self.as_user(self.staff).post(
                API + "/hides/",
                {
                    "record_type": "architecturalstructure",
                    "record_id": self.temple.pk,
                    "reason": "r",
                },
                format="json",
            )
        with self.captureOnCommitCallbacks(execute=True):
            entity.save()
        self.assertEqual(self.in_graph(), [])

    def test_entity_filter_drops_wrappers_of_restricted_records(self):
        entity = CulturalEntity.objects.create(
            name="w",
            description="d",
            category="monument",
            status="accepted",
            contributor=self.member,
            cidoc_content_type=ContentType.objects.get_for_model(
                ArchitecturalStructure
            ),
            cidoc_object_id=self.temple.pk,
        )
        everything = CulturalEntity.objects.all()
        other = self.curator.__class__.objects.create_user(
            "other@test.example", password="x"
        )
        self.assertIn(entity, exclude_restricted_wrappers(everything, other))
        ArchitecturalStructure.objects.filter(pk=self.temple.pk).update(
            access_tier="restricted"
        )
        for viewer, visible in (
            (None, False),
            (other, False),
            (self.member, True),
            (self.curator, True),
            (self.staff, True),
        ):
            self.assertEqual(
                entity in exclude_restricted_wrappers(everything, viewer),
                visible,
                viewer,
            )


class SensitivityConsoleTest(StewardshipTestCase):
    def setUp(self):
        super().setUp()
        self.temple = _temple()
        self.url = f"{API}/records/architecturalstructure.{self.temple.pk}/access/"

    def change(self, user, **data):
        return self.as_user(user).post(self.url, data, format="json")

    def test_stewards_only(self):
        self.assert_closed_to("/records/", [self.member])
        self.assertEqual(
            self.change(self.member, access_tier="restricted", reason="r").status_code,
            403,
        )

    def test_list_and_change(self):
        self.assertEqual(
            self.as_user(self.curator).get(API + "/records/").json()["count"], 0
        )
        self.assertEqual(
            self.change(self.curator, access_tier="restricted").status_code, 400
        )
        self.assertEqual(
            self.change(self.curator, access_tier="secret", reason="r").status_code, 400
        )
        self.assertEqual(
            self.change(
                self.curator, access_tier="sensitive_indigenous", reason="r"
            ).status_code,
            400,
        )
        response = self.change(
            self.curator,
            access_tier="community_only",
            care_labels=["TK Attribution"],
            reason="Asked",
        )
        self.assertEqual(response.status_code, 200, response.content)
        for query in (
            "",
            "?tier=community_only",
            "?care=Attribution",
            "?care=any&q=Zztemple&type=architecturalstructure",
        ):
            rows = self.client.get(API + "/records/" + query).json()
            self.assertEqual(rows["count"], 1, query)
        self.assertEqual(
            self.client.get(API + "/records/?tier=public").json()["count"], 0
        )
        self.assertEqual(
            AdminAction.objects.get().details["to"]["access_tier"], "community_only"
        )
        self.assertEqual(
            self.anonymous()
            .get(f"/api/v1/cidoc/public/records/hg-structure-{self.temple.pk}/")
            .status_code,
            404,
        )

    def test_paging_across_types(self):
        _temple("b", access_tier="restricted")
        Person.objects.create(name="c", access_tier="restricted")
        client = self.as_user(self.staff)
        first = client.get(API + "/records/?limit=1").json()
        second = client.get(API + "/records/?limit=1&offset=1").json()
        self.assertEqual((first["count"], second["count"]), (2, 2))
        self.assertNotEqual(first["results"][0]["label"], second["results"][0]["label"])

    def test_a_hidden_record_cannot_be_reopened_here(self):
        self.as_user(self.staff).post(
            API + "/hides/",
            {
                "record_type": "architecturalstructure",
                "record_id": self.temple.pk,
                "reason": "r",
            },
            format="json",
        )
        self.assertEqual(
            self.change(self.staff, access_tier="public", reason="r").status_code, 400
        )
