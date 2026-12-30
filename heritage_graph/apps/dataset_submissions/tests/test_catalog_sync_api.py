"""Approved datasets become published catalog rows (ticket #161).

Driven through the HTTP API: upload -> a second user approves -> the public
catalog endpoints (the same anonymous client style as
``apps/cidoc_data/test_public_catalog.py``) show the records.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions.tests.test_catalog_sync_api
"""

import json
import shutil
import tempfile
from pathlib import Path
from unittest import mock

from apps.cidoc_data.models import (
    DataSource,
    Deity,
    HeritageAssertion,
    Location,
    LodExternalIdentity,
    Monument,
)
from apps.heritage_data import contributor_terms
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.contrib.contenttypes.models import ContentType
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from .. import withdrawal
from ..models import DatasetSubmission
from .test_upload_api import CC_BY, URL

User = get_user_model()
FIXTURES = Path(__file__).parent / "fixtures"
SAMPLE = (FIXTURES / "sample_bhaktapur.ttl").read_bytes()
PUBLIC = "/api/v1/cidoc/public/records/"
CC0 = "https://creativecommons.org/publicdomain/zero/1.0/"
CC_BY_SA = "https://creativecommons.org/licenses/by-sa/4.0/"
R = "https://cair-nepal.org/heritagegraph/resource"
_TMP_STORE = tempfile.mkdtemp(prefix="hg_ds_catalog_oxigraph_")

HEAD = (
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n"
    "@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .\n"
    "@prefix hg: <https://cair-nepal.org/heritagegraph/> .\n"
)


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=True,
    OXIGRAPH_STORE_PATH=_TMP_STORE,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)
class CatalogSyncApiTests(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_cat_")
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
        self.anon = APIClient()

    # -- helpers -----------------------------------------------------------

    def upload(self, ttl: bytes, licence=CC_BY, title=None, **extra):
        self.n += 1
        self.client.force_authenticate(self.user)
        r = self.client.post(
            URL,
            {
                "title": title or f"Bhaktapur inventory {self.n}",
                "institution": "Bhaktapur Museum",
                "licence": licence,
                "file": SimpleUploadedFile("d.ttl", ttl + f"\n# {self.n}\n".encode()),
                **extra,
            },
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "PENDING_REVIEW", r.data["validation_report"])
        return r.data["id"]

    def approve(self, sid):
        self.client.force_authenticate(self.mod)
        r = self.client.post(
            f"{URL}{sid}/approve/", {"acknowledged_existing": True}, format="json"
        )
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def publish(self, ttl: bytes, **kw):
        data = self.approve(self.upload(ttl, **kw))
        self.assertEqual(data["status"], "IMPORTED", data["events"][-1])
        return data

    def records(self, **params):
        r = self.anon.get(PUBLIC, params)
        self.assertEqual(r.status_code, 200)
        return r.json()

    def record_named(self, name):
        for item in self.records(page_size=60)["results"]:
            if item["name"] == name:
                r = self.anon.get(f"{PUBLIC}{item['id']}/")
                self.assertEqual(r.status_code, 200)
                return r.json()
        self.fail(f"{name} is not in the public catalog")

    # -- tests -------------------------------------------------------------

    def test_places_and_traditions_in_a_file_are_published_on_approval(self):
        taken = Location.objects.create(name="Test Untouched Place", status="accepted")
        ttl = HEAD + (
            f'<{R}/location/test-square> a crm:E53_Place ; '
            'rdfs:label "Test File Square"@en ;'
            f' crm:P3_has_note "Test place text." .\n'
            f'<{R}/location/{taken.pk}> a crm:E53_Place ; '
            'rdfs:label "Another Test Name"@en .\n'
            f'<{R}/tradition/test-way> a hg:ReligiousTradition ; '
            'rdfs:label "Test File Way"@en .\n'
            f'<{R}/structure/temple> a hg:ArchitecturalStructure ; '
            'rdfs:label "Test File Temple"@en ;'
            f' crm:P55_has_current_location <{R}/location/test-square> .\n'
        )
        sid = self.upload(ttl.encode())
        self.assertFalse(Location.objects.filter(name="Test File Square").exists())
        self.approve(sid)
        counts = self.records()["counts"]
        self.assertEqual(counts["traditions"], 1)
        self.assertEqual(counts["places"], 3)
        square = self.record_named("Test File Square")
        self.assertEqual(square["paragraphs"], ["Test place text."])
        self.assertEqual(
            [r["target"]["name"] for r in square["relations"]], ["Test File Temple"]
        )
        taken.refresh_from_db()
        # A number alone does not rename a place.
        self.assertEqual(taken.name, "Test Untouched Place")

    def test_a_place_link_is_kept_when_the_location_exists(self):
        square = Location.objects.create(name="Test Square", status="accepted")
        bound = Location.objects.create(name="Test Bound Place", status="accepted")
        draft = Location.objects.create(name="Test Draft Place", status="draft")
        LodExternalIdentity.objects.create(
            external_iri="https://example.org/test/place/bound",
            content_type=ContentType.objects.get_for_model(Location),
            object_id=str(bound.pk),
        )
        targets = {
            "exists": f"{R}/location/{square.pk}",
            "bound": "https://example.org/test/place/bound",
            "draft": f"{R}/location/{draft.pk}",
            # No such place: creating places is not this sync's job.
            "missing": f"{R}/location/999999",
        }
        ttl = HEAD + "".join(
            f"<{R}/structure/{key}> a hg:ArchitecturalStructure ;\n"
            f'    rdfs:label "Test {key} temple"@en ;\n'
            f"    crm:P55_has_current_location <{iri}> .\n"
            for key, iri in targets.items()
        )
        places = Location.objects.count()

        self.publish(ttl.encode())

        self.assertEqual(Location.objects.count(), places)
        linked = {
            r["name"]: [(x["label"], x["target"]["name"]) for x in r["relations"]]
            for r in (self.record_named(f"Test {key} temple") for key in targets)
        }
        self.assertEqual(linked["Test exists temple"], [("Located at", "Test Square")])
        self.assertEqual(
            linked["Test bound temple"], [("Located at", "Test Bound Place")]
        )
        self.assertEqual(linked["Test draft temple"], [])
        self.assertEqual(linked["Test missing temple"], [])

    def turkish_record(self, **extra):
        ttl = (
            HEAD
            + "@prefix dcterms: <http://purl.org/dc/terms/> .\n"
            + f"<{R}/structure/fener> a hg:ArchitecturalStructure ;\n"
            + '    rdfs:label "Lighthouse"@en, "İğneada Feneri"@tr ;\n'
            + '    crm:P3_has_note "Adres: İğneada"@tr, "Kırklareli ilinde bir deniz feneri"@tr ;\n'
            + '    dcterms:spatial "İğneada, Kırklareli" ;\n'
            + '    dcterms:created "1801/1900" ;\n'
            + '    dcterms:source "Inventory, retrieved 2026-12-15. https://example.org/file.csv",\n'
            + '        "http://www.wikidata.org/entity/Q1" .\n'
        )
        self.publish(ttl.encode(), **extra)
        return self.record_named("Lighthouse")

    def test_country_sources_dates_and_turkish_name_reach_the_anonymous_record(self):
        record = self.turkish_record(country="tr")
        self.assertEqual(record["country"], "TR")
        self.assertEqual(self.records(country="TR")["countries"], {"TR": 1})
        self.assertEqual((record["name_local"], record["name_local_lang"]), ("İğneada Feneri", "tr"))
        self.assertEqual(record["location"], "İğneada, Kırklareli")
        facts = {f["label"]: f["value"] for f in record["facts"]}
        self.assertEqual(facts["Built"], "1801 to 1900")
        self.assertNotIn("Type", facts)  # "Other" says nothing
        self.assertEqual(record["type"], "")
        self.assertEqual(record["paragraphs"], ["Adres: İğneada\n\nKırklareli ilinde bir deniz feneri"])
        dataset, cited = record["sources"]
        self.assertIn("Bhaktapur Museum", dataset["citation"])
        self.assertIn("https://example.org/file.csv", cited["citation"])
        self.assertEqual(cited["url"], "http://www.wikidata.org/entity/Q1")

    def test_without_a_country_the_record_has_none(self):
        record = self.turkish_record()
        self.assertEqual(record["country"], "")
        self.assertEqual(record["name_local"], "")

    def test_title_without_english_is_the_turkish_label(self):
        ttl = HEAD + (
            f"<{R}/structure/han> a hg:ArchitecturalStructure ;\n"
            '    rdfs:label "Altunapa Hanı"@tr, "Altunapa Han"@de .\n'
        )
        self.publish(ttl.encode(), country="TR")
        self.assertEqual(self.record_named("Altunapa Hanı")["name_local"], "")

    def test_country_must_be_a_two_letter_code(self):
        self.client.force_authenticate(self.user)
        r = self.client.post(
            URL,
            {
                "title": "x",
                "institution": "y",
                "licence": CC_BY,
                "country": "T1",
                "file": SimpleUploadedFile("d.ttl", SAMPLE),
            },
            format="multipart",
        )
        self.assertEqual(r.status_code, 400, r.data)
        anon = APIClient().post(URL, {"country": "TR"}, format="multipart")
        self.assertIn(anon.status_code, (401, 403))

    def test_contributor_name_is_not_in_the_public_record(self):
        self.user.first_name, self.user.last_name = "Zxqwv", "Plorbnik"
        self.user.save()
        self.publish(SAMPLE, title="Bhaktapur inventory")
        rec = self.record_named("Nyatapola Temple")
        payload = json.dumps(rec, ensure_ascii=False)
        for part in ("Zxqwv", "Plorbnik", "up@example.com"):
            self.assertNotIn(part, payload)
        source = DataSource.objects.get(name="Bhaktapur inventory")
        self.assertEqual(source.datacite_creator, "Bhaktapur Museum")

    def test_approved_fixture_appears_in_public_catalog_with_credit_and_licence(self):
        data = self.publish(SAMPLE, title="Bhaktapur inventory")
        listing = self.records(page_size=60)
        names = {i["name"] for i in listing["results"]}
        self.assertEqual(
            names, {"Nyatapola Temple", "Bhairavnath Temple", "Bisket Jatra", "Bhairava"}
        )
        rec = self.record_named("Nyatapola Temple")
        self.assertEqual(rec["name_ne"], "न्यातपोल मन्दिर")
        self.assertEqual(rec["class_label"], "Architectural structure")
        self.assertTrue(rec["id"].startswith("hg-structure-"))
        self.assertIn("Five-storey", rec["paragraphs"][0])
        facts = {f["label"]: f["value"] for f in rec["facts"]}
        self.assertEqual(facts["Architectural style"], "Pagoda")
        self.assertEqual(facts["Status"], "Extant")
        self.assertAlmostEqual(rec["coordinates"]["lat"], 27.6714, places=3)
        source = rec["sources"][0]
        self.assertEqual(source["name"], "Bhaktapur inventory")
        self.assertIn("Bhaktapur Museum", source["citation"])
        self.assertNotIn(data["id"], source["citation"])  # it is in the source's id
        self.assertIn("CC BY 4.0", rec["license"])
        self.assertNotIn("CAIR-Nepal", rec["license"])

    def test_record_shows_relation_to_the_other_record_of_the_dataset(self):
        self.publish(SAMPLE)
        rec = self.record_named("Bhairavnath Temple")
        rel = [r for r in rec["relations"] if r["predicate"] == "participates_in_ritual"]
        self.assertEqual(len(rel), 1, rec["relations"])
        self.assertEqual(rel[0]["target"]["name"], "Bisket Jatra")
        festival = self.record_named("Bisket Jatra")
        self.assertEqual(
            {(r["predicate"], r["direction"]) for r in festival["relations"]},
            {("participates_in_ritual", "in"), ("invokes_deity", "out")},
        )

    def test_licence_label_follows_the_dataset(self):
        self.publish(SAMPLE, licence=CC0)
        self.assertIn("CC0 1.0", self.record_named("Bhairava")["license"])
        other = HEAD + f'<{R}/deity/other> a hg:Deity ; rdfs:label "Other Deity" .\n'
        self.publish(other.encode(), licence=CC_BY_SA)
        self.assertIn("CC BY-SA 4.0", self.record_named("Other Deity")["license"])

    def test_unsupported_only_dataset_imports_graph_but_creates_no_rows(self):
        ttl = HEAD + f'<{R}/thing/1> rdfs:comment "Not a catalog subject" .\n'
        data = self.publish(ttl.encode())
        self.assertTrue(data["graph_iri"])
        self.assertEqual(self.records()["results"], [])
        self.assertEqual(Deity.objects.count() + Monument.objects.count(), 0)

    def test_second_dataset_with_same_iris_updates_rows_without_duplicates(self):
        self.publish(SAMPLE, title="Inventory")  # a newer version renames
        ids = set(LodExternalIdentity.objects.values_list("id", flat=True))
        edges = HeritageAssertion.objects.count()
        self.assertEqual(edges, 2)
        renamed = SAMPLE.replace(b'"Bhairava"@en', b'"Bhairav"@en')
        self.publish(renamed, title="Inventory")
        self.assertEqual(self.records(page_size=60)["total"], 4)
        self.assertEqual(set(LodExternalIdentity.objects.values_list("id", flat=True)), ids)
        self.assertEqual(HeritageAssertion.objects.count(), edges)
        rec = self.record_named("Bhairav")
        self.assertEqual(rec["sources"][0]["name"], "Inventory")

    def test_failed_sync_rolls_back_and_retry_creates_no_duplicates(self):
        sid = self.upload(SAMPLE)
        target = "apps.dataset_submissions.catalog_sync._sync_relations"
        with mock.patch(target, side_effect=RuntimeError("boom")):
            data = self.approve(sid)
        self.assertEqual(data["status"], "IMPORT_FAILED")
        self.assertIn("boom", data["events"][-1]["note"])
        self.assertEqual(self.records()["results"], [])
        self.assertEqual(HeritageAssertion.objects.count(), 0)
        self.client.force_authenticate(self.mod)
        r = self.client.post(f"{URL}{sid}/retry-import/", {}, format="json")
        self.assertEqual(r.data["status"], "IMPORTED")
        self.assertEqual(self.records(page_size=60)["total"], 4)
        self.assertEqual(HeritageAssertion.objects.count(), 2)
        self.assertEqual(LodExternalIdentity.objects.count(), 4)

    def test_digit_token_updates_the_existing_row(self):
        existing = Deity.objects.create(name="Old name", status="accepted", contributor="x")
        ttl = HEAD + f'<{R}/deity/{existing.pk}> a hg:Deity ; rdfs:label "New name"@en .\n'
        self.publish(ttl.encode())
        self.assertEqual(Deity.objects.count(), 1)
        existing.refresh_from_db()
        self.assertEqual(existing.name, "New name")
        self.assertEqual(existing.contributor, "x")  # original contributor kept
        self.assertEqual(self.records()["total"], 1)

    def test_digit_token_without_row_creates_a_row_with_its_own_pk(self):
        ttl = HEAD + f'<{R}/deity/987654> a hg:Deity ; rdfs:label "Fresh"@en .\n'
        self.publish(ttl.encode())
        deity = Deity.objects.get()
        self.assertNotEqual(deity.pk, 987654)
        self.assertEqual(LodExternalIdentity.objects.get().external_iri, f"{R}/deity/987654")

    def test_subject_whose_iri_key_mismatches_its_type_gets_no_row(self):
        ttl = HEAD + (
            f'<{R}/monument/1> a hg:ArchitecturalStructure ; rdfs:label "Mismatch"@en .\n'
            f'<{R}/deity/ok> a hg:Deity ; rdfs:label "Fine"@en .\n'
        )
        self.publish(ttl.encode())
        self.assertEqual([i["name"] for i in self.records()["results"]], ["Fine"])

    def test_unknown_enum_value_is_skipped_not_guessed(self):
        ttl = HEAD + (
            f'<{R}/structure/s1> a hg:ArchitecturalStructure ; rdfs:label "Odd"@en ;\n'
            '    hg:hasArchitecturalStyle "Cubist" ; hg:existenceStatus "Extant" .\n'
        )
        self.publish(ttl.encode())
        facts = {f["label"] for f in self.record_named("Odd")["facts"]}
        self.assertNotIn("Architectural style", facts)
        self.assertIn("Status", facts)

    def test_person_guthi_and_ritual_map_their_fields(self):
        ttl = HEAD + (
            f'<{R}/person/p1> a crm:E21_Person ; rdfs:label "Ram"@en ;\n'
            '    crm:P3_has_note "A carver."@en ; hg:expertiseArea "Woodcarving" .\n'
            f'<{R}/guthi/g1> a hg:Guthi ; rdfs:label "Jatra Guthi"@en ; hg:guthiType "JatraGuthi" ;\n'
            f"    hg:performsRitual <{R}/ritual/r1> .\n"
            f'<{R}/ritual/r1> a hg:RitualEvent ; rdfs:label "Chariot pull"@en ;\n'
            '    hg:ritualType "Jatra" ; hg:lunarDateTithi "Chaitra 1" .\n'
        )
        self.publish(ttl.encode())
        person = self.record_named("Ram")
        self.assertEqual(person["paragraphs"], ["A carver."])
        pf = {(f["label"], f["value"]) for f in person["facts"]}
        self.assertIn(("Occupation", "Woodcarving"), pf)
        guthi = self.record_named("Jatra Guthi")
        gf = {(f["label"], f["value"]) for f in guthi["facts"]}
        self.assertIn(("Type", "Jatra Guthi"), gf)
        self.assertEqual(guthi["relations"][0]["predicate"], "performs_ritual")

    def test_validation_report_previews_creates_then_updates(self):
        first = self.upload(SAMPLE)
        self.client.force_authenticate(self.user)
        preview = self.client.get(f"{URL}{first}/").data["validation_report"]["catalog_preview"]
        self.assertEqual(
            sorted((p["key"], p["label"], p["action"]) for p in preview),
            [
                ("deity", "Bhairava", "create"),
                ("festival", "Bisket Jatra", "create"),
                ("structure", "Bhairavnath Temple", "create"),
                ("structure", "Nyatapola Temple", "create"),
            ],
        )
        self.approve(first)
        sid = self.upload(SAMPLE)
        self.client.force_authenticate(self.user)
        report = self.client.get(f"{URL}{sid}/").data["validation_report"]
        self.assertEqual({p["action"] for p in report["catalog_preview"]}, {"update"})

    # -- links two datasets, or a curator, also speak about ----------------

    def links(self):
        return HeritageAssertion.objects.filter(
            asserted_property__startswith="relationship."
        )

    def statuses(self):
        return sorted(self.links().values_list("reconciliation_status", flat=True))

    def unpublish(self, data):
        withdrawal.unpublish(DatasetSubmission.objects.get(pk=data["id"]))

    def test_a_corrected_upload_brings_back_a_withdrawn_link(self):
        first = self.publish(SAMPLE)
        self.unpublish(first)
        self.assertEqual(self.statuses(), ["superseded", "superseded"])
        second = self.publish(SAMPLE, title="Corrected inventory", resubmission_of=first["id"])
        self.assertEqual(self.statuses(), ["accepted", "accepted"])
        marker = f"dataset:{second['id']}"
        self.assertEqual(
            set(self.links().values_list("contributed_by", flat=True)), {marker}
        )

    def test_withdrawing_one_of_two_datasets_keeps_the_others_link(self):
        first = self.publish(SAMPLE)
        second = self.publish(SAMPLE, title="Second inventory")
        self.unpublish(first)
        self.assertEqual(self.statuses(), ["accepted", "accepted"])
        self.unpublish(second)
        self.assertEqual(self.statuses(), ["superseded", "superseded"])

    def test_withdrawing_the_later_dataset_keeps_the_earlier_link(self):
        first = self.publish(SAMPLE)
        second = self.publish(SAMPLE, title="Second inventory")
        self.unpublish(second)
        self.assertEqual(self.statuses(), ["accepted", "accepted"])
        self.unpublish(first)
        self.assertEqual(self.statuses(), ["superseded", "superseded"])

    def test_an_upload_does_not_take_over_or_revive_a_curators_decision(self):
        self.publish(SAMPLE)
        kept, rejected = self.links().order_by("pk")
        self.links().filter(pk=kept.pk).update(contributed_by="curator")
        self.links().filter(pk=rejected.pk).update(
            contributed_by="curator", reconciliation_status="rejected"
        )
        second = self.publish(SAMPLE, title="Second inventory")
        self.assertEqual(self.links().count(), 2)
        self.unpublish(second)
        self.assertEqual(
            dict(self.links().values_list("pk", "reconciliation_status")),
            {kept.pk: "accepted", rejected.pk: "rejected"},
        )

    def test_a_corrected_upload_brings_back_a_withdrawn_place_link(self):
        square = Location.objects.create(name="Test Square", status="accepted")
        ttl = (
            HEAD
            + f"<{R}/structure/placed> a hg:ArchitecturalStructure ;\n"
            + '    rdfs:label "Test placed temple"@en ;\n'
            + f"    crm:P55_has_current_location <{R}/location/{square.pk}> .\n"
        ).encode()
        first = self.publish(ttl)
        self.unpublish(first)
        self.assertEqual(self.statuses(), ["superseded"])
        self.publish(ttl, title="Corrected inventory", resubmission_of=first["id"])
        self.assertEqual(self.statuses(), ["accepted"])

    def test_a_link_a_curator_retired_stays_retired(self):
        self.publish(SAMPLE)
        for link in self.links():
            link.reconciliation_status = "superseded"
            link.save()
        self.publish(SAMPLE, title="Second inventory")
        self.assertEqual(self.statuses(), ["superseded", "superseded"])

    def test_a_link_withdrawn_restored_by_hand_then_retired_stays_retired(self):
        self.unpublish(self.publish(SAMPLE))
        for status in ("accepted", "superseded"):
            for link in self.links():
                link.reconciliation_status = status
                link.save()
        self.publish(SAMPLE, title="Second inventory")
        self.assertEqual(self.statuses(), ["superseded", "superseded"])

    def test_editing_a_links_note_keeps_the_other_datasets_support(self):
        first = self.publish(SAMPLE)
        self.publish(SAMPLE, title="Second inventory")
        for link in self.links():
            link.data_quality_note = "Checked by a curator."
            link.save()
        self.unpublish(first)
        self.assertEqual(self.statuses(), ["accepted", "accepted"])
        self.assertEqual(
            set(self.links().values_list("data_quality_note", flat=True)),
            {"Checked by a curator."},
        )
