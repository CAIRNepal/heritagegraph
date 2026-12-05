"""Seam 2 of the entity-page spec: the pagemap generator.

Runs the real generation step (``tools/linkml_generate_registry.py``) against valid and
invalid pagemap / step-map inputs and asserts on build success or failure and on the
generated artifact consumed by Python (JSON) and TypeScript.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.cidoc_data.test_pagemap_generator -v2
"""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml
from django.test import SimpleTestCase, TestCase

ROOT = Path(__file__).resolve().parents[3]
GENERATOR = ROOT / "tools" / "linkml_generate_registry.py"
REAL_PAGEMAP = ROOT / "tools" / "ui-pagemap.yaml"
REAL_CLASSMAP = ROOT / "tools" / "ui-classmap.yaml"


def _pagemap(**structure_overrides):
    domain = {
        "carousels": [
            {
                "key": "places",
                "title": "Places",
                "role": "place",
                "path": "P55/E53",
            }
        ]
    }
    domain.update(structure_overrides)
    return {"version": 1, "domains": {"structure": domain}}


def _carousel(path):
    return [{"key": "x", "title": "X", "role": "r", "path": path}]


class PagemapGeneratorTest(SimpleTestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.tmp = Path(self._tmp.name)

    def _generate(self, pagemap, classmap=None):
        pagemap_path = self.tmp / "pagemap.yaml"
        pagemap_path.write_text(yaml.safe_dump(pagemap), encoding="utf-8")
        classmap_path = REAL_CLASSMAP
        if classmap is not None:
            classmap_path = self.tmp / "classmap.yaml"
            classmap_path.write_text(yaml.safe_dump(classmap), encoding="utf-8")
        out_json = self.tmp / "registry.json"
        out_ts = self.tmp / "registry.ts"
        proc = subprocess.run(
            [
                sys.executable,
                str(GENERATOR),
                "--pagemap", str(pagemap_path),
                "--classmap", str(classmap_path),
                "--out-json", str(out_json),
                "--out-ts", str(out_ts),
            ],
            capture_output=True,
            text=True,
            cwd=ROOT,
        )
        return proc, out_json, out_ts

    def _real_classmap(self):
        return yaml.safe_load(REAL_CLASSMAP.read_text(encoding="utf-8"))

    def _structure_carousels(self, out_json):
        payload = json.loads(out_json.read_text(encoding="utf-8"))
        return payload["pagemap"]["domains"]["structure"]["carousels"]

    # --- valid input -------------------------------------------------------

    def test_valid_pagemap_generates_artifact_for_python_and_typescript(self):
        proc, out_json, out_ts = self._generate(_pagemap())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        carousel = self._structure_carousels(out_json)[0]
        self.assertEqual(carousel["key"], "places")
        self.assertEqual(carousel["role"], "place")
        self.assertEqual(carousel["target"], "location")
        ts = out_ts.read_text(encoding="utf-8")
        self.assertIn('"pagemap"', ts)
        self.assertIn('"places"', ts)

    def test_multi_hop_path_compiles_to_a_bounded_join_chain(self):
        proc, out_json, _ = self._generate(
            _pagemap(
                carousels=[
                    {
                        "key": "production_place",
                        "title": "Place of production",
                        "role": "place",
                        "path": "P108i/E12/P7/E53",
                    }
                ]
            )
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        c = self._structure_carousels(out_json)[0]
        self.assertEqual(c["target"], "location")
        self.assertEqual(
            [s["relation"] for s in c["steps"]], ["production_events", "took_place_at"]
        )
        # one prefetch chain: base query + one query per hop, independent of row count.
        self.assertEqual(c["prefetch_related"], ["production_events__took_place_at"])
        self.assertEqual(c["select_related"], [])
        self.assertEqual(c["max_queries"], 3)

    def test_single_valued_path_is_a_pure_select_related_join(self):
        proc, out_json, _ = self._generate(_pagemap())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        c = self._structure_carousels(out_json)[0]
        self.assertEqual(c["select_related"], ["has_current_location"])
        self.assertEqual(c["prefetch_related"], [])
        self.assertEqual(c["max_queries"], 1)

    def test_shipped_pagemap_builds_with_the_shipped_step_map(self):
        pagemap = yaml.safe_load(REAL_PAGEMAP.read_text(encoding="utf-8"))
        proc, out_json, _ = self._generate(pagemap)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        domains = json.loads(out_json.read_text(encoding="utf-8"))["pagemap"]["domains"]
        self.assertIn("structure", domains)
        for section in ("header", "facts", "carousels", "media", "story", "sources"):
            self.assertIn(section, domains["structure"])

    # --- invalid input -----------------------------------------------------

    def test_unknown_domain_fails_the_build(self):
        proc, out_json, _ = self._generate(
            {"version": 1, "domains": {"spaceship": {"carousels": []}}}
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("unknown domain 'spaceship'", proc.stderr)
        self.assertFalse(out_json.exists())

    def test_unknown_class_code_fails_the_build(self):
        proc, _, _ = self._generate(_pagemap(carousels=_carousel("P55/E999")))
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("unknown class 'E999'", proc.stderr)

    def test_unknown_property_code_fails_the_build(self):
        proc, _, _ = self._generate(_pagemap(carousels=_carousel("P99999/E53")))
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("unknown property 'P99999'", proc.stderr)

    def test_unmapped_crm_step_fails_the_build(self):
        # P7 and E53 both exist in the step map, but not as a step out of a structure.
        proc, _, _ = self._generate(_pagemap(carousels=_carousel("P7/E53")))
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("unmapped CRM step", proc.stderr)
        self.assertIn("structure -P7-> E53", proc.stderr)

    def test_unknown_field_in_header_fails_the_build(self):
        proc, _, _ = self._generate(_pagemap(header={"title": "no_such_slot"}))
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("unknown property 'no_such_slot'", proc.stderr)

    def test_step_map_naming_an_unknown_class_fails_the_build(self):
        classmap = self._real_classmap()
        classmap["steps"][0]["to"] = "not_a_class"
        proc, _, _ = self._generate(_pagemap(), classmap=classmap)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("unknown class 'not_a_class'", proc.stderr)

    def test_step_map_naming_an_unknown_ontology_property_fails_the_build(self):
        classmap = self._real_classmap()
        classmap["steps"][0]["property"] = "not_a_slot"
        proc, _, _ = self._generate(_pagemap(), classmap=classmap)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("unknown property 'not_a_slot'", proc.stderr)


class CompiledPagemapAgainstModelsTest(TestCase):
    """The shipped artifact must match the real models and stay within its query bound."""

    @classmethod
    def setUpTestData(cls):
        from apps.cidoc_data.models import (
            ArchitecturalStructure,
            Guthi,
            Location,
            Production,
            TransferOfCustody,
        )

        cls.structures = []
        for i in range(4):
            loc = Location.objects.create(name=f"Loc {i}", type="temple", current_status="preserved")
            s = ArchitecturalStructure.objects.create(
                name=f"S{i}", structure_type="Temple", has_current_location=loc
            )
            Production.objects.create(name=f"P{i}", produced_object=s, took_place_at=loc)
            guthi = Guthi.objects.create(name=f"G{i}")
            TransferOfCustody.objects.create(
                name=f"T{i}", transferred_object=s, transferred_to_guthi=guthi
            )
            cls.structures.append(s)

    def _compiled(self):

        path = ROOT / "heritage_graph_ui" / "src" / "lib" / "ontology" / "registry.generated.json"
        return json.loads(path.read_text(encoding="utf-8"))["pagemap"]

    def test_every_step_resolves_to_a_real_relation_and_table(self):
        from apps.cidoc_data.cidoc_registry_keys import model_for_registry_key

        for domain in self._compiled()["domains"].values():
            for carousel in domain["carousels"]:
                for step in carousel["steps"]:
                    model = model_for_registry_key(step["from"])
                    field = model._meta.get_field(step["relation"])
                    self.assertEqual(field.related_model._meta.db_table, step["table"])
                    self.assertEqual(field.many_to_one or field.one_to_one, step["direction"] == "forward")

    def test_each_carousel_loads_within_its_declared_query_bound_regardless_of_rows(self):
        from apps.cidoc_data.models import ArchitecturalStructure

        for carousel in self._compiled()["domains"]["structure"]["carousels"]:
            qs = ArchitecturalStructure.objects.all()
            if carousel["select_related"]:
                qs = qs.select_related(*carousel["select_related"])
            if carousel["prefetch_related"]:
                qs = qs.prefetch_related(*carousel["prefetch_related"])
            with self.assertNumQueries(carousel["max_queries"]):
                for s in qs:
                    obj = [s]
                    for step in carousel["steps"]:
                        nxt = []
                        for o in obj:
                            val = getattr(o, step["relation"])
                            nxt.extend(val.all() if step["direction"] == "reverse" else [val])
                        obj = nxt
