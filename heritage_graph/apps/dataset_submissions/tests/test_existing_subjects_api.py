"""Existing records: warning and acknowledgement (ticket #162).

Driven through the HTTP API with an embedded pyoxigraph store.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions.tests.test_existing_subjects_api
"""

import shutil
import tempfile
from unittest import mock

from apps.cidoc_data.models import Deity
from apps.graph.kg_engine.store import KnowledgeGraphStore
from apps.heritage_data import contributor_terms
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from .test_upload_api import CC_BY, URL

User = get_user_model()
R = "https://cair-nepal.org/heritagegraph/resource"
_TMP_STORE = tempfile.mkdtemp(prefix="hg_ds_existing_oxigraph_")

HEAD = (
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n"
    "@prefix hg: <https://cair-nepal.org/heritagegraph/> .\n"
)


def deity(token, label):
    return (HEAD + f'<{R}/deity/{token}> a hg:Deity ; rdfs:label "{label}"@en .\n').encode()


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=True,
    OXIGRAPH_STORE_PATH=_TMP_STORE,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)
class ExistingSubjectsApiTests(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_exist_")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        o = override_settings(BUNDLE_STORAGE_ROOT=root)
        o.enable()
        self.addCleanup(o.disable)
        self.user = User.objects.create_user(username="up", email="up@example.com", password="pw")
        self.mod = User.objects.create_user(username="mo", email="mo@example.com", password="pw")
        self.mod.groups.add(Group.objects.get_or_create(name="Moderators")[0])
        for u in (self.user, self.mod):
            contributor_terms.accept(u)
        self.n = 0

    def upload(self, ttl: bytes, title=None):
        self.n += 1
        self.client.force_authenticate(self.user)
        r = self.client.post(
            URL,
            {
                "title": title or f"Dataset {self.n}",
                "institution": "Museum",
                "licence": CC_BY,
                "file": SimpleUploadedFile("d.ttl", ttl + f"\n# {self.n}\n".encode()),
            },
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def approve(self, sid, **body):
        self.client.force_authenticate(self.mod)
        return self.client.post(f"{URL}{sid}/approve/", body, format="json")

    def detail(self, sid):
        self.client.force_authenticate(self.mod)
        return self.client.get(f"{URL}{sid}/").data

    def test_no_existing_subjects_approves_without_acknowledgement(self):
        data = self.upload(deity("fresh", "Fresh"))
        self.assertEqual(data["status"], "PENDING_REVIEW")
        self.assertEqual(data["validation_report"]["existing_subjects"], [])
        self.assertEqual(data["validation_report"]["existing_check"], {"ok": True, "error": None})
        r = self.approve(data["id"])
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "IMPORTED")
        self.assertEqual(r.data["events"][-2]["note"], "Approved")

    def test_digit_token_of_existing_row_warns_and_needs_acknowledgement(self):
        existing = Deity.objects.create(name="Old name", status="accepted", contributor="x")
        iri = f"{R}/deity/{existing.pk}"
        data = self.upload(deity(existing.pk, "New name"))
        self.assertEqual(data["status"], "PENDING_REVIEW")  # a warning, not a failure
        self.assertTrue(data["validation_report"]["conforms"])
        found = data["validation_report"]["existing_subjects"]
        self.assertEqual([(e["subject"], e["source"]) for e in found], [(iri, "catalog")])
        self.assertIn(str(existing.pk), found[0]["detail"])

        r = self.approve(data["id"])
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["error"], "existing_subjects_unacknowledged")
        self.assertEqual(r.data["details"]["count"], 1)
        self.assertEqual(r.data["details"]["existing_subjects"], found)
        self.assertEqual(self.detail(data["id"])["status"], "PENDING_REVIEW")
        self.assertEqual(len(self.detail(data["id"])["events"]), 2)  # no state change

        r = self.approve(data["id"], acknowledged_existing=True)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "IMPORTED")
        self.assertIn("Acknowledged 1 existing subjects", r.data["events"][-2]["note"])
        # updated, not duplicated
        self.assertEqual(Deity.objects.count(), 1)
        existing.refresh_from_db()
        self.assertEqual(existing.name, "New name")

    def test_iri_in_another_submissions_graph_warns_then_updates_not_duplicates(self):
        a = self.upload(deity("shared", "Shared v1"), title="Shared list")
        self.assertEqual(self.approve(a["id"]).data["status"], "IMPORTED")
        row = Deity.objects.get()

        b = self.upload(deity("shared", "Shared v2"), title="Shared list")  # a newer version
        found = b["validation_report"]["existing_subjects"]
        sources = {(e["subject"], e["source"]) for e in found}
        # A's import also created the catalog row, so both sources report it.
        self.assertEqual(
            sources, {(f"{R}/deity/shared", "graph"), (f"{R}/deity/shared", "catalog")}
        )
        graph_hit = next(e for e in found if e["source"] == "graph")
        self.assertIn(f"/graph/submission/{a['id']}", graph_hit["detail"])
        self.assertNotIn(f"/graph/submission/{b['id']}", graph_hit["detail"])

        self.assertEqual(self.approve(b["id"]).status_code, 400)
        self.assertEqual(self.detail(b["id"])["status"], "PENDING_REVIEW")
        r = self.approve(b["id"], acknowledged_existing=True)
        self.assertEqual(r.data["status"], "IMPORTED", r.data["events"][-1])
        self.assertEqual(Deity.objects.count(), 1)
        row.refresh_from_db()
        self.assertEqual(row.name, "Shared v2")

    def test_own_graph_is_not_an_existing_hit_on_revalidation(self):
        from apps.dataset_submissions import importer
        from apps.dataset_submissions.models import DatasetSubmission
        from apps.dataset_submissions.validation import validate_turtle

        a = self.upload(deity("mine", "Mine"))
        self.approve(a["id"])
        sub = DatasetSubmission.objects.get(pk=a["id"])
        data = importer.storage.read_original(sub.storage_key)
        own = validate_turtle(data, own_graph=importer.graph_iri_for(sub))
        self.assertEqual([e for e in own["existing_subjects"] if e["source"] == "graph"], [])
        other = validate_turtle(data)
        self.assertEqual(
            [e["source"] for e in other["existing_subjects"] if e["source"] == "graph"], ["graph"]
        )

    def test_store_down_does_not_fail_validation_and_requires_acknowledgement(self):
        with mock.patch.object(KnowledgeGraphStore, "select", side_effect=RuntimeError("store down")):
            data = self.upload(deity("offline", "Offline"))
        report = data["validation_report"]
        self.assertEqual(data["status"], "PENDING_REVIEW")
        self.assertTrue(report["conforms"])
        self.assertFalse(report["existing_check"]["ok"])
        self.assertIn("store down", report["existing_check"]["error"])
        self.assertEqual(report["existing_subjects"], [])

        r = self.approve(data["id"])
        self.assertEqual(r.status_code, 400)
        self.assertFalse(r.data["details"]["existing_check_ok"])
        self.assertEqual(self.detail(data["id"])["status"], "PENDING_REVIEW")
        r = self.approve(data["id"], acknowledged_existing=True)
        self.assertEqual(r.data["status"], "IMPORTED")
        self.assertIn("could not run", r.data["events"][-2]["note"])

    def test_invalid_iris_are_never_sent_to_the_store(self):
        from apps.dataset_submissions.validation import validate_turtle

        bad = HEAD + f'<{R}/deity/a>  a hg:Deity ; rdfs:label "Ok"@en .\n<http://other.example/x> rdfs:label "Out" .\n'
        sent = []
        real = KnowledgeGraphStore.select

        def spy(store, sparql, **kw):
            sent.append(sparql)
            return real(store, sparql, **kw)

        with mock.patch.object(KnowledgeGraphStore, "select", spy):
            validate_turtle(bad.encode())
        self.assertTrue(sent)
        self.assertTrue(all("other.example" not in q for q in sent))
        self.assertTrue(any(f"<{R}/deity/a>" in q for q in sent))

    def test_chunks_of_fifty(self):
        from apps.dataset_submissions.validation import validate_turtle

        body = "".join(f'<{R}/thing/t{i}> rdfs:label "x" .\n' for i in range(120))
        sent = []
        real = KnowledgeGraphStore.select

        def spy(store, sparql, **kw):
            sent.append(sparql)
            return real(store, sparql, **kw)

        with mock.patch.object(KnowledgeGraphStore, "select", spy):
            validate_turtle((HEAD + body).encode())
        self.assertEqual(len(sent), 3)
