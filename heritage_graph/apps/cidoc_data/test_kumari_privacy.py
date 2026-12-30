"""Kumari records can identify living children: no public surface carries them.

Every record here is invented test data.
"""

import tempfile
from io import StringIO

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    DataSource,
    Deity,
    HeritageAssertion,
    KumariRetirement,
    KumariSelection,
    KumariTenure,
)
from apps.cidoc_data.publication_policy import unpublished_resource_iris
from apps.graph.kg_engine.engine import KnowledgeGraphEngine
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.uris import cultural_entity_uri, resource_uri_for_instance
from apps.heritage_data.models import CulturalEntity, ReviewerRole, Revision
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

CIDOC = "/api/v1/cidoc/"
ROUTES = {
    KumariTenure: "kumari_tenures",
    KumariSelection: "kumari_selections",
    KumariRetirement: "kumari_retirements",
}


def _ct(model):
    return ContentType.objects.get_for_model(model)


def rows(response):
    data = response.json()
    return data["results"] if isinstance(data, dict) else data


class KumariPrivacyTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        cls.owner = User.objects.create_user(username="owner", email="o@example.org")
        cls.other = User.objects.create_user(username="other", email="x@example.org")
        cls.staff = User.objects.create_user(
            username="staff", email="s@example.org", is_staff=True
        )
        cls.reviewer = User.objects.create_user(
            username="reviewer", email="r@example.org"
        )
        ReviewerRole.objects.create(
            user=cls.reviewer, role="community_reviewer", is_active=True
        )
        cls.records = [
            model.objects.create(
                name=f"Test {model.__name__}", status="accepted", contributor="owner"
            )
            for model in ROUTES
        ]
        cls.tenure = cls.records[0]
        cls.structure = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="temple", status="accepted"
        )
        cls.deity = Deity.objects.create(name="Test Deity", status="accepted")
        source = DataSource.objects.create(name="Test source", source_type="web")
        common = {
            "source": source,
            "confidence": "likely",
            "reconciliation_status": "accepted",
            "contributed_by": "someone",
        }
        cls.about = HeritageAssertion.objects.create(
            content_type=_ct(KumariTenure),
            object_id=cls.tenure.pk,
            object_content_type=_ct(Deity),
            object_object_id=cls.deity.pk,
            asserted_property="relationship.invokes_deity",
            **common,
        )
        cls.pointing = HeritageAssertion.objects.create(
            content_type=_ct(ArchitecturalStructure),
            object_id=cls.structure.pk,
            object_content_type=_ct(KumariTenure),
            object_object_id=cls.tenure.pk,
            asserted_property="relationship.invokes_deity",
            **common,
        )
        cls.plain = HeritageAssertion.objects.create(
            content_type=_ct(ArchitecturalStructure),
            object_id=cls.structure.pk,
            object_content_type=_ct(Deity),
            object_object_id=cls.deity.pk,
            asserted_property="relationship.invokes_deity",
            **common,
        )
        cls.wrapper = CulturalEntity.objects.create(
            name="Test Tenure Wrapper",
            category="ritual",
            status="accepted",
            contributor=cls.owner,
            cidoc_content_type=_ct(KumariTenure),
            cidoc_object_id=cls.tenure.pk,
        )
        Revision.objects.create(
            entity=cls.wrapper,
            revision_number=1,
            created_by=cls.owner,
            data={"_cidoc_model": "KumariTenure", "_cidoc_id": cls.tenure.pk},
        )

    def as_user(self, user):
        self.client.force_authenticate(user)

    def test_records_are_hidden_from_everyone_else(self):
        for user in (None, self.other):
            self.as_user(user)
            for record in self.records:
                url = f"{CIDOC}{ROUTES[type(record)]}/"
                with self.subTest(user=user, url=url):
                    self.assertEqual(rows(self.client.get(url)), [])
                    self.assertEqual(
                        rows(self.client.get(url + "?status=accepted")), []
                    )
                    self.assertEqual(
                        self.client.get(f"{url}{record.pk}/").status_code, 404
                    )

    def test_contributor_and_curators_keep_access(self):
        for user in (self.owner, self.reviewer, self.staff):
            self.as_user(user)
            for record in self.records:
                url = f"{CIDOC}{ROUTES[type(record)]}/"
                with self.subTest(user=user.username, url=url):
                    self.assertEqual(
                        self.client.get(f"{url}{record.pk}/").status_code, 200
                    )
                    self.assertEqual(len(rows(self.client.get(url))), 1)

    def test_claims_about_or_pointing_at_them_are_hidden(self):
        for user in (None, self.other):
            self.as_user(user)
            with self.subTest(user=user):
                ids = {r["id"] for r in rows(self.client.get(f"{CIDOC}assertions/"))}
                self.assertEqual(ids, {str(self.plain.pk)})
        self.as_user(self.reviewer)
        self.assertEqual(len(rows(self.client.get(f"{CIDOC}assertions/"))), 3)

    def test_related_records_do_not_name_them(self):
        response = self.client.get(f"{CIDOC}related/?domain=kumari_tenure&id=1")
        self.assertEqual(response.json()["total_related"], 0)

    def test_the_contribution_wrapper_is_hidden(self):
        data = "/api/v1/data/"
        for user in (None, self.other):
            self.as_user(user)
            with self.subTest(user=user):
                listed = rows(self.client.get(f"{data}cultural-entities/"))
                self.assertNotIn("Test Tenure Wrapper", str(listed))
                detail = f"{data}cultural-entities/{self.wrapper.entity_id}/"
                self.assertEqual(self.client.get(detail).status_code, 404)
                revisions = self.client.get(f"{data}revisions/")
                self.assertNotIn("KumariTenure", revisions.content.decode())
        for user in (self.owner, self.reviewer):
            self.as_user(user)
            detail = f"{data}cultural-entities/{self.wrapper.entity_id}/"
            self.assertEqual(self.client.get(detail).status_code, 200)

    def test_a_published_one_still_follows_the_published_workflow(self):
        self.as_user(self.owner)
        url = f"{CIDOC}kumari_tenures/{self.tenure.pk}/"
        self.assertEqual(self.client.delete(url).status_code, 403)
        self.assertTrue(KumariTenure.objects.filter(pk=self.tenure.pk).exists())

    def test_the_reviewed_graph_view_excludes_their_iris(self):
        excluded = unpublished_resource_iris()
        for record in self.records:
            self.assertIn(resource_uri_for_instance(record), excluded)


class KumariGraphTest(APITestCase):
    """What an earlier projection left in the store goes on the next rebuild."""

    def test_rdf_rebuild_removes_projected_triples(self):
        store_dir = tempfile.mkdtemp(prefix="hg_kumari_oxigraph_")
        tenure = KumariTenure.objects.create(name="Test Tenure", status="accepted")
        structure = ArchitecturalStructure.objects.create(
            name="Test Temple", structure_type="temple", status="accepted"
        )
        wrapper = CulturalEntity.objects.create(
            name="Test Tenure Wrapper",
            category="ritual",
            status="accepted",
            contributor=get_user_model().objects.create_user(
                username="owner2", email="o2@example.org"
            ),
            cidoc_content_type=_ct(KumariTenure),
            cidoc_object_id=tenure.pk,
        )
        claim = HeritageAssertion.objects.create(
            content_type=_ct(ArchitecturalStructure),
            object_id=structure.pk,
            object_content_type=_ct(KumariTenure),
            object_object_id=tenure.pk,
            asserted_property="relationship.invokes_deity",
            reconciliation_status="accepted",
            confidence="likely",
        )
        with override_settings(
            RDF_SYNC_ENABLED=True,
            OXIGRAPH_STORE_PATH=store_dir,
            RDF_ENDPOINT_URL="",
            RDF_QUERY_URL="",
            MEDIA_ROOT=tempfile.mkdtemp(),
        ):
            engine = KnowledgeGraphEngine()
            iri = resource_uri_for_instance(tenure)
            public = GraphPartition.PUBLIC.uri()
            graphs = (public, GraphPartition.ASSERTION.uri(suffix=str(claim.pk)))
            pred = "https://example.org/test/says"
            # As projected before these records were private.
            for graph in graphs:
                for subject, obj in (
                    (iri, resource_uri_for_instance(structure)),
                    (resource_uri_for_instance(structure), iri),
                ):
                    engine.store.upsert_object_triple(
                        subject_uri=subject,
                        pred_uri=pred,
                        object_uri=obj,
                        graph_uri=graph,
                    )
            engine.store.upsert_object_triple(
                subject_uri=cultural_entity_uri(wrapper.entity_id),
                pred_uri=pred,
                object_uri=resource_uri_for_instance(structure),
                graph_uri=public,
            )
            engine.store.upsert_object_triple(
                subject_uri=resource_uri_for_instance(structure),
                pred_uri="https://cair-nepal.org/heritagegraph/invokesDeity",
                object_uri=iri,
                graph_uri=public,
            )

            def left():
                return engine.query(
                    "SELECT ?g ?s ?o WHERE { GRAPH ?g { ?s ?p ?o . "
                    f"FILTER(?s = <{iri}> || ?o = <{iri}> || "
                    f"?s = <{cultural_entity_uri(wrapper.entity_id)}>) }} }}"
                )

            self.assertTrue(left())
            call_command("rdf_rebuild", stdout=StringIO())
            self.assertEqual(left(), [])
            # Neither a later save nor a wrapper sync puts them back.
            engine.publish_cultural_entity(wrapper)
            engine.publish_metadata_instance(tenure)
            self.assertEqual(left(), [])
