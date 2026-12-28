"""Where an accepted event claim may write in the graph. Test data."""

import tempfile

from apps.cidoc_data.models import ArchitecturalStructure, DataSource, HeritageAssertion
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.store import KnowledgeGraphStore
from apps.graph.kg_engine.uris import resource_uri_for_instance
from apps.heritage_data.models import Project, ProjectMembership, ReviewerRole
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import override_settings
from rest_framework.test import APITestCase

URL = "/api/v1/cidoc/assertions/"
_TMP_STORE = tempfile.mkdtemp(prefix="hg_named_graph_oxigraph_")
SENTINEL = (
    "<https://example.org/test/s> <https://example.org/test/p> "
    "<https://example.org/test/o> ."
)


def _users(cls):
    User = get_user_model()
    cls.user = User.objects.create_user(username="plain", email="p@example.org")
    cls.reviewer = User.objects.create_user(username="rev", email="r@example.org")
    ReviewerRole.objects.create(
        user=cls.reviewer, role="community_reviewer", is_active=True
    )
    cls.owner = User.objects.create_user(username="owner", email="o@example.org")
    cls.project = Project.objects.create(
        title="Test project", slug="test-project", owner=cls.owner
    )
    cls.structure = ArchitecturalStructure.objects.create(
        name="Test Temple", structure_type="temple", status="accepted"
    )
    cls.source = DataSource.objects.create(name="Test source", source_type="web")


class AssertionScopePermissionTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        _users(cls)

    def payload(self, **extra):
        return {
            "content_type": ContentType.objects.get_for_model(self.structure).pk,
            "object_id": self.structure.pk,
            "asserted_property": "was_produced_by",
            "source": str(self.source.pk),
            "confidence": "likely",
            **extra,
        }

    def post(self, user, **extra):
        self.client.force_authenticate(user)
        return self.client.post(URL, self.payload(**extra), format="json")

    def test_a_contributor_cannot_choose_the_graph(self):
        response = self.post(self.user, named_graph=GraphPartition.PUBLIC.uri())
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(HeritageAssertion.objects.count(), 0)

    def test_a_contributor_cannot_set_it_by_update(self):
        mine = self.post(self.user).json()["id"]
        response = self.client.patch(
            f"{URL}{mine}/",
            {"named_graph": GraphPartition.PUBLIC.uri()},
            format="json",
        )
        self.assertEqual(response.status_code, 403, response.content)

    def test_only_members_can_file_into_a_project(self):
        response = self.post(self.user, project=str(self.project.pk))
        self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(HeritageAssertion.objects.count(), 0)
        self.assertEqual(
            self.post(self.owner, project=str(self.project.pk)).status_code, 201
        )
        ProjectMembership.objects.create(project=self.project, user=self.user)
        self.assertEqual(
            self.post(self.user, project=str(self.project.pk)).status_code, 201
        )

    def test_a_reviewer_can_put_back_a_claim_already_in_a_project(self):
        mine = self.post(self.owner, project=str(self.project.pk)).json()["id"]
        self.client.force_authenticate(self.reviewer)
        response = self.client.put(
            f"{URL}{mine}/",
            self.payload(project=str(self.project.pk), data_quality_note="Checked"),
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)

    def test_a_reviewer_outside_the_project_cannot_move_a_claim_into_it(self):
        mine = self.post(self.user).json()["id"]
        self.client.force_authenticate(self.reviewer)
        response = self.client.patch(
            f"{URL}{mine}/", {"project": str(self.project.pk)}, format="json"
        )
        self.assertEqual(response.status_code, 403, response.content)


@override_settings(
    OXIGRAPH_STORE_PATH=_TMP_STORE,
    RDF_SYNC_ENABLED=True,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)
class EventNodeGraphTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        _users(cls)

    def seed(self, graph):
        store = KnowledgeGraphStore()
        store.clear_named_graph(graph)
        self.assertTrue(store.insert_ntriples(SENTINEL, graph_uri=graph))

    def triples(self, graph):
        return KnowledgeGraphStore().select(
            f"SELECT ?s ?p ?o WHERE {{ GRAPH <{graph}> {{ ?s ?p ?o }} }}"
        )

    def has_sentinel(self, graph):
        return any(r["s"] == "https://example.org/test/s" for r in self.triples(graph))

    def events(self, graph):
        subject = resource_uri_for_instance(self.structure)
        return {
            r["s"]
            for r in self.triples(graph)
            if r["o"] == subject and "/production/" in r["s"]
        }

    def claim(self, **extra):
        with self.captureOnCommitCallbacks(execute=True):
            return HeritageAssertion.objects.create(
                content_type=ContentType.objects.get_for_model(self.structure),
                object_id=self.structure.pk,
                asserted_property="was_produced_by",
                source=self.source,
                confidence="likely",
                reconciliation_status="pending",
                **extra,
            )

    def decide(self, row, status):
        with self.captureOnCommitCallbacks(execute=True):
            row.reconciliation_status = status
            row.save()

    def test_a_stored_claim_naming_a_shared_graph_writes_nothing_there(self):
        shared = [
            GraphPartition.PUBLIC.uri(),
            GraphPartition.SCHEMA.uri(),
            GraphPartition.INFERRED.uri(),
            GraphPartition.ALIGNMENT.uri(suffix="test"),
            GraphPartition.DOCUMENT.uri(suffix="test"),
            "https://cair-nepal.org/heritagegraph/graph/dataset/test",
            GraphPartition.PROJECT.uri(suffix=str(self.project.pk)),
        ]
        for graph in shared:
            with self.subTest(graph=graph):
                self.seed(graph)
                self.decide(self.claim(named_graph=graph), "accepted")
                self.assertTrue(self.has_sentinel(graph))
                self.assertEqual(self.events(graph), set())

    def test_a_project_graph_keeps_its_other_triples_and_one_node_per_claim(self):
        graph = GraphPartition.PROJECT.uri(suffix=str(self.project.pk))
        self.seed(graph)
        row = self.claim(project=self.project)
        self.decide(row, "accepted")
        first = self.events(graph)
        self.assertEqual(len(first), 1)
        self.decide(row, "accepted")
        self.assertEqual(self.events(graph), first)
        self.assertTrue(self.has_sentinel(graph))
        self.decide(row, "rejected")
        self.assertEqual(self.events(graph), set())
        self.assertTrue(self.has_sentinel(graph))

    def test_without_a_project_the_node_goes_to_the_claims_own_graph(self):
        row = self.claim()
        self.decide(row, "accepted")
        graph = GraphPartition.ASSERTION.uri(suffix=str(row.pk))
        self.assertEqual(len(self.events(graph)), 1)
