"""The shipped sample runs the whole dataset-submission flow (ticket #168).

Upload (contributor) -> approve (second user) -> public catalog, then a second
class with RDF sync on checks the projection into ``graph/public`` and that
``unpublish_dataset`` removes the records again.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions.tests.test_sample_flow
"""

import shutil
import tempfile
from io import StringIO
from pathlib import Path

from apps.heritage_data import contributor_terms
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient, APITestCase

from apps.dataset_submissions.importer import graph_iri_for
from apps.dataset_submissions.models import DatasetSubmission
from .test_import_api import count_graph
from .test_upload_api import CC_BY, URL

User = get_user_model()
SAMPLE_PATH = Path(__file__).parent / "fixtures" / "sample_bhaktapur.ttl"
SAMPLE = SAMPLE_PATH.read_bytes()
REPO_ROOT = Path(__file__).resolve().parents[4]
UI_COPY = REPO_ROOT / "heritage_graph_ui" / "public" / "samples" / "sample_bhaktapur.ttl"
PUBLIC = "/api/v1/cidoc/public/records/"
SAMPLE_NAMES = {"Nyatapola Temple", "Bhairavnath Temple", "Bisket Jatra", "Bhairava"}
_TMP_STORE = tempfile.mkdtemp(prefix="hg_ds_sample_oxigraph_")


class SampleCopyTests(SimpleTestCase):
    def test_ui_download_copy_is_byte_identical_to_backend_fixture(self):
        self.assertTrue(UI_COPY.is_file(), f"missing {UI_COPY}")
        self.assertEqual(UI_COPY.read_bytes(), SAMPLE)


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=True,
    OXIGRAPH_STORE_PATH=_TMP_STORE,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)
class SampleFlowBase(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_sample_")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        o = override_settings(BUNDLE_STORAGE_ROOT=root)
        o.enable()
        self.addCleanup(o.disable)
        self.user = User.objects.create_user(username="up", email="up@example.com", password="pw")
        self.mod = User.objects.create_user(username="mo", email="mo@example.com", password="pw")
        self.mod.groups.add(Group.objects.get_or_create(name="Moderators")[0])
        for u in (self.user, self.mod):
            contributor_terms.accept(u)
        self.anon = APIClient()

    def upload_sample(self):
        self.client.force_authenticate(self.user)
        r = self.client.post(
            URL,
            {
                "title": "Bhaktapur sample",
                "institution": "Bhaktapur Museum",
                "licence": CC_BY,
                "file": SimpleUploadedFile("sample_bhaktapur.ttl", SAMPLE),
            },
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "PENDING_REVIEW", r.data["validation_report"])
        return r.data["id"]

    def approve(self, sid):
        self.client.force_authenticate(self.mod)
        r = self.client.post(f"{URL}{sid}/approve/", {"acknowledged_existing": True}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "IMPORTED", r.data["events"][-1])
        return r.data

    def public_names(self):
        r = self.anon.get(PUBLIC, {"page_size": 60})
        self.assertEqual(r.status_code, 200)
        return r.json()["results"]


class SampleFullFlowTests(SampleFlowBase):
    def test_sample_uploads_approves_and_is_public(self):
        sid = self.upload_sample()
        data = self.approve(sid)

        self.assertEqual(data["status"], "IMPORTED")
        sub = DatasetSubmission.objects.get(pk=sid)
        self.assertGreater(sub.triple_count, 0)
        self.assertEqual(count_graph(graph_iri_for(sub)), sub.triple_count)

        items = self.public_names()
        self.assertEqual({i["name"] for i in items}, SAMPLE_NAMES)
        self.assertGreaterEqual({i["class_label"] for i in items}.__len__(), 2)

        temple = next(i for i in items if i["name"] == "Bhairavnath Temple")
        rec = self.anon.get(f"{PUBLIC}{temple['id']}/").json()
        self.assertIn("CC BY 4.0", rec["license"])
        self.assertEqual(rec["sources"][0]["name"], "Bhaktapur sample")
        self.assertIn("Bhaktapur Museum", rec["sources"][0]["citation"])
        rel = [r for r in rec["relations"] if r["predicate"] == "participates_in_ritual"]
        self.assertEqual(len(rel), 1, rec["relations"])
        self.assertEqual(rel[0]["target"]["name"], "Bisket Jatra")

        self.client.force_authenticate(self.user)
        mine = self.client.get(f"{URL}{sid}/")
        self.assertEqual(mine.status_code, 200)
        self.assertEqual(mine.data["status"], "IMPORTED")


@override_settings(RDF_SYNC_ENABLED=True)
class SamplePublicProjectionTests(SampleFlowBase):
    """RDF sync on: the post_save projection reaches graph/public, unpublish undoes it."""

    def _public_subjects(self):
        from apps.graph.kg_engine import store as store_mod
        from apps.graph.kg_engine.store import KnowledgeGraphStore
        from apps.graph.rdf_publish import public_graph_uri

        store_mod._LOCAL_READONLY_CACHE.clear()  # embedded store: RW handle vs RO snapshot
        g = public_graph_uri()
        rows = KnowledgeGraphStore().select(
            f"SELECT DISTINCT ?s WHERE {{ GRAPH <{g}> {{ ?s ?p ?o }} }}"
        )
        return {r["s"] for r in rows}

    def test_import_projects_records_into_public_graph_and_unpublish_removes_them(self):
        sid = self.upload_sample()
        self.client.force_authenticate(self.mod)
        with self.captureOnCommitCallbacks(execute=True):
            r = self.client.post(
                f"{URL}{sid}/approve/", {"acknowledged_existing": True}, format="json"
            )
        self.assertEqual(r.data["status"], "IMPORTED", r.data)
        subjects = self._public_subjects()
        self.assertGreaterEqual(len(subjects), 4, subjects)
        hg = {s for s in subjects if "/resource/" in s}
        self.assertGreaterEqual(len(hg), 4, subjects)

        with self.captureOnCommitCallbacks(execute=True):
            call_command("unpublish_dataset", sid, "--yes", stdout=StringIO(), stderr=StringIO())
        self.assertEqual(self._public_subjects() & hg, set())
        self.assertEqual(self.public_names(), [])
