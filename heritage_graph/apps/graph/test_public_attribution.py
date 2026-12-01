"""Public RDF names no contributor by default (#95).

``contributed_by`` may hold an email address or a name and ``attributed_to_agent``
is often a username. Both stay in the database (internal provenance); the nanopub,
RDF-star exports and the projected provenance graph use ``public_attribution``.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.graph.test_public_attribution
"""

from __future__ import annotations

import tempfile
from pathlib import Path

from apps.cidoc_data.models import HeritageAssertion, Person
from apps.cidoc_data.publication_policy import (
    ANONYMOUS_ATTRIBUTION,
    public_attribution,
)
from apps.graph.kg_engine.assertion_projection import build_slot_assertion_triples
from apps.graph.kg_engine.nanopub_export import export_nanopubs
from apps.graph.kg_engine.rdfstar_export import export_rdfstar_trig
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase, override_settings

EMAIL = "jane.researcher@example.org"
USERNAME = "jane_researcher"


@override_settings(RDF_RESOURCE_BASE_URI="http://example.org/resource")
class PublicAttributionTests(TestCase):
    def setUp(self):
        self.ct = ContentType.objects.get_for_model(Person)
        self.a = Person.objects.create(
            name="Alpha", status="accepted", visibility="public"
        )
        self.b = Person.objects.create(
            name="Beta", status="accepted", visibility="public"
        )

    def _assertion(self, *, agent=USERNAME, by=EMAIL, edge=True):
        kw = dict(
            content_type=self.ct,
            object_id=self.a.pk,
            reconciliation_status="accepted",
            confidence="certain",
            attributed_to_agent=agent,
            contributed_by=by,
            asserted_value="",
        )
        if edge:
            kw.update(
                object_content_type=self.ct,
                object_object_id=self.b.pk,
                asserted_property="relationship.related_to",
            )
        else:
            kw.update(asserted_property="name", asserted_value="Alpha")
        return HeritageAssertion.objects.create(**kw)

    def test_a_person_is_attributed_anonymously(self):
        self.assertEqual(public_attribution(self._assertion()), ANONYMOUS_ATTRIBUTION)

    def test_a_machine_pipeline_agent_keeps_its_label(self):
        a = self._assertion(agent="pipeline/extractor-v1", by="")
        self.assertEqual(public_attribution(a), "pipeline/extractor-v1")

    def test_a_contributor_email_in_the_agent_field_is_not_published(self):
        self.assertEqual(
            public_attribution(self._assertion(agent=EMAIL)), ANONYMOUS_ATTRIBUTION
        )

    def test_internal_provenance_is_preserved(self):
        a = self._assertion()
        a.refresh_from_db()
        self.assertEqual(a.contributed_by, EMAIL)
        self.assertEqual(a.attributed_to_agent, USERNAME)

    def test_rdfstar_export_names_no_one(self):
        self._assertion()
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "a.trig"
            self.assertEqual(export_rdfstar_trig(out), 1)
            text = out.read_text(encoding="utf-8")
        self.assertNotIn(EMAIL, text)
        self.assertNotIn(USERNAME, text)
        self.assertIn(ANONYMOUS_ATTRIBUTION, text)

    def test_nanopub_export_names_no_one(self):
        self._assertion()
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(export_nanopubs(Path(tmp)), 1)
            text = "".join(p.read_text(encoding="utf-8") for p in Path(tmp).iterdir())
        self.assertNotIn(EMAIL, text)
        self.assertNotIn(USERNAME, text)
        self.assertIn(ANONYMOUS_ATTRIBUTION, text)

    def test_the_projected_provenance_graph_names_no_one(self):
        a = self._assertion(edge=False)
        triples = build_slot_assertion_triples(
            a,
            subject_uri="http://example.org/s",
            pred_uri="http://example.org/p",
            literal_value="Alpha",
            resource_uri_fn=lambda obj: "http://example.org/o",
        )
        rendered = repr(triples)
        self.assertNotIn(EMAIL, rendered)
        self.assertNotIn(USERNAME, rendered)
        self.assertIn(ANONYMOUS_ATTRIBUTION, rendered)
