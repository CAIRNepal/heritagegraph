"""Identity clusters never name a record the reader cannot open. Test data."""

from apps.cidoc_data.identity_constants import IDENTITY_SAME_REFERENT_PROPERTY
from apps.cidoc_data.models import Deity, EntityCluster, HeritageAssertion
from apps.graph.kg_engine.museum_graph_enrichment import enrich_museum_cluster_identity
from apps.graph.kg_engine.uris import resource_uri_for_instance
from apps.heritage_data.models import ReviewerRole
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from rest_framework.test import APITestCase

URL = "/api/v1/cidoc/entity-clusters/suggest-duplicates/"
HIDDEN = "Testdeity hidden draft"
PUBLIC = "Testdeity published"


class ClusterHintVisibilityTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        cls.owner = User.objects.create_user(username="owner", email="o@example.org")
        cls.other = User.objects.create_user(username="other", email="x@example.org")
        cls.reviewer = User.objects.create_user(username="rev", email="r@example.org")
        ReviewerRole.objects.create(
            user=cls.reviewer, role="community_reviewer", is_active=True
        )
        cls.staff = User.objects.create_user(
            username="staff", email="s@example.org", is_staff=True
        )
        cls.published = Deity.objects.create(name=PUBLIC, status="accepted")
        cls.draft = Deity.objects.create(
            name=HIDDEN, status="pending_review", contributor=cls.owner.username
        )
        cls.shown = cls.cluster("Testdeity open", cls.published)
        # One hidden member hides the whole cluster, label included.
        cls.withheld = cls.cluster(HIDDEN, cls.published, cls.draft)

    @classmethod
    def cluster(cls, label, *members):
        cluster = EntityCluster.objects.create(
            canonical_label=label, type_scope="deity"
        )
        for member in members:
            HeritageAssertion.objects.create(
                content_type=ContentType.objects.get_for_model(member),
                object_id=member.pk,
                asserted_property=IDENTITY_SAME_REFERENT_PROPERTY,
                entity_cluster=cluster,
                confidence="certain",
                reconciliation_status="accepted",
            )
        return cluster

    def hints(self, user):
        self.client.force_authenticate(user)
        response = self.client.get(URL, {"q": "Testdeity"})
        self.assertEqual(response.status_code, 200, response.content)
        return response

    def ids(self, user):
        return {row["id"] for row in self.hints(user).json()["results"]}

    def test_another_user_is_not_told_about_the_hidden_record(self):
        response = self.hints(self.other)
        self.assertNotIn(HIDDEN, response.content.decode())
        self.assertEqual(self.ids(self.other), {str(self.shown.pk)})

    def test_the_owner_sees_their_own(self):
        self.assertEqual(
            self.ids(self.owner), {str(self.shown.pk), str(self.withheld.pk)}
        )

    def test_a_reviewer_sees_what_the_cluster_list_shows_them(self):
        hints = self.ids(self.reviewer)
        listed = self.client.get("/api/v1/cidoc/entity-clusters/").json()
        rows = listed.get("results", listed) if isinstance(listed, dict) else listed
        self.assertEqual(hints, {row["id"] for row in rows})
        self.assertEqual(
            self.ids(self.staff), {str(self.shown.pk), str(self.withheld.pk)}
        )

    def test_the_public_graph_view_takes_no_label_from_a_withheld_cluster(self):
        iri = resource_uri_for_instance(self.published)
        nodes = {iri: {"id": iri}}
        enrich_museum_cluster_identity(nodes)
        self.assertNotEqual(nodes[iri].get("clusterLabel"), HIDDEN)
        self.assertNotIn(
            resource_uri_for_instance(self.draft), str(nodes[iri].values())
        )
