"""``link_text_relations``: identifiers link, names only propose. Test data."""

import json
from io import StringIO

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    DataSource,
    Deity,
    Guthi,
    HeritageAssertion,
    IconographicObject,
    KumariTenure,
    Location,
    RelationshipPredicate,
    RitualEvent,
    Tradition,
)
from apps.cidoc_data.text_relations import TEXT_RELATIONS
from apps.heritage_data.models import RelationshipProposal
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase


def command(*args):
    out = StringIO()
    call_command("link_text_relations", *args, "--json", stdout=out)
    return json.loads(out.getvalue())


class TextRelationTest(TestCase):
    @classmethod
    def setUpTestData(cls):
        for code in ("managed_by_guthi", "depicts_deity", "performed_by_group"):
            RelationshipPredicate.objects.get_or_create(
                code=code, defaults={"label": code}
            )
        cls.author = get_user_model().objects.create_user(
            username="linker", email="linker@example.org"
        )
        source = DataSource.objects.create(name="Test source", source_type="web")
        by_id = ArchitecturalStructure.objects.create(
            name="Test Id Temple", structure_type="temple", status="accepted"
        )
        by_name = ArchitecturalStructure.objects.create(
            name="Test Named Temple", structure_type="temple", status="accepted"
        )
        draft = ArchitecturalStructure.objects.create(
            name="Test Draft Temple", structure_type="temple", status="draft"
        )
        cls.by_id, cls.by_name = by_id, by_name
        cls.guthi = Guthi.objects.create(
            name="Test Guthi",
            guthi_type="other",
            status="accepted",
            source=source,
            managed_structures=(
                f"hg-structure-{by_id.pk}, test named temple; "
                f"hg-structure-{draft.pk}, Test Nowhere"
            ),
        )
        cls.deity = Deity.objects.create(name="Test Deity", status="accepted")
        cls.icon = IconographicObject.objects.create(
            name="Test Icon",
            status="accepted",
            source=source,
            depicts_deity="Test Deity",
        )
        RitualEvent.objects.create(
            name="Test Unsourced Rite",
            ritual_type="puja",
            status="accepted",
            performed_by="Test Guthi",
        )

    def test_dry_run_writes_nothing(self):
        data = command()
        self.assertEqual(data["counts"]["links_created"], 1)
        self.assertEqual(data["counts"]["candidates_created"], 2)
        self.assertEqual(data["counts"]["value_matches_nothing"], 2)
        self.assertEqual(data["counts"]["skipped_record_has_no_source"], 1)
        self.assertFalse(HeritageAssertion.objects.exists())
        self.assertFalse(RelationshipProposal.objects.exists())

    def test_identifiers_link_and_names_wait_for_a_moderator(self):
        command("--apply", "--author", "linker")
        link = HeritageAssertion.objects.get()
        self.assertEqual(
            (link.asserted_property, link.object_id, link.object_object_id),
            ("relationship.managed_by_guthi", self.by_id.pk, self.guthi.pk),
        )
        self.assertEqual(link.reconciliation_status, "accepted")
        proposals = RelationshipProposal.objects.order_by("subject_entity_type")
        self.assertEqual(
            [(p.subject_entity_type, p.subject_entity_id, p.status) for p in proposals],
            [
                ("architecturalstructure", self.by_name.pk, "submitted"),
                ("iconographicobject", self.icon.pk, "submitted"),
            ],
        )

    def test_running_again_makes_nothing_even_after_a_rejection(self):
        command("--apply", "--author", "linker")
        RelationshipProposal.objects.update(status="rejected")
        HeritageAssertion.objects.update(reconciliation_status="rejected")
        counts = command("--apply", "--author", "linker")["counts"]
        self.assertNotIn("links_created", counts)
        self.assertNotIn("candidates_created", counts)
        self.assertEqual(counts["already_claimed"], 3)

    def test_names_are_not_proposed_without_an_author(self):
        counts = command("--apply")["counts"]
        self.assertEqual(counts["candidates_skipped_no_author"], 2)
        self.assertFalse(RelationshipProposal.objects.exists())

    def test_no_kumari_record_is_read(self):
        self.assertFalse(
            [s for s in TEXT_RELATIONS if s.model.__name__.startswith("Kumari")]
        )
        KumariTenure.objects.create(
            name="Test Tenure", status="accepted", embodied_deity="Test Deity"
        )
        self.assertEqual(command()["counts"]["candidates_created"], 2)


class BareNumberTest(TestCase):
    """A number is a row id only where a form wrote it."""

    @classmethod
    def setUpTestData(cls):
        cls.source = DataSource.objects.create(name="Test source", source_type="web")
        cls.structure = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="temple", status="accepted"
        )
        cls.guthi = Guthi.objects.create(
            name="Test Guthi", guthi_type="other", status="accepted"
        )
        cls.place = Location.objects.create(name="Test Place", status="accepted")
        cls.deity = Deity.objects.create(name="Test Deity", status="accepted")

    def rite(self, **fields):
        return RitualEvent.objects.create(
            name="Test Rite",
            ritual_type="puja",
            status="accepted",
            source=self.source,
            **fields,
        )

    def test_free_text_numbers_link_nothing(self):
        Guthi.objects.filter(pk=self.guthi.pk).update(
            source=self.source, managed_structures=str(self.structure.pk)
        )
        Deity.objects.filter(pk=self.deity.pk).update(
            source=self.source, religious_tradition="1"
        )
        Tradition.objects.create(name="Test Tradition", status="accepted")
        self.rite(location_name=str(self.place.pk), performed_by=str(self.guthi.pk))
        counts = command("--apply")["counts"]
        self.assertFalse(HeritageAssertion.objects.exists())
        self.assertEqual(counts["value_bare_number_skipped"], 4)

    def test_non_ascii_digits_neither_crash_nor_link(self):
        self.rite(start_place="\u00b2", end_place="\u0967")
        counts = command("--apply")["counts"]
        self.assertFalse(HeritageAssertion.objects.exists())
        self.assertEqual(counts["value_matches_nothing"], 2)

    def test_form_filled_columns_take_ids(self):
        other = Deity.objects.create(name="Test Other Deity", status="accepted")
        IconographicObject.objects.create(
            name="Test Icon",
            status="accepted",
            source=self.source,
            depicts_deity=f"{self.deity.pk},{other.pk}",
        )
        self.rite(start_place=str(self.place.pk))
        counts = command("--apply")["counts"]
        self.assertEqual(counts["links_created"], 3)


class LimitAndBreakdownTest(TestCase):
    """What one run would write, and where it would point."""

    @classmethod
    def setUpTestData(cls):
        source = DataSource.objects.create(name="Test source", source_type="web")
        cls.place = Location.objects.create(name="Test Place", status="accepted")
        for n in (1, 2, 3):
            RitualEvent.objects.create(
                name=f"Test Rite {n}",
                ritual_type="puja",
                status="accepted",
                source=source,
                start_place=str(cls.place.pk),
            )

    def test_counts_by_field_and_by_target(self):
        data = command()
        self.assertEqual(
            data["by_field"],
            {"RitualEvent.start_place -> Location": {"links": 3}},
        )
        self.assertEqual(
            data["by_target"],
            [{"target": f"Location {self.place.pk}: Test Place", "links": 3}],
        )

    def test_limit_caps_what_is_written(self):
        counts = command("--apply", "--limit", "2")["counts"]
        self.assertEqual(counts["links_created"], 2)
        self.assertEqual(counts["skipped_over_limit"], 1)
        self.assertEqual(HeritageAssertion.objects.count(), 2)
        counts = command("--apply", "--limit", "2")["counts"]
        self.assertEqual(counts["links_created"], 1)
        self.assertEqual(HeritageAssertion.objects.count(), 3)

    def test_limit_must_be_positive(self):
        with self.assertRaises(CommandError):
            command("--limit", "0")
