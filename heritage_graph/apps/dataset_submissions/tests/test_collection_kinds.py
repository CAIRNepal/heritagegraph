"""Objects, manuscripts and documents from a dataset, and the rules around them.

All records here are made up.

Run:
    cd heritage_graph
    python manage.py test apps.dataset_submissions.tests.test_collection_kinds
"""

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Document,
    Guthi,
    HeritageObject,
    Manuscript,
    Person,
)
from django.conf import settings
from django.test import override_settings
from rest_framework.test import APITestCase

from . import test_catalog_sync_api as sync
from .test_catalog_sync_api import _TMP_STORE, CC0, HEAD, PUBLIC, R

ODBL = "https://opendatacommons.org/licenses/odbl/1-0/"
IGO = "https://creativecommons.org/licenses/by-sa/3.0/igo/"
ETALAB = "https://www.etalab.gouv.fr/licence-ouverte-open-licence"
TTL_HEAD = HEAD + (
    "@prefix dct: <http://purl.org/dc/terms/> .\n"
    "@prefix schema: <http://schema.org/> .\n"
    "@prefix hgd: <https://cair-nepal.org/heritagegraph/dataset/> .\n"
)
E22 = "crm:E22_Human-Made_Object"


def ttl(body: str) -> bytes:
    return (TTL_HEAD + body).encode()


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=True,
    OXIGRAPH_STORE_PATH=_TMP_STORE,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)
class CollectionKindTests(APITestCase):
    # The upload, approve and read helpers, without re-running the tests beside them.
    setUp = sync.CatalogSyncApiTests.setUp
    upload = sync.CatalogSyncApiTests.upload
    approve = sync.CatalogSyncApiTests.approve
    publish = sync.CatalogSyncApiTests.publish
    records = sync.CatalogSyncApiTests.records
    record_named = sync.CatalogSyncApiTests.record_named

    def facts(self, record):
        return {f["label"]: f["value"] for f in record["facts"]}

    def test_an_object_fills_its_columns_and_keeps_other_notes(self):
        self.publish(
            ttl(
                f'<{R}/object/test-bowl> a {E22} ; rdfs:label "Test Bowl"@en ;\n'
                ' crm:P2_has_type "bowl" ; crm:P45_consists_of "copper" ;\n'
                ' crm:P50_has_current_keeper "Test Museum" ;\n'
                ' crm:P1_is_identified_by "TM.1" ; hg:recordedDate "about 1700" ;\n'
                ' dct:created "1690/1710" ;\n'
                ' crm:P3_has_note "Size: 4 cm", "Technique: cast", "A made-up note." .\n'
            ),
            licence=CC0,
        )
        row = HeritageObject.objects.get()
        self.assertEqual(
            (row.object_type, row.material, row.keeper, row.accession_number),
            ("bowl", "copper", "Test Museum", "TM.1"),
        )
        self.assertEqual(
            (row.date_text, row.creation_date), ("about 1700", "1690/1710")
        )
        self.assertEqual((row.dimensions, row.technique), ("4 cm", "cast"))
        self.assertEqual(row.note, "A made-up note.")
        record = self.record_named("Test Bowl")
        self.assertTrue(record["id"].startswith("hg-object-"), record["id"])
        self.assertEqual(self.facts(record)["Kept by"], "Test Museum")
        self.assertEqual(record["licence"], {"name": "CC0 1.0", "url": CC0})

    def test_a_manuscript_links_to_a_person_published_earlier(self):
        scribe = f"{R}/person/test-scribe"
        self.publish(
            ttl(f'<{scribe}> a crm:E21_Person ; rdfs:label "Test Scribe"@en .\n')
        )
        self.publish(
            ttl(
                f'<{R}/manuscript/test-ms> a {E22} ; rdfs:label "Test Manuscript"@en ;\n'
                ' schema:inLanguage "sa", "new" ; hgd:script "Newar" ;\n'
                ' crm:P3_has_note "Folios: 12", "Author of the text, as catalogued: A. Test" ;\n'
                f" crm:P14_carried_out_by <{scribe}> .\n"
            )
        )
        row = Manuscript.objects.get()
        self.assertEqual(row.language, "Newar (Nepal Bhasa); Sanskrit")
        self.assertEqual(
            (row.extent, row.script, row.author_text), ("12", "Newar", "A. Test")
        )
        self.assertEqual(Person.objects.count(), 1)
        record = self.record_named("Test Manuscript")
        self.assertEqual(
            [(r["predicate"], r["target"]["name"]) for r in record["relations"]],
            [("carried_out_by", "Test Scribe")],
        )

    def test_a_document_is_published_as_a_document(self):
        self.publish(
            ttl(
                f"<{R}/document/test-report> a crm:E73_Information_Object ;\n"
                ' rdfs:label "Test Report"@en ; hg:sourceCreator "B. Test" ;\n'
                ' crm:P3_has_note "Licence: all rights reserved" .\n'
            ),
            licence=ETALAB,
        )
        row = Document.objects.get()
        self.assertEqual(
            (row.authors, row.access_note), ("B. Test", "all rights reserved")
        )
        record = self.record_named("Test Report")
        self.assertEqual(
            record["licence"], {"name": "Licence Ouverte 2.0", "url": ETALAB}
        )

    def test_a_second_upload_updates_the_same_rows(self):
        body = f'<{R}/object/test-bowl> a {E22} ; rdfs:label "Test Bowl"@en .\n'
        self.publish(ttl(body))
        self.publish(ttl(body))
        self.assertEqual(HeritageObject.objects.count(), 1)

    def test_an_e22_without_a_kind_in_its_address_is_not_published(self):
        self.publish(ttl(f'<{R}/structure/x> a {E22} ; rdfs:label "Test Thing"@en .\n'))
        self.assertEqual(HeritageObject.objects.count() + Manuscript.objects.count(), 0)

    def test_an_unapproved_object_is_not_public(self):
        self.upload(
            ttl(f'<{R}/object/test-bowl> a {E22} ; rdfs:label "Test Bowl"@en .\n')
        )
        self.assertEqual(self.records()["results"], [])

    def test_a_guthi_without_a_type_is_published_without_one(self):
        self.publish(
            ttl(f'<{R}/guthi/test-guthi> a hg:Guthi ; rdfs:label "Test Guthi"@en .\n')
        )
        self.assertFalse(Guthi.objects.get().guthi_type)
        self.assertNotIn("Guthi type", self.facts(self.record_named("Test Guthi")))

    def test_the_added_licences_are_accepted(self):
        for n, licence in enumerate((ODBL, IGO, ETALAB)):
            self.assertIn(licence, settings.DATASET_ALLOWED_LICENCES)
            name = f"Test Licensed {n}"
            self.publish(
                ttl(f'<{R}/object/licensed-{n}> a {E22} ; rdfs:label "{name}"@en .\n'),
                licence=licence,
            )
            self.assertEqual(self.record_named(name)["licence"]["url"], licence)

    def test_a_record_with_no_submission_keeps_the_catalog_licence(self):
        row = HeritageObject.objects.create(name="Test Loose Object", status="accepted")
        record = self.anon.get(f"{PUBLIC}hg-object-{row.pk}/").json()
        self.assertEqual(record["licence"]["name"], "CC BY 4.0")

    def test_kumari_records_and_the_people_they_name_are_left_out(self):
        data = self.publish(
            ttl(
                f'<{R}/kumaritenure/t1> a hg:KumariTenure ; rdfs:label "Zprivate tenure" ;\n'
                f" crm:P14_carried_out_by <{R}/person/zprivate> .\n"
                f'<{R}/person/zprivate> a crm:E21_Person ; rdfs:label "Zprivate Person"@en .\n'
                f'<{R}/person/other> a crm:E21_Person ; rdfs:label "Test Other"@en .\n'
            )
        )
        self.assertEqual(data["validation_report"]["private_left_out"]["subjects"], 2)
        self.assertNotIn("Zprivate", str(data["validation_report"]))
        self.assertEqual([p.name for p in Person.objects.all()], ["Test Other"])
        self.assertNotIn("Zprivate", str(self.records(page_size=60)))

    def test_the_stated_structure_type_is_kept(self):
        self.publish(
            ttl(
                f'<{R}/structure/test-temple> a hg:ArchitecturalStructure ; rdfs:label "Test Temple"@en ;\n'
                " hg:structureType <https://cair-nepal.org/heritagegraph/StructureType#Temple> .\n"
            )
        )
        self.assertEqual(ArchitecturalStructure.objects.get().structure_type, "Temple")
