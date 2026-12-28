"""Every relation a public record can show has a reader label, both directions."""

from pathlib import Path

import yaml
from apps.cidoc_data import public_catalog as catalog
from apps.cidoc_data.linkml_loader import get_effective_registry_payload
from apps.cidoc_data.connectivity_report import build_report
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    HeritageAssertion,
    KumariRetirement,
    KumariSelection,
    KumariTenure,
)
from django.conf import settings
from django.contrib.contenttypes.models import ContentType
from django.test import SimpleTestCase, TestCase


def _schema() -> dict:
    base = Path(settings.BASE_DIR)
    path = base / "ontology" / "HeritageGraph.yaml"
    if not path.is_file():
        path = base.parent / "ontology" / "HeritageGraph.yaml"
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def reachable_slots() -> set[str]:
    """Ontology relation slots with a public record's class at either end."""
    schema = _schema()
    classes, slots = schema["classes"], schema["slots"]

    def ancestors(name: str) -> set[str]:
        found, stack = {name}, [name]
        while stack:
            body = classes.get(stack.pop()) or {}
            for parent in [body.get("is_a"), *(body.get("mixins") or [])]:
                if parent and parent not in found:
                    found.add(parent)
                    stack.append(parent)
        return found

    public = [k.class_iri.rsplit("/", 1)[-1] for k in catalog.KINDS]
    public = [{"E21_Person": "Person"}.get(name, name) for name in public]

    def touches(name: str) -> bool:
        return any(p in ancestors(name) or name in ancestors(p) for p in public)

    uses: list[tuple[str, str | None, dict]] = [
        (slot, body.get("domain"), body) for slot, body in slots.items()
    ]
    for cls, body in classes.items():
        body = body or {}
        for slot in body.get("slots") or []:
            override = (body.get("slot_usage") or {}).get(slot) or {}
            uses.append((slot, cls, {**(slots.get(slot) or {}), **override}))
        for slot, attribute in (body.get("attributes") or {}).items():
            uses.append((slot, cls, attribute or {}))

    out = set()
    for slot, domain, body in uses:
        ranges = [body.get("range")]
        ranges += [r.get("range") for r in body.get("any_of") or []]
        ranges = [r for r in ranges if r in classes]
        if ranges and ((domain and touches(domain)) or any(map(touches, ranges))):
            out.add(slot)
    return out


class RelationLabelCoverageTest(SimpleTestCase):
    def test_every_reachable_ontology_slot_has_a_label(self):
        reachable = reachable_slots()
        self.assertIn("has_current_location", reachable)
        self.assertEqual(sorted(reachable - set(catalog.PREDICATE_LABELS)), [])

    def test_every_form_relation_of_a_public_record_has_a_label(self):
        classes = get_effective_registry_payload()["classes"]
        endpoints = {
            classes[k.key].get("apiEndpoint") for k in catalog.KINDS if k.key in classes
        }
        missing = set()
        for key, entry in classes.items():
            for field in entry.get("fields") or []:
                if field.get("type") != "relation":
                    continue
                endpoint = field.get("relationEndpoint")
                if not endpoint or endpoint.rstrip("/").endswith("data_sources"):
                    continue  # a value or a citation, not a link
                if key in catalog.KIND_BY_KEY or endpoint in endpoints:
                    if field["key"] not in catalog.PREDICATE_LABELS:
                        missing.add(field["key"])
        self.assertEqual(sorted(missing), [])

    def test_labels_are_present_in_both_directions(self):
        for code, pair in catalog.PREDICATE_LABELS.items():
            self.assertEqual(len(pair), 2, code)
            self.assertTrue(all(pair), code)


class TestContributorRelationsTest(TestCase):
    """Test seeds stay out of the public record, as out of the report."""

    def test_an_assertion_from_a_test_contributor_is_not_shown(self):
        structure = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="temple", status="accepted"
        )
        deity = Deity.objects.create(name="Test Deity", status="accepted")
        assertion = HeritageAssertion.objects.create(
            content_type=ContentType.objects.get_for_model(ArchitecturalStructure),
            object_id=structure.pk,
            object_content_type=ContentType.objects.get_for_model(Deity),
            object_object_id=deity.pk,
            asserted_property="relationship.invokes_deity",
            reconciliation_status="accepted",
            confidence="likely",
            contributed_by="test-seed",
        )
        kind = catalog.KIND_BY_KEY["structure"]
        self.assertEqual(catalog.relations_for(kind, structure), [])
        self.assertEqual(catalog.relations_for(catalog.KIND_BY_KEY["deity"], deity), [])
        assertion.contributed_by = "someone"
        assertion.save()
        self.assertEqual(
            [r["label"] for r in catalog.relations_for(kind, structure)], ["Invokes"]
        )


class KumariTargetTest(TestCase):
    """A Kumari record can identify a living child: nothing points a reader at one."""

    def test_no_relation_reaches_a_kumari_record(self):
        structure = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="temple", status="accepted"
        )
        for model in (KumariTenure, KumariSelection, KumariRetirement):
            record = model.objects.create(
                name=f"Test {model.__name__}", status="accepted"
            )
            HeritageAssertion.objects.create(
                content_type=ContentType.objects.get_for_model(ArchitecturalStructure),
                object_id=structure.pk,
                object_content_type=ContentType.objects.get_for_model(model),
                object_object_id=record.pk,
                asserted_property="relationship.invokes_deity",
                reconciliation_status="accepted",
                confidence="likely",
                contributed_by="someone",
            )
        kind = catalog.KIND_BY_KEY["structure"]
        self.assertEqual(catalog.relations_for(kind, structure), [])
        self.assertEqual(catalog.relations_for(kind, structure, detail=True), [])
        self.assertEqual(build_report()["relations"]["total"], 0)
