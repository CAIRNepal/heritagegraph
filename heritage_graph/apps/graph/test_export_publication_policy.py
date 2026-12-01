"""Exports and deposits carry only published records (#95).

The nanopublication, RDF-star and linkset exports (and the belief graphs bundled into
a deposit) used to read every accepted assertion and every identity cluster, whatever
the visibility of the records they name. They now apply the same rule as the public
graph: a record must be published, and so must both ends of an edge.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.graph.test_export_publication_policy
"""

from __future__ import annotations

import tempfile
from pathlib import Path
from unittest import mock

from apps.cidoc_data.models import EntityCluster, HeritageAssertion, Person
from apps.cidoc_data.identity_constants import IDENTITY_SAME_REFERENT_PROPERTY
from apps.graph.kg_engine.engine import assertion_is_publishable
from apps.graph.kg_engine.linkset_export import build_linkset_ttl
from apps.graph.kg_engine.nanopub_export import export_nanopubs
from apps.graph.kg_engine.rdfstar_export import export_rdfstar_trig
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase, override_settings

BASE = "http://example.org/resource"
WIKIDATA = "https://www.wikidata.org/entity/Q1"


@override_settings(RDF_RESOURCE_BASE_URI=BASE)
class ExportPolicyTests(TestCase):
    def setUp(self):
        self.ct = ContentType.objects.get_for_model(Person)
        self.pub_a = Person.objects.create(
            name="Public A", status="accepted", visibility="public"
        )
        self.pub_b = Person.objects.create(
            name="Public B", status="accepted", visibility="public"
        )
        self.priv = Person.objects.create(
            name="Private P", status="accepted", visibility="private"
        )

    def _slot(self, person, value):
        return HeritageAssertion.objects.create(
            content_type=self.ct,
            object_id=person.pk,
            asserted_property="name",
            asserted_value=value,
            reconciliation_status="accepted",
            confidence="certain",
        )

    def _edge(self, subject, obj):
        return HeritageAssertion.objects.create(
            content_type=self.ct,
            object_id=subject.pk,
            object_content_type=self.ct,
            object_object_id=obj.pk,
            asserted_property="relationship.related_to",
            asserted_value="",
            reconciliation_status="accepted",
            confidence="certain",
        )

    def _uri(self, person):
        return f"{BASE}/person/{person.pk}"

    def test_the_rule_requires_every_named_record_to_be_published(self):
        self.assertTrue(assertion_is_publishable(self._slot(self.pub_a, "x")))
        self.assertFalse(assertion_is_publishable(self._slot(self.priv, "y")))
        self.assertTrue(assertion_is_publishable(self._edge(self.pub_a, self.pub_b)))
        self.assertFalse(assertion_is_publishable(self._edge(self.pub_a, self.priv)))
        self.assertFalse(assertion_is_publishable(self._edge(self.priv, self.pub_a)))

    def test_nanopub_export_skips_assertions_on_private_records(self):
        self._slot(self.pub_a, "kept")
        self._slot(self.priv, "SECRET-SLOT")
        self._edge(self.pub_a, self.priv)
        with tempfile.TemporaryDirectory() as tmp:
            count = export_nanopubs(Path(tmp))
            text = "".join(p.read_text(encoding="utf-8") for p in Path(tmp).iterdir())
        self.assertEqual(count, 1)
        self.assertNotIn(self._uri(self.priv), text)
        self.assertNotIn("SECRET-SLOT", text)

    def test_rdfstar_export_skips_edges_that_touch_private_records(self):
        self._edge(self.pub_a, self.pub_b)
        self._edge(self.pub_a, self.priv)
        self._edge(self.priv, self.pub_b)
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "annotations.trig"
            count = export_rdfstar_trig(out)
            text = out.read_text(encoding="utf-8")
        self.assertEqual(count, 1)
        self.assertIn(self._uri(self.pub_a), text)
        self.assertNotIn(self._uri(self.priv), text)

    def _cluster(self, person):
        cluster = EntityCluster.objects.create(
            canonical_label=person.name,
            type_scope="person",
            external_identifiers={"wikidata": WIKIDATA + str(person.pk)},
        )
        HeritageAssertion.objects.create(
            content_type=self.ct,
            object_id=person.pk,
            entity_cluster=cluster,
            asserted_property=IDENTITY_SAME_REFERENT_PROPERTY,
            asserted_value="",
            reconciliation_status="accepted",
            confidence="certain",
        )
        return cluster

    def test_linkset_lists_only_published_members(self):
        self._cluster(self.pub_a)
        self._cluster(self.priv)
        ttl = build_linkset_ttl()
        self.assertIn(self._uri(self.pub_a), ttl)
        self.assertNotIn(self._uri(self.priv), ttl)
        self.assertNotIn(f"Q1{self.priv.pk}", ttl.replace(str(self.pub_a.pk), ""))

    def test_a_cluster_with_no_published_member_is_not_exported(self):
        self._cluster(self.priv)
        ttl = build_linkset_ttl()
        self.assertNotIn("skos:exactMatch <" + WIKIDATA + str(self.priv.pk), ttl)
        self.assertNotIn("/cluster/", ttl)


class WithdrawalCleansBeliefGraphsTests(TestCase):
    """Unpublishing a record clears the graphs of the assertions that name it."""

    def setUp(self):
        self.ct = ContentType.objects.get_for_model(Person)
        self.person = Person.objects.create(
            name="Withdrawn Person", status="accepted", visibility="public"
        )
        self.other = Person.objects.create(
            name="Other Person", status="accepted", visibility="public"
        )

    def _assertion(self, **kw):
        return HeritageAssertion.objects.create(
            content_type=self.ct,
            asserted_value="",
            reconciliation_status="accepted",
            confidence="certain",
            **kw,
        )

    def test_unpublishing_withdraws_assertions_on_either_end_only(self):
        from apps.cidoc_data.rdf_signals import _project_entity_now

        subject_side = self._assertion(
            object_id=self.person.pk, asserted_property="name"
        )
        object_side = self._assertion(
            object_id=self.other.pk,
            object_content_type=self.ct,
            object_object_id=self.person.pk,
            asserted_property="relationship.related_to",
        )
        untouched = self._assertion(object_id=self.other.pk, asserted_property="name")

        self.person.visibility = "private"
        self.person.save()
        engine = mock.Mock()
        with (
            mock.patch(
                "apps.graph.kg_engine.engine.get_kg_engine", return_value=engine
            ),
            mock.patch("apps.cidoc_data.rdf_signals.delete_subject_from_store"),
        ):
            _project_entity_now(self.person)
        withdrawn = {c.args[0].pk for c in engine.unpublish_assertion.call_args_list}
        self.assertEqual(withdrawn, {subject_side.pk, object_side.pk})
        self.assertNotIn(untouched.pk, withdrawn)
