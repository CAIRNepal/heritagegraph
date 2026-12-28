"""Claims that would identify a Living Goddess stay off public surfaces. Test data."""

import tempfile
from io import StringIO
from pathlib import Path

import yaml
from apps.cidoc_data.models import (
    Deity,
    HeritageAssertion,
    KumariSelection,
    KumariTenure,
    Person,
)
from apps.cidoc_data.publication_policy import WITHHELD_SLOTS, is_withheld_property
from apps.graph.kg_engine.engine import KnowledgeGraphEngine
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.uris import (
    relationship_predicate_uri,
    resource_uri_for_instance,
)
from apps.graph.views import _assertion_provenance_map
from apps.heritage_data.models import ReviewerRole
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

ASSERTIONS = "/api/v1/cidoc/assertions/"
NAME = "Testperson Unnamed"


def _ct(model):
    return ContentType.objects.get_for_model(model)


def claim(subject, prop, target=None, **extra):
    fields = {
        "content_type": _ct(type(subject)),
        "object_id": subject.pk,
        "asserted_property": prop,
        "reconciliation_status": "accepted",
        "confidence": "likely",
        "contributed_by": "someone",
        **extra,
    }
    if target is not None:
        fields["object_content_type"] = _ct(type(target))
        fields["object_object_id"] = target.pk
    return HeritageAssertion.objects.create(**fields)


class WithheldPredicateTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        cls.other = User.objects.create_user(username="other", email="x@example.org")
        cls.reviewer = User.objects.create_user(username="rev", email="r@example.org")
        ReviewerRole.objects.create(
            user=cls.reviewer, role="community_reviewer", is_active=True
        )
        cls.person = Person.objects.create(name=NAME, status="accepted")
        cls.deity = Deity.objects.create(name="Test Deity", status="accepted")
        cls.withheld = [
            claim(cls.person, "relationship.embodied_deity", cls.deity),
            claim(cls.person, "relationship.relationship.embodiedDeity", cls.deity),
            claim(cls.person, "assumes_role", asserted_value="Test role"),
        ]
        cls.plain = claim(cls.person, "relationship.invokes_deity", cls.deity)

    def listed(self, user):
        self.client.force_authenticate(user)
        data = self.client.get(ASSERTIONS).json()
        return {r["id"] for r in (data["results"] if isinstance(data, dict) else data)}

    def test_the_list_follows_the_ontology(self):
        root = Path(__file__).resolve().parents[3]
        schema = yaml.safe_load(
            (root / "ontology" / "HeritageGraph.yaml").read_text(encoding="utf-8")
        )
        classes, slots = schema["classes"], schema["slots"]
        special = {c for c in classes if "Kumari" in c or "LivingGoddess" in c}

        def used_by(names):
            return {
                s
                for c in names
                for key in ("slots", "attributes")
                for s in (classes[c] or {}).get(key) or ()
            }

        derived = used_by(special) - used_by(set(classes) - special)
        derived |= {
            name for name, s in slots.items() if (s or {}).get("range") in special
        }
        self.assertEqual(derived, set(WITHHELD_SLOTS))

    def test_spellings_of_a_withheld_predicate_are_recognised(self):
        for prop in (
            "embodied_deity",
            "embodiedDeity",
            "relationship.embodied_deity",
            "heritageGraph:embodiedDeity",
            "https://cair-nepal.org/heritagegraph/enthronedPerson",
        ):
            with self.subTest(prop=prop):
                self.assertTrue(is_withheld_property(prop))
        for prop in ("relationship.invokes_deity", "not_embodied_deity", ""):
            with self.subTest(prop=prop):
                self.assertFalse(is_withheld_property(prop))

    def test_the_public_and_other_users_do_not_receive_the_claims(self):
        for user in (None, self.other):
            with self.subTest(user=user):
                self.assertEqual(self.listed(user), {str(self.plain.pk)})

    def test_a_reviewer_still_does(self):
        self.assertEqual(len(self.listed(self.reviewer)), 4)

    def test_the_record_pages_do_not_show_them(self):
        for ref in (f"hg-deity-{self.deity.pk}", f"hg-person-{self.person.pk}"):
            response = self.client.get(f"/api/v1/cidoc/public/records/{ref}/")
            self.assertEqual(response.status_code, 200, response.content)
            body = response.content.decode()
            self.assertNotIn("embodied", body.lower())
        self.assertIn("invokes_deity", body)

    def test_the_person_record_itself_stays_public(self):
        response = self.client.get(f"/api/v1/cidoc/persons/{self.person.pk}/")
        self.assertEqual(response.status_code, 200)

    def test_edge_provenance_leaves_them_out(self):
        preds = {p for _, p, _ in _assertion_provenance_map()}
        self.assertEqual(preds, {relationship_predicate_uri("invokes_deity")})

    def test_nothing_is_projected_and_a_rebuild_removes_what_was(self):
        with override_settings(
            RDF_SYNC_ENABLED=True,
            OXIGRAPH_STORE_PATH=tempfile.mkdtemp(prefix="hg_goddess_"),
            RDF_ENDPOINT_URL="",
            RDF_QUERY_URL="",
            GRAPH_SNAPSHOT_DIR=tempfile.mkdtemp(),
            MEDIA_ROOT=tempfile.mkdtemp(),
        ):
            engine = KnowledgeGraphEngine()
            public = GraphPartition.PUBLIC.uri()
            pred = relationship_predicate_uri("embodied_deity")
            subject = resource_uri_for_instance(self.person)
            obj = resource_uri_for_instance(self.deity)

            def count():
                return len(
                    engine.query(f"SELECT ?g WHERE {{ GRAPH ?g {{ ?s <{pred}> ?o }} }}")
                )

            for row in self.withheld:
                engine.publish_assertion(row)
            self.assertEqual(count(), 0)
            # As projected before the predicate was withheld.
            for graph in (public, GraphPartition.PROJECT.uri(suffix="test")):
                engine.store.upsert_object_triple(
                    subject_uri=subject,
                    pred_uri=pred,
                    object_uri=obj,
                    graph_uri=graph,
                )
            call_command("rdf_rebuild", stdout=StringIO())
            self.assertEqual(count(), 0)


class CuratorReportTest(APITestCase):
    def setUp(self):
        self.named = Person.objects.create(name=NAME, status="accepted")
        self.linked = Person.objects.create(name="Testperson Two", status="accepted")
        self.claimed = Person.objects.create(name="Testperson Three", status="accepted")
        self.apart = Person.objects.create(name="Testperson Four", status="accepted")
        KumariSelection.objects.create(
            name="Test Selection", selected_person=NAME, status="accepted"
        )
        KumariTenure.objects.create(
            name="Test Tenure", had_participant=str(self.linked.pk), status="accepted"
        )
        claim(self.claimed, "assumes_role", asserted_value="Test role")

    def report(self, *args):
        out = StringIO()
        call_command("report_kumari_persons", *args, stdout=out)
        return out.getvalue()

    def test_it_lists_ids_and_no_names(self):
        before = HeritageAssertion.objects.count()
        text = self.report()
        for person in (self.named, self.linked, self.claimed):
            self.assertIn(f"person {person.pk}:", text)
        self.assertNotIn(f"person {self.apart.pk}:", text)
        self.assertIn("3 person records", text)
        self.assertNotIn("Testperson", text)
        self.assertEqual(HeritageAssertion.objects.count(), before)

    def test_names_are_shown_only_when_asked(self):
        self.assertIn(NAME, self.report("--show-names"))
