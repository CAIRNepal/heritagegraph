"""tools/kg_export_to_dataset.py: reduce a KG export to an uploadable dataset.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions
"""

import importlib.util
from pathlib import Path

from apps.dataset_submissions import catalog_sync
from apps.dataset_submissions.validation import validate_turtle
from django.test import TestCase
from rdflib import RDF, RDFS, Graph, Literal, URIRef

_TOOL = Path(__file__).resolve().parents[4] / "tools" / "kg_export_to_dataset.py"
_spec = importlib.util.spec_from_file_location("kg_export_to_dataset", _TOOL)
tool = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(tool)

HG = tool.HG
OLD = "https://data.cairnepal.org/heritage/resource/"
NEW = tool.DEFAULT_RESOURCE_NS
GEO = "http://www.opengis.net/ont/geosparql#"

PREFIXES = f"""@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix crm: <http://www.cidoc-crm.org/cidoc-crm/> .
@prefix hg: <{HG}> .
@prefix geo: <{GEO}> .
"""

EXPORT = (
    PREFIXES
    + f"""
<{OLD}monument/s1> a hg:ArchitecturalStructure ;
    rdfs:label "Nyatapola" ;
    hg:existenceStatus <{HG}ExistenceStatus#Extant> ;
    hg:hasArchitecturalStyle <{HG}ArchitecturalStyle#Pagoda> , <http://vocab.getty.edu/aat/300004829> ;
    geo:hasGeometry <{OLD}geometry/g1> ;
    hg:hasMainDeity <{OLD}deity/d1> ;
    hg:containsObject <{OLD}object/o1> ;
    hg:hasCurrentLocation <{OLD}place/p1> .
<{OLD}geometry/g1> a geo:Geometry ; geo:asWKT "POINT(85.4 27.6)" .
<{OLD}object/o1> a hg:HumanMadeObject ; rdfs:label "A brick" .
<{OLD}place/p1> a hg:Place ; rdfs:label "Taumadhi" .

<{OLD}monument/s2> a hg:ArchitecturalStructure , hg:BuddhistMonument ;
    rdfs:label "Swayambhu" .

<{OLD}deity/d1> a hg:Deity ;
    rdfs:label "Siddhi Lakshmi" ;
    hg:hasReligiousTradition "Hindu, Shaiva" .

<{OLD}event/e1> a hg:RitualEvent , hg:Consecration ;
    rdfs:label "Consecration of Nyatapola" .
<{OLD}event/e2> a hg:RitualEvent , hg:Consecration ;
    rdfs:label "Consecration of Swayambhu" ;
    crm:P16_used_specific_object <http://example.org/object/o9> .
"""
)


def convert(text: str = EXPORT):
    source = Graph()
    source.parse(data=text, format="turtle")
    return tool.convert(source)


def u(path: str) -> URIRef:
    return URIRef(NEW + path)


class ConverterTests(TestCase):
    def setUp(self):
        self.out, self.report = convert()

    def test_keeps_only_catalog_records_under_the_required_namespace(self):
        subjects = {str(s) for s in self.out.subjects()}
        self.assertTrue(all(s.startswith(NEW) for s in subjects), subjects)
        self.assertEqual(self.report["subjects_in"], 8)
        self.assertEqual(self.report["subjects_out"], 5)
        self.assertEqual(
            dict(self.report["by_class"]),
            {"structure": 1, "monument": 1, "deity": 1, "ritual": 2},
        )

    def test_iri_key_follows_the_class_not_the_old_path(self):
        self.assertIn(
            (u("structure/s1"), RDF.type, URIRef(HG + "ArchitecturalStructure")),
            self.out,
        )
        self.assertIn((u("ritual/e1"), RDF.type, URIRef(HG + "RitualEvent")), self.out)

    def test_a_structure_that_is_also_a_monument_keeps_the_subclass_only(self):
        types = set(self.out.objects(u("monument/s2"), RDF.type))
        self.assertEqual(types, {URIRef(HG + "BuddhistMonument")})

    def test_links_between_kept_records_are_rewritten_and_others_dropped(self):
        self.assertIn(
            (u("structure/s1"), URIRef(HG + "hasMainDeity"), u("deity/d1")), self.out
        )
        predicates = {str(p) for p in self.out.predicates(u("structure/s1"))}
        self.assertNotIn(HG + "containsObject", predicates)
        self.assertNotIn(HG + "hasCurrentLocation", predicates)
        self.assertEqual(self.report["dropped_links"][HG + "containsObject"], 1)

    def test_geometry_becomes_asWKT_on_the_record(self):
        wkt = list(self.out.objects(u("structure/s1"), URIRef(GEO + "asWKT")))
        self.assertEqual([str(w) for w in wkt], ["POINT(85.4 27.6)"])
        self.assertEqual(wkt[0].datatype, URIRef(GEO + "wktLiteral"))
        self.assertNotIn(GEO + "hasGeometry", {str(p) for p in self.out.predicates()})

    def test_enum_iris_become_the_schemas_literals_and_foreign_values_are_dropped(self):
        status = list(
            self.out.objects(u("structure/s1"), URIRef(HG + "existenceStatus"))
        )
        self.assertEqual(status, [Literal("Extant")])
        style = list(
            self.out.objects(u("structure/s1"), URIRef(HG + "hasArchitecturalStyle"))
        )
        self.assertEqual(
            style, [Literal("Pagoda")]
        )  # the Getty AAT concept is not an enum value

    def test_religious_tradition_text_becomes_a_vocabulary_iri(self):
        value = next(
            self.out.objects(u("deity/d1"), URIRef(HG + "hasReligiousTradition"))
        )
        self.assertEqual(value, URIRef(HG + "ReligiousTradition#Hindu%2C%20Shaiva"))

    def test_a_type_is_dropped_only_when_its_required_facts_are_missing(self):
        consecration = URIRef(HG + "Consecration")
        self.assertNotIn(consecration, set(self.out.objects(u("ritual/e1"), RDF.type)))
        self.assertIn(consecration, set(self.out.objects(u("ritual/e2"), RDF.type)))
        self.assertEqual(self.report["types_dropped"][str(consecration)], 1)

    def test_a_long_token_is_shortened_deterministically_and_stays_valid(self):
        long_token = "a_very_long_name_" * 6
        text = (
            PREFIXES + f'<{OLD}deity/{long_token}> a hg:Deity ; rdfs:label "Long" .\n'
        )
        first, report = convert(text)
        second, _ = convert(text)
        (subject,) = {str(s) for s in first.subjects()}
        self.assertEqual(subject, str(next(second.subjects())))
        self.assertTrue(tool.TOKEN_RE.fullmatch(subject.rsplit("/", 1)[1]))
        self.assertEqual(report["tokens_shortened"], 1)

    def test_two_records_that_would_share_an_iri_are_refused(self):
        text = (
            PREFIXES
            + f'<{OLD}deity/x> a hg:Deity ; rdfs:label "A" .\n'
            + f'<{OLD}object/x> a hg:Deity ; rdfs:label "B" .\n'
        )
        with self.assertRaises(tool.ConversionError):
            convert(text)

    def test_a_record_with_two_unrelated_catalog_classes_is_refused(self):
        text = PREFIXES + f'<{OLD}deity/x> a hg:Deity , hg:Guthi ; rdfs:label "A" .\n'
        with self.assertRaises(tool.ConversionError):
            convert(text)

    def test_the_output_passes_the_dataset_validation(self):
        report = validate_turtle(
            self.out.serialize(format="turtle").encode(), budget=60
        )
        self.assertEqual(
            report["shacl"]["violations"], [], report["shacl"]["violations"]
        )
        self.assertEqual(report["namespace_errors"], [])
        self.assertTrue(report["conforms"])

    def test_the_importer_reads_the_converted_values(self):
        plan = catalog_sync.plan_catalog(self.out)
        by_iri = {p.iri: p for p in plan.subjects}
        self.assertEqual(len(by_iri), 5)
        self.assertEqual(
            by_iri[NEW + "deity/d1"].fields["religious_tradition"], "Hindu, Shaiva"
        )
        structure = by_iri[NEW + "structure/s1"].fields
        self.assertEqual(structure["existence_status"], "Extant")
        self.assertEqual(structure["architectural_style"], "Pagoda")
        self.assertEqual(structure["point"], "27.6, 85.4")

    def test_a_label_in_the_file_wins_over_the_vocabulary_fragment(self):
        graph = Graph()
        graph.parse(
            data=PREFIXES
            + f"""<{NEW}deity/d9> a hg:Deity ; rdfs:label "Bhairab" ;
    hg:hasReligiousTradition <{NEW}tradition/t1> .
<{NEW}tradition/t1> rdfs:label "Shaiva" .
""",
            format="turtle",
        )
        (planned,) = catalog_sync.plan_catalog(graph).subjects
        self.assertEqual(planned.fields["religious_tradition"], "Shaiva")
        self.assertIn(RDFS.label, set(graph.predicates()))
