"""Records that more than one dataset states, and records a re-import must not touch.

All names and records here are made up.

Run:
    cd heritage_graph
    python manage.py test apps.dataset_submissions.tests.test_row_support
"""

import importlib
from unittest import mock

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    DataSource,
    Deity,
    Guthi,
    HeritageAssertion,
    Manuscript,
    Person,
)
from django.apps import apps as django_apps
from django.test import override_settings
from rest_framework.test import APITestCase

from .. import services, storage, withdrawal
from ..models import (
    DatasetRowState,
    DatasetRowSupport,
    DatasetSubmission,
    SubmissionStatus,
)
from . import test_catalog_sync_api as sync
from .test_catalog_sync_api import _TMP_STORE, CC0, CC_BY_SA, HEAD, PUBLIC, R, URL
from .test_upload_api import CC_BY

TTL_HEAD = HEAD + (
    "@prefix dct: <http://purl.org/dc/terms/> .\n"
    "@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n"
    "@prefix hgd: <https://cair-nepal.org/heritagegraph/dataset/> .\n"
)
E22 = "crm:E22_Human-Made_Object"
DEITY = f"{R}/deity/test-deity"


def ttl(body: str) -> bytes:
    return (TTL_HEAD + body).encode()


def deity(extra: str = "", name: str = "Test Deity") -> bytes:
    return ttl(f'<{DEITY}> a hg:Deity ; rdfs:label "{name}"@en {extra} .\n')


def temple(extra: str = "") -> bytes:
    return ttl(
        f'<{R}/structure/test-temple> a hg:ArchitecturalStructure ; rdfs:label "Test Temple"@en {extra} .\n'
    )


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=True,
    OXIGRAPH_STORE_PATH=_TMP_STORE,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)
class RowSupportTests(APITestCase):
    setUp = sync.CatalogSyncApiTests.setUp
    upload = sync.CatalogSyncApiTests.upload
    approve = sync.CatalogSyncApiTests.approve
    publish = sync.CatalogSyncApiTests.publish
    records = sync.CatalogSyncApiTests.records
    record_named = sync.CatalogSyncApiTests.record_named

    def withdraw(self, data):
        withdrawal.unpublish(DatasetSubmission.objects.get(pk=data["id"]))

    def import_report(self, data):
        report = DatasetSubmission.objects.get(pk=data["id"]).validation_report
        return report["import_report"]

    # -- a re-import does not republish --------------------------------------

    def test_a_re_import_leaves_records_that_are_not_public(self):
        for status, tier in (("draft", "public"), ("rejected", "public"), ("accepted", "org_only")):
            with self.subTest(status=status, tier=tier):
                self.publish(deity(), title=f"List {status} {tier}")
                Deity.objects.update(status=status, access_tier=tier, note="")
                again = self.publish(deity(' ; crm:P3_has_note "New text."'), title="Again")
                row = Deity.objects.get()
                self.assertEqual((row.status, row.access_tier, row.note), (status, tier, ""))
                self.assertEqual(self.import_report(again)["left_alone"]["items"], [DEITY])
                Deity.objects.all().delete()

    def test_only_a_correction_of_a_withdrawn_dataset_brings_its_record_back(self):
        first = self.publish(deity(), title="Test list")
        self.withdraw(first)
        other = self.publish(deity(' ; crm:P3_has_note "Other."'), title="Another list")
        self.assertEqual(Deity.objects.get().status, "draft")
        self.assertEqual(self.import_report(other)["left_alone"]["count"], 1)
        fixed = self.publish(
            deity(' ; crm:P3_has_note "Corrected."'), title="Test list", resubmission_of=first["id"]
        )
        row = Deity.objects.get()
        self.assertEqual((row.status, row.note), ("accepted", "Corrected."))
        self.assertEqual(self.import_report(fixed)["restored"]["count"], 1)

    # -- support per row -----------------------------------------------------

    def test_withdrawing_hands_a_record_on_and_the_last_withdrawal_unpublishes_it(self):
        first = self.publish(deity(' ; crm:P3_has_note "First."'), title="First list")
        second = self.publish(deity(' ; crm:P3_has_note "Second."'), title="Second list")
        again = self.publish(deity(' ; crm:P3_has_note "Second, again."'), title="Second list")
        self.assertEqual(Deity.objects.count(), 1)
        self.withdraw(first)
        row = Deity.objects.get()
        self.assertEqual((row.status, row.note), ("accepted", "Second, again."))
        self.withdraw(again)
        row.refresh_from_db()
        self.assertEqual((row.status, row.note), ("accepted", "Second."))
        self.withdraw(second)
        row.refresh_from_db()
        self.assertEqual(row.status, "draft")

    def test_the_backfill_supports_records_imported_before_it(self):
        first = self.publish(deity(' ; crm:P3_has_note "First."'), title="First list")
        second = self.publish(deity(' ; crm:P3_has_note "Second."'), title="Second list")
        DatasetRowSupport.objects.all().delete()
        DatasetRowState.objects.all().delete()
        row = Deity.objects.get()
        row.source = DataSource.objects.get(pid__endswith=second["id"])
        row.note = "Second."
        row.save()
        migration = importlib.import_module(
            "apps.dataset_submissions.migrations.0009_backfill_row_support"
        )
        migration.backfill(django_apps, None)
        self.assertEqual(DatasetRowSupport.objects.count(), 2)
        self.withdraw(second)
        row.refresh_from_db()
        self.assertEqual((row.status, row.note), ("accepted", "First."))
        self.withdraw(first)
        row.refresh_from_db()
        self.assertEqual(row.status, "draft")

    def test_a_curators_record_gets_its_own_text_back(self):
        row = Deity.objects.create(name="Test Deity", note="Curator text.", status="accepted", contributor="x")
        body = ttl(f'<{R}/deity/{row.pk}> a hg:Deity ; rdfs:label "Test Deity"@en ; crm:P3_has_note "File." .\n')
        data = self.publish(body)
        self.withdraw(data)
        row.refresh_from_db()
        self.assertEqual((row.status, row.note), ("accepted", "Curator text."))

    # -- licences and order --------------------------------------------------

    def shared(self, order):
        files = {
            "open": (temple(' ; dct:created "1700" ; dct:spatial "Test Ward"'), CC_BY, "Open list"),
            "sharealike": (temple(' ; crm:P3_has_note "Share-alike text."'), CC_BY_SA, "Wiki list"),
        }
        for name in order:
            body, licence, title = files[name]
            self.publish(body, licence=licence, title=title)
        row = ArchitecturalStructure.objects.get()
        record = self.record_named("Test Temple")
        return row, record

    def test_share_alike_text_is_kept_apart_under_its_own_licence(self):
        results = []
        for order in (("open", "sharealike"), ("sharealike", "open")):
            row, record = self.shared(order)
            self.assertEqual((row.note, row.location_name, row.construction_date), ("", "Test Ward", "1700"))
            self.assertEqual(row.source.license_iri, CC_BY)
            (apart,) = record["also_stated"]
            self.assertEqual((apart["source"], apart["licence_url"]), ("Wiki list", CC_BY_SA))
            self.assertEqual(apart["facts"], [{"label": "Note", "value": "Share-alike text."}])
            self.assertEqual({s["name"] for s in record["sources"]} >= {"Open list", "Wiki list"}, True)
            results.append((row.note, row.location_name, record["licence"]["name"], apart["facts"]))
            ArchitecturalStructure.objects.all().delete()
        self.assertEqual(results[0], results[1])

    def test_a_cc0_dataset_fills_what_the_primary_leaves_empty(self):
        self.publish(temple(' ; dct:created "1700" ; dct:spatial "Test Ward"'), title="Open list")
        self.publish(temple(' ; crm:P3_has_note "Free text."'), licence=CC0, title="Free list")
        row = ArchitecturalStructure.objects.get()
        self.assertEqual(row.note, "Free text.")
        self.assertIn("Free list", row.field_sources["note"])
        self.assertEqual(self.record_named("Test Temple")["also_stated"], [])

    # -- curator edits -------------------------------------------------------

    def test_a_field_a_curator_changed_is_kept_and_listed(self):
        self.publish(deity(' ; crm:P3_has_note "First."'), title="List")
        row = Deity.objects.get()
        row.note = "Curator's correction."
        row.save()
        again = self.publish(deity(' ; crm:P3_has_note "Second."', name="Test Deity II"), title="List")
        row.refresh_from_db()
        self.assertEqual((row.note, row.name), ("Curator's correction.", "Test Deity II"))
        self.assertEqual(
            self.import_report(again)["curator_kept"]["items"], [{"iri": DEITY, "fields": ["note"]}]
        )

    # -- private content -----------------------------------------------------

    def post(self, body: bytes, url=URL):
        from django.core.files.uploadedfile import SimpleUploadedFile

        self.client.force_authenticate(self.user)
        return self.client.post(
            url,
            {
                "title": "Test",
                "institution": "Test Museum",
                "licence": CC_BY,
                "file": SimpleUploadedFile("p.ttl", body),
            },
            format="multipart",
        )

    def private_files(self):
        yield ttl(
            f'<{R}/kumaritenure/t1> a hg:KumariTenure ; rdfs:label "Zprivate tenure" .\n'
            f'<{R}/person/other> a crm:E21_Person ; rdfs:label "Test Other"@en .\n'
        )
        yield ttl(f'<{R}/person/other> a crm:E21_Person ; rdfs:label "Zprivate"@en ; hg:enthroned_through "x" .\n')

    def test_a_file_with_private_content_is_refused_whole(self):
        for body in self.private_files():
            for url in (URL, f"{URL}validate/"):
                response = self.post(body, url)
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(response.data["error"], "private_content")
                self.assertNotIn("Zprivate", str(response.data))
        self.assertEqual(DatasetSubmission.objects.count(), 0)

    def test_background_validation_keeps_nothing_of_a_private_file(self):
        with self.settings(DATASET_BACKGROUND_VALIDATION_MIN_BYTES=1):
            response = self.post(next(self.private_files()))
        self.assertEqual(response.status_code, 202 if response.status_code == 202 else 201, response.data)
        submission = DatasetSubmission.objects.get()
        with mock.patch.object(storage, "delete_original", wraps=storage.delete_original) as deleted:
            services.validate_one(submission)
        submission.refresh_from_db()
        self.assertEqual(submission.status, SubmissionStatus.VALIDATION_FAILED)
        deleted.assert_any_call(submission.storage_key)
        self.assertNotIn("Zprivate", str(submission.validation_report))

    # -- other names, long names, living people -------------------------------

    def test_other_names_are_kept_shown_and_searched(self):
        self.publish(
            ttl(
                f'<{R}/manuscript/test-ms> a {E22} ; rdfs:label "Test Text"@en ;'
                ' skos:altLabel "Zweite Name", "Test Text" .\n'
                + temple(' ; skos:altLabel "Old Test Shrine"').decode().split(TTL_HEAD)[1]
            )
        )
        self.assertEqual(Manuscript.objects.get().alternate_names, "Zweite Name")
        record = self.record_named("Test Temple")
        self.assertIn({"label": "Also known as", "value": "Old Test Shrine"}, record["facts"])
        found = self.records(q="Zweite")["results"]
        self.assertEqual([r["name"] for r in found], ["Test Text"])

    def test_a_name_cut_to_the_column_is_reported(self):
        data = self.publish(deity(name="Test " + "a" * 300))
        cut = self.import_report(data)["cut"]["items"]
        self.assertEqual(cut, [{"iri": DEITY, "fields": ["name"]}])

    def test_people_of_a_late_manuscript_are_not_imported(self):
        body = "".join(
            f'<{R}/manuscript/m{year}> a {E22} ; rdfs:label "Test Ms {year}"@en ; dct:created "{year}" ;'
            f" hgd:scribe <{R}/person/p{year}> .\n"
            f'<{R}/person/p{year}> a crm:E21_Person ; rdfs:label "Test Scribe {year}"@en .\n'
            for year in (1900, 1950)
        )
        self.publish(ttl(body))
        self.assertEqual([p.name for p in Person.objects.all()], ["Test Scribe 1900"])
        self.assertEqual(
            list(HeritageAssertion.objects.values_list("asserted_property", flat=True)),
            ["relationship.scribe"],
        )
        record = self.record_named("Test Ms 1900")
        self.assertEqual([g["label"] for g in record["relation_groups"]], ["Scribe"])

    # -- what readers see ----------------------------------------------------

    def test_the_source_reads_as_a_dataset_not_a_field_survey(self):
        data = self.publish(deity(), title="Test catalogue (part 2 of 3)")
        source = self.record_named("Test Deity")["sources"][0]
        self.assertEqual((source["name"], source["source_type"]), ("Test catalogue", "Web Resource"))
        sha = DatasetSubmission.objects.get(pk=data["id"]).sha256
        self.assertNotIn(sha, str(source))
        self.assertNotIn(data["id"], source["citation"])

    def test_an_internal_address_is_replaced_by_a_title_or_left_out(self):
        work = f"{R}/document/test-book"
        self.publish(ttl(f'<{work}> a crm:E73_Information_Object ; rdfs:label "Test Book"@en .\n'))
        inside = "https://cair-nepal.org/heritagegraph/np/test-books/"
        self.publish(deity(f' ; dct:source "{inside}test-book", "{inside}unknown"'), title="Cites")
        row = Deity.objects.get()
        self.assertEqual(row.source_citation, "Test Book")

    def test_a_guthis_place_fills_its_column_and_its_type_reads_in_words(self):
        self.publish(
            ttl(
                f'<{R}/guthi/test-guthi> a hg:Guthi ; rdfs:label "Test Guthi"@en ;'
                ' hg:guthiType "TempleGuthi" ; crm:P3_has_note "Place: Test Ward", "Duties: Test." .\n'
            )
        )
        row = Guthi.objects.get()
        self.assertEqual((row.location, row.note), ("Test Ward", "Duties: Test."))
        record = self.record_named("Test Guthi")
        self.assertEqual(record["type"], "Temple Guthi")

    def test_an_object_page_has_its_facts(self):
        self.publish(
            ttl(f'<{R}/object/test-bowl> a {E22} ; rdfs:label "Test Bowl"@en ; crm:P45_consists_of "copper" .\n')
        )
        from apps.cidoc_data.entity_page import build_entity_page
        from apps.cidoc_data.models import HeritageObject

        page = build_entity_page(HeritageObject.objects.get(), mock.Mock(user=self.mod))
        facts = next(s for s in page["sections"] if s["type"] == "facts")["data"]["items"]
        self.assertIn(("Material", "copper"), [(f["label"], f["display"]) for f in facts])
