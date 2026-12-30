"""Records that more than one dataset states, and records a re-import must not touch.

All names and records here are made up.

Run:
    cd heritage_graph
    python manage.py test apps.dataset_submissions.tests.test_row_support
"""

import importlib
from io import StringIO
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
from apps.graph.kg_engine.store import KnowledgeGraphStore
from django.apps import apps as django_apps
from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from .. import catalog_sync, services, storage, withdrawal
from ..models import (
    DatasetRowState,
    DatasetRowSupport,
    DatasetSubmission,
    DatasetWithdrawalRequest,
    SubmissionStatus,
    WithdrawalStatus,
)
from . import test_catalog_sync_api as sync
from .test_catalog_sync_api import _TMP_STORE, CC0, CC_BY_SA, HEAD, URL, R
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
        other = self.publish(deity(' ; crm:P3_has_note "Other."'), title="Zed list")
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


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=True,
    OXIGRAPH_STORE_PATH=_TMP_STORE,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)
class ReReviewTests(APITestCase):
    """Curator edits, records from before the support table, and withdrawal."""

    setUp = sync.CatalogSyncApiTests.setUp
    upload = sync.CatalogSyncApiTests.upload
    approve = sync.CatalogSyncApiTests.approve
    publish = sync.CatalogSyncApiTests.publish
    records = sync.CatalogSyncApiTests.records
    record_named = sync.CatalogSyncApiTests.record_named
    withdraw = RowSupportTests.withdraw
    import_report = RowSupportTests.import_report

    def note(self, text, name="Test Deity"):
        return deity(f' ; crm:P3_has_note "{text}"', name=name)

    def edit(self, **values):
        row = Deity.objects.get()
        for name, value in values.items():
            setattr(row, name, value)
        row.save()

    def backfill(self):
        DatasetRowSupport.objects.all().delete()
        DatasetRowState.objects.all().delete()
        importlib.import_module(
            "apps.dataset_submissions.migrations.0009_backfill_row_support"
        ).backfill(django_apps, None)

    def as_the_old_importer_left_it(self, data, **columns):
        """The row as the importer before the support table wrote it."""
        sid = data["id"]
        submission = DatasetSubmission.objects.get(pk=sid)
        columns.setdefault(
            "source_citation",
            f"{submission.title}. Bhaktapur Museum. Licence: CC BY 4.0 ({CC_BY}). "
            f"HeritageGraph dataset submission {sid}.",
        )
        model = columns.pop("model", Deity)
        model.objects.filter(source__pid__endswith=sid).update(**columns)

    # -- curator edits -------------------------------------------------------

    def test_a_curator_edit_survives_two_re_imports(self):
        self.publish(self.note("One"), title="A")
        self.edit(note="Curator's note", name="Curator Name")
        for text in ("Two", "Three"):
            again = self.publish(self.note(text), title="A")
            row = Deity.objects.get()
            self.assertEqual((row.note, row.name), ("Curator's note", "Curator Name"))
            self.assertEqual(self.import_report(again)["curator_kept"]["count"], 1)

    def test_a_curator_edit_survives_a_re_import_and_a_withdrawal(self):
        first = self.publish(self.note("One"), title="Old title")
        self.edit(note="Curator's note")
        second = self.publish(self.note("Two"), title="New title")
        self.withdraw(first)
        self.assertEqual(Deity.objects.get().note, "Curator's note")
        self.withdraw(second)
        row = Deity.objects.get()
        self.assertEqual((row.note, row.status), ("Curator's note", "draft"))

    def test_a_field_a_curator_emptied_stays_empty(self):
        self.publish(self.note("Wrong text"), title="A")
        self.edit(note="")
        again = self.publish(self.note("Wrong text"), title="A")
        self.assertEqual(Deity.objects.get().note, "")
        self.assertEqual(self.import_report(again)["curator_kept"]["count"], 1)

    # -- rows from before the support table ----------------------------------

    def test_text_the_old_importer_wrote_is_not_a_curator_edit(self):
        guthi = ttl(
            f'<{R}/guthi/test-guthi> a hg:Guthi ; rdfs:label "Test Guthi"@en ;'
            ' crm:P3_has_note "Place: Test Ward", "Duties: Test." .\n'
        )
        first = self.publish(guthi, title="Old title")
        self.as_the_old_importer_left_it(
            first, model=Guthi, note="Duties: Test.\n\nPlace: Test Ward", location="", guthi_type="Other"
        )
        self.backfill()
        second = self.publish(guthi, title="New title")
        self.assertEqual(self.import_report(second)["curator_kept"]["count"], 0)
        self.withdraw(first)
        row = Guthi.objects.get()
        self.assertEqual((row.note, row.location), ("Duties: Test.", "Test Ward"))
        self.assertEqual(row.guthi_type, Guthi._meta.get_field("guthi_type").get_default() or "")
        self.assertNotIn("submission", row.source_citation)

    def test_an_edit_made_before_the_deploy_is_kept(self):
        first = self.publish(self.note("One"), title="Old title")
        self.as_the_old_importer_left_it(first, note="Curator's note")
        self.backfill()
        second = self.publish(self.note("One"), title="New title")
        self.assertEqual(
            self.import_report(second)["curator_kept"]["items"], [{"iri": DEITY, "fields": ["note"]}]
        )
        self.withdraw(first)
        self.assertEqual(Deity.objects.get().note, "Curator's note")

    def test_a_set_withdrawn_before_the_deploy_takes_its_correction(self):
        first = self.publish(self.note("One"), title="A")
        self.as_the_old_importer_left_it(first, status="draft")
        DatasetWithdrawalRequest.objects.create(
            submission_id=first["id"],
            requested_by=self.user,
            reason="Test",
            status=WithdrawalStatus.APPROVED,
        )
        self.backfill()
        fixed = self.publish(self.note("Corrected"), title="A", resubmission_of=first["id"])
        row = Deity.objects.get()
        self.assertEqual((row.status, row.note), ("accepted", "Corrected"))
        self.assertNotIn("submission", row.source_citation)
        self.assertEqual(self.import_report(fixed)["curator_kept"]["count"], 0)

    def test_a_record_a_curator_drafted_is_not_marked_withdrawn(self):
        first = self.publish(self.note("One"), title="A")
        Deity.objects.update(status="draft")
        self.backfill()
        self.assertIsNone(DatasetRowSupport.objects.get().withdrawn_at)
        self.publish(self.note("Fixed"), title="A")
        self.assertEqual(Deity.objects.get().status, "draft")

    def test_a_curators_record_from_before_the_backfill_loses_the_withdrawn_source(self):
        row = Deity.objects.create(name="Test Deity", status="accepted", contributor="x")
        body = ttl(f'<{R}/deity/{row.pk}> a hg:Deity ; rdfs:label "Test Deity"@en .\n')
        data = self.publish(body)
        self.backfill()
        found = withdrawal.unpublish(DatasetSubmission.objects.get(pk=data["id"]))
        row.refresh_from_db()
        self.assertEqual((row.status, row.source), ("accepted", None))
        self.assertEqual([r.pk for r in found["no_original"]], [row.pk])

    def test_the_backfill_does_not_query_each_row(self):
        body = "".join(
            f'<{R}/deity/q{i}> a hg:Deity ; rdfs:label "Test {i}"@en .\n' for i in range(100)
        )
        self.publish(ttl(body))
        DatasetRowSupport.objects.all().delete()
        DatasetRowState.objects.all().delete()
        migration = importlib.import_module(
            "apps.dataset_submissions.migrations.0009_backfill_row_support"
        )
        with CaptureQueriesContext(connection) as queries:
            migration.backfill(django_apps, None)
        self.assertEqual(DatasetRowSupport.objects.count(), 100)
        self.assertLess(len(queries), 80)

    def test_an_import_stays_within_its_query_budget(self):
        def body(text):
            return ttl(
                "".join(
                    f'<{R}/deity/q{i}> a hg:Deity ; rdfs:label "Test {i}"@en ; crm:P3_has_note "{text}" .\n'
                    for i in range(100)
                )
            )

        for text, title in (("one", "A"), ("two", "A"), ("three", "B")):
            sid = self.upload(body(text), title=title)
            submission = DatasetSubmission.objects.get(pk=sid)
            with CaptureQueriesContext(connection) as queries:
                catalog_sync.sync_catalog(submission)
            # One write for each row, and a few lookups for the whole file.
            with self.subTest(text):
                self.assertLess(len(queries), 100 + 60)

    # -- what stays with a record that is not public -------------------------

    def test_a_record_left_alone_still_counts_the_dataset_and_gets_its_links(self):
        first = self.publish(deity(), title="A")
        self.withdraw(first)
        book = f"{R}/document/test-book"
        linked = ttl(
            f'<{DEITY}> a hg:Deity ; rdfs:label "Test Deity"@en ; crm:P3_has_note "From B." .\n'
            f'<{book}> a crm:E73_Information_Object ; rdfs:label "Test Book"@en ;'
            f" crm:P129_is_about <{DEITY}> .\n"
        )
        second = self.publish(linked, title="B")
        self.assertEqual(self.import_report(second)["left_alone"]["count"], 1)
        self.assertEqual(self.record_named("Test Book")["relations"], [])
        self.publish(deity(' ; crm:P3_has_note "Fixed."'), title="A", resubmission_of=first["id"])
        self.assertEqual(DatasetRowSupport.objects.filter(submission_id=second["id"]).count(), 2)
        cache.clear()
        self.assertEqual(
            [r["target"]["name"] for r in self.record_named("Test Book")["relations"]],
            ["Test Deity"],
        )

    def test_no_query_repeats_the_validation_report_for_each_row(self):
        """The report of a large file is megabytes; joined to every support it
        filled the disk when the database sorted them."""
        first = self.publish(self.note("One"), title="A")
        self.publish(self.note("Two"), title="B")
        with CaptureQueriesContext(connection) as queries:
            self.publish(self.note("Three"), title="C")
            self.record_named("Test Deity")
            self.withdraw(first)
        joined = [
            q["sql"][:200]
            for q in queries
            if q["sql"].startswith("SELECT")
            and 'FROM "dataset_submission_row_support"' in q["sql"]
            and "validation_report" in q["sql"]
        ]
        self.assertEqual(joined, [])

    # -- public reads --------------------------------------------------------

    def test_a_public_read_never_opens_a_stored_file(self):
        self.publish(self.note("One"), title="A")
        second = self.publish(self.note("Two"), title="B")
        Deity.objects.update(source=DataSource.objects.get(pid__endswith=second["id"]))
        self.backfill()
        with mock.patch.object(storage, "read_original", side_effect=AssertionError) as read:
            for _ in range(2):
                cache.clear()
                self.record_named("Test Deity")
        self.assertEqual(DatasetRowSupport.objects.filter(facts__isnull=True).count(), 2)
        self.assertEqual(read.call_count, 0)

    # -- withdrawal ----------------------------------------------------------

    def test_graphs_are_dropped_after_commit_and_the_snapshot_discarded(self):
        data = self.publish(deity(), title="A")
        submission = DatasetSubmission.objects.get(pk=data["id"])
        with mock.patch.object(KnowledgeGraphStore, "update", return_value=True) as update:
            with mock.patch("apps.graph.open_data.discard_snapshot") as discard:
                def drops():
                    return [c for c in update.call_args_list if data["id"] in c.args[0]]

                with self.captureOnCommitCallbacks() as callbacks:
                    withdrawal.unpublish(submission)
                self.assertEqual((len(drops()), discard.call_count), (0, 0))
                for callback in callbacks:
                    callback()
        self.assertEqual(len(drops()), 2)
        discard.assert_called()

    def test_a_record_a_curator_gave_another_source_stays_and_is_reported(self):
        data = self.publish(deity(), title="A")
        own = DataSource.objects.create(name="Curator's source", pid="urn:test:curator")
        self.edit(source=own)
        out = StringIO()
        call_command("unpublish_dataset", data["id"], "--yes", stdout=out)
        self.assertEqual(Deity.objects.get().status, "accepted")
        self.assertIn("another source", out.getvalue())

    def test_the_unpublish_command_counts_and_names_only_when_asked(self):
        data = self.publish(deity(), title="A")
        quiet, loud = StringIO(), StringIO()
        call_command("unpublish_dataset", data["id"], "--dry-run", stdout=quiet)
        call_command("unpublish_dataset", data["id"], "--dry-run", "--names", stdout=loud)
        self.assertNotIn("Test Deity", quiet.getvalue())
        self.assertIn("Deity: 1", quiet.getvalue())
        self.assertIn("Test Deity", loud.getvalue())

    # -- split uploads -------------------------------------------------------

    def test_a_later_part_waits_for_the_earlier_ones(self):
        first = self.upload(deity(), title="Test set (part 1 of 2)")
        second = self.upload(temple(), title="Test set (part 2 of 2)")
        self.client.force_authenticate(self.mod)
        url = f"{URL}{second}/approve/"
        response = self.client.post(url, {"acknowledged_existing": True}, format="json")
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data["error"], "earlier_part_waiting")
        self.approve(first)
        self.approve(second)
