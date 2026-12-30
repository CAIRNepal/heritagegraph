"""Every public catalog read leaves out Living Goddess claims and Kumari
records. Every record here is invented test data.
"""

from io import StringIO

from apps.cidoc_data import public_catalog as catalog
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    Enshrinement,
    KumariTenure,
    Location,
    Person,
)
from apps.cidoc_data.publication_policy import (
    WITHHELD_SLOTS,
    is_private_model,
    is_withheld_property,
)
from apps.cidoc_data.test_catalog_ontology_kinds import PUBLIC, Base, claim, ct
from apps.cidoc_data.text_relations import TEXT_RELATIONS
from apps.dataset_submissions.catalog_sync import _predicate_slots
from apps.heritage_data.models import PublishedVersion
from apps.heritage_data.record_versions import backfill_published_versions
from django.core.management import call_command

PRIVATE_NAME = "Test Private Tenure"


class WithheldCatalogTest(Base):
    @classmethod
    def setUpTestData(cls):
        with cls.captureOnCommitCallbacks(execute=True):
            cls.deity = Deity.objects.create(name="Test Deity", status="accepted")
            cls.person = Person.objects.create(name="Test Person", status="accepted")
            cls.place = Location.objects.create(name="Test Place", status="accepted")
            cls.structure = ArchitecturalStructure.objects.create(
                name="Test Temple", structure_type="temple", status="accepted"
            )
            cls.event = Enshrinement.objects.create(
                name="Test Enshrinement", status="accepted"
            )
            cls.tenure = KumariTenure.objects.create(
                name=PRIVATE_NAME, status="accepted"
            )
            claim(cls.person, "embodied_deity", cls.deity)
            claim(cls.person, "residence_structure", cls.place)
            claim(cls.event, "selected_person", cls.person)
            claim(cls.tenure, "had_participant", cls.person)
            claim(cls.person, "invokes_deity", cls.tenure)
            claim(cls.structure, "has_current_location", cls.place)
            claim(cls.structure, "invokes_deity", cls.deity)

    def refs(self):
        return (
            f"hg-deity-{self.deity.pk}",
            f"hg-person-{self.person.pk}",
            f"hg-location-{self.place.pk}",
        )

    def assert_clean(self, response):
        self.assertEqual(response.status_code, 200, response.content)
        body = response.content.decode()
        self.assertNotIn(PRIVATE_NAME, body)
        for slot in ("embodied_deity", "residence_structure", "selected_person"):
            self.assertNotIn(slot, body)
        for label in ("Embodied by", "Embodies", "Residence of", "Selected in"):
            self.assertNotIn(label, body)

    def test_records_relations_totals_events_and_pages(self):
        for ref in self.refs():
            with self.subTest(ref=ref):
                self.assert_clean(self.get(f"{PUBLIC}{ref}/"))
                self.assert_clean(self.get(f"{PUBLIC}{ref}/relations/"))
        self.assertEqual(self.record(self.refs()[1])["events_total"], 0)
        self.assertEqual(
            [g["predicate"] for g in self.record(self.refs()[2])["relation_groups"]],
            ["has_current_location"],
        )
        data = self.get(
            f"{PUBLIC}{self.refs()[0]}/relations/", predicate="embodied_deity"
        ).json()
        self.assertEqual((data["total"], data["results"]), (0, []))

    def test_an_earlier_version_reads_its_relations_the_same_way(self):
        backfill_published_versions()
        for ref in self.refs():
            with self.subTest(ref=ref):
                self.assert_clean(self.get(f"{PUBLIC}{ref}/versions/1/"))
        self.assertFalse(
            PublishedVersion.objects.filter(
                record_content_type=ct(self.tenure)
            ).exists()
        )

    def test_search_and_open_data_do_not_name_a_private_record(self):
        call_command("search_reindex", "--missing", stdout=StringIO())
        for url, params in (
            ("/api/v1/cidoc/public/suggest/", {"q": "Test Private"}),
            (PUBLIC, {"q": "Test Private"}),
            ("/api/v1/graph/changes/", {"since": "2000-01-01T00:00:00Z"}),
        ):
            with self.subTest(url=url):
                response = self.get(url, **params)
                self.assertEqual(response.status_code, 200, response.content)
                body = response.content.decode()
                self.assertNotIn(f'{PRIVATE_NAME}"', body)
                self.assertNotIn("kumari", body.lower())

    def test_no_catalog_column_or_writer_uses_a_withheld_slot(self):
        for kind in catalog.KINDS:
            with self.subTest(kind=kind.key):
                self.assertFalse(is_private_model(kind.model))
                columns = {field for field, _label in kind.facts}
                columns |= set(kind.search) | set(kind.summary_fields)
                self.assertFalse(columns & WITHHELD_SLOTS)
        written = set(_predicate_slots().values())
        written |= {relation.predicate for relation in TEXT_RELATIONS}
        self.assertFalse({p for p in written if is_withheld_property(p)})
