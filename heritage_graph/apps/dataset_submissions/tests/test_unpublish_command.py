"""The ``unpublish_dataset`` admin command (ticket #163).

Driven end to end: upload -> approve (import + catalog sync) through the HTTP
API, then ``call_command``; results are read back through the public records
endpoint and the store.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions.tests.test_unpublish_command
"""

import importlib
import shutil
import tempfile
from io import StringIO
from pathlib import Path

from apps.cidoc_data.models import Deity, HeritageAssertion
from apps.heritage_data import contributor_terms
from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.dataset_submissions.importer import graph_iri_for, provenance_graph_iri
from apps.dataset_submissions.models import (
    DatasetCreatedRow,
    DatasetRowState,
    DatasetRowSupport,
    DatasetSubmission,
    DatasetSubmissionEvent,
)
from .test_import_api import count_graph
from .test_upload_api import CC_BY, URL

User = get_user_model()
SAMPLE = (Path(__file__).parent / "fixtures" / "sample_bhaktapur.ttl").read_bytes()
PUBLIC = "/api/v1/cidoc/public/records/"
R = "https://cair-nepal.org/heritagegraph/resource"
HEAD = (
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n"
    "@prefix hg: <https://cair-nepal.org/heritagegraph/> .\n"
)
SAMPLE_NAMES = {"Nyatapola Temple", "Bhairavnath Temple", "Bisket Jatra", "Bhairava"}
_TMP_STORE = tempfile.mkdtemp(prefix="hg_ds_unpublish_oxigraph_")


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=True,
    OXIGRAPH_STORE_PATH=_TMP_STORE,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)
class UnpublishDatasetCommandTests(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_unpub_")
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
        self.anon = APIClient()

    def publish(self, ttl: bytes) -> str:
        self.n += 1
        self.client.force_authenticate(self.user)
        r = self.client.post(
            URL,
            {
                "title": f"Dataset {self.n}",
                "institution": "Bhaktapur Museum",
                "licence": CC_BY,
                "file": SimpleUploadedFile("d.ttl", ttl + f"\n# {self.n}\n".encode()),
            },
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)
        sid = r.data["id"]
        self.client.force_authenticate(self.mod)
        r = self.client.post(f"{URL}{sid}/approve/", {"acknowledged_existing": True}, format="json")
        self.assertEqual(r.data["status"], "IMPORTED", r.data)
        return sid

    def names(self) -> set[str]:
        r = self.anon.get(PUBLIC, {"page_size": 60})
        self.assertEqual(r.status_code, 200)
        return {i["name"] for i in r.json()["results"]}

    def accepted_edges(self) -> int:
        return HeritageAssertion.objects.filter(reconciliation_status="accepted").count()

    def run_cmd(self, sid, *args):
        out = StringIO()
        with self.captureOnCommitCallbacks(execute=True):  # the graphs go after commit
            call_command("unpublish_dataset", sid, *args, stdout=out, stderr=StringIO())
        return out.getvalue()

    def test_records_leave_the_public_catalog_and_the_graphs_are_dropped(self):
        sid = self.publish(SAMPLE)
        self.assertEqual(self.names(), SAMPLE_NAMES)
        sub = DatasetSubmission.objects.get(pk=sid)
        self.assertGreater(count_graph(graph_iri_for(sub)), 0)
        self.assertGreater(count_graph(provenance_graph_iri(sub)), 0)
        events = DatasetSubmissionEvent.objects.filter(submission=sub).count()
        self.run_cmd(sid, "--yes")
        self.assertEqual(self.names(), set())
        self.assertEqual(count_graph(graph_iri_for(sub)), 0)
        self.assertEqual(count_graph(provenance_graph_iri(sub)), 0)
        sub.refresh_from_db()
        self.assertEqual(sub.status, "IMPORTED")
        self.assertTrue(sub.storage_key)
        self.assertEqual(DatasetSubmissionEvent.objects.filter(submission=sub).count(), events)
        self.assertEqual(self.accepted_edges(), 0)
        self.assertEqual(HeritageAssertion.objects.count(), 2)  # withdrawn, not deleted

    def test_rows_that_existed_before_stay_published(self):
        existing = Deity.objects.create(name="Old name", status="accepted", contributor="x")
        ttl = HEAD + (
            f'<{R}/deity/{existing.pk}> a hg:Deity ; rdfs:label "New name"@en .\n'
            f'<{R}/deity/fresh> a hg:Deity ; rdfs:label "Fresh deity"@en .\n'
        )
        sid = self.publish(ttl.encode())
        self.assertEqual(self.names(), {"New name", "Fresh deity"})
        self.run_cmd(sid, "--yes")
        self.assertEqual(self.names(), {"Old name"})  # the dataset's text goes with it
        existing.refresh_from_db()
        self.assertEqual(existing.status, "accepted")

    def test_row_taken_over_by_a_later_dataset_stays_published(self):
        first = self.publish(SAMPLE)
        self.publish(SAMPLE.replace(b'"Bhairava"@en', b'"Bhairav"@en'))
        self.run_cmd(first, "--yes")
        self.assertEqual(self.names(), (SAMPLE_NAMES - {"Bhairava"}) | {"Bhairav"})
        self.assertEqual(self.accepted_edges(), 2)  # the later dataset owns them now

    def test_dry_run_changes_nothing(self):
        sid = self.publish(SAMPLE)
        sub = DatasetSubmission.objects.get(pk=sid)
        out = self.run_cmd(sid, "--dry-run", "--names")
        self.assertIn("Nyatapola Temple", out)
        self.assertEqual(self.names(), SAMPLE_NAMES)
        self.assertGreater(count_graph(graph_iri_for(sub)), 0)
        self.assertEqual(self.accepted_edges(), 2)

    def test_real_run_requires_yes(self):
        sid = self.publish(SAMPLE)
        with self.assertRaises(CommandError):
            self.run_cmd(sid)
        self.assertEqual(self.names(), SAMPLE_NAMES)

    def test_second_run_is_a_no_op(self):
        sid = self.publish(SAMPLE)
        self.run_cmd(sid, "--yes")
        out = self.run_cmd(sid, "--yes")
        self.assertIn("0 catalog rows", out)
        self.assertEqual(self.names(), set())

    def test_unknown_submission_is_an_error(self):
        with self.assertRaises(CommandError):
            self.run_cmd("00000000-0000-0000-0000-000000000000", "--yes")
        with self.assertRaises(CommandError):
            self.run_cmd("not-a-uuid", "--yes")

    def test_submission_imported_before_tracking_leaves_rows_alone(self):
        sid = self.publish(SAMPLE)
        DatasetCreatedRow.objects.all().delete()  # as if imported before #163
        DatasetRowSupport.objects.all().delete()
        DatasetRowState.objects.all().delete()
        backfill = importlib.import_module(
            "apps.dataset_submissions.migrations.0009_backfill_row_support"
        )
        backfill.backfill(django_apps, None)
        self.run_cmd(sid, "--yes")
        self.assertEqual(self.names(), SAMPLE_NAMES)
        sub = DatasetSubmission.objects.get(pk=sid)
        self.assertEqual(count_graph(graph_iri_for(sub)), 0)
