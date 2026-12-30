"""Approve -> import into the submission's own named graph (ticket #159).

Driven through the HTTP API with an embedded pyoxigraph store.

Concurrency note: the test database is SQLite, where ``select_for_update`` is a
no-op and threads cannot share the in-memory test DB transactionally, so a real
threaded race cannot be exercised here. The row lock lives in
``transitions.transition``; the "second approval" test below proves the
outcome (409, one import) by calling approve again after the first committed.

Run:
    cd heritage_graph
    PYTHONUTF8=1 python manage.py test apps.dataset_submissions
"""

import shutil
import tempfile
from unittest import mock

from apps.cidoc_data.models import KumariTenure
from apps.cidoc_data.rdf_publish import resource_uri_for_instance
from apps.dataset_submissions import storage
from apps.dataset_submissions.models import DatasetSubmission
from apps.graph.kg_engine.partitions import GraphPartition
from apps.graph.kg_engine.store import KnowledgeGraphStore
from apps.heritage_data import contributor_terms
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from .test_upload_api import CC_BY, URL, VALID_TTL

User = get_user_model()

# One embedded store for the module (RocksDB handles stay open per path).
_TMP_STORE = tempfile.mkdtemp(prefix="hg_ds_import_oxigraph_")
GRAPH_NS = "https://cair-nepal.org/heritagegraph/graph/submission/"
PUBLIC_GRAPH = "https://cair-nepal.org/heritagegraph/graph/public"


def count_graph(graph_iri: str) -> int:
    rows = KnowledgeGraphStore().select(
        f"SELECT (COUNT(*) AS ?c) WHERE {{ GRAPH <{graph_iri}> {{ ?s ?p ?o }} }}"
    )
    return int(rows[0]["c"])


def graph_rows(graph_iri: str) -> set:
    rows = KnowledgeGraphStore().select(
        f"SELECT ?s ?p ?o WHERE {{ GRAPH <{graph_iri}> {{ ?s ?p ?o }} }}"
    )
    return {(r["s"], r["p"], r["o"]) for r in rows}


@override_settings(
    CONTRIBUTOR_TERMS_REQUIRED=True,
    OXIGRAPH_STORE_PATH=_TMP_STORE,
    RDF_ENDPOINT_URL="",
    RDF_QUERY_URL="",
)
class ImportApiTests(APITestCase):
    def setUp(self):
        cache.clear()
        root = tempfile.mkdtemp(prefix="hg_ds_imp_")
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        o = override_settings(BUNDLE_STORAGE_ROOT=root)
        o.enable()
        self.addCleanup(o.disable)
        self.user = User.objects.create_user(username="up", email="up@example.com", password="pw")
        self.mod = User.objects.create_user(username="mo", email="mo@example.com", password="pw")
        self.mod2 = User.objects.create_user(username="m2", email="m2@example.com", password="pw")
        group = Group.objects.get_or_create(name="Moderators")[0]
        self.mod.groups.add(group)
        self.mod2.groups.add(group)
        for u in (self.user, self.mod, self.mod2):
            contributor_terms.accept(u)
        self.n = 0

    def upload(self, by=None, sensitive=False):
        self.n += 1
        self.client.force_authenticate(by or self.user)
        r = self.client.post(
            URL,
            {
                "title": f"Dataset {self.n}",
                "institution": "CAIR-Nepal",
                "licence": CC_BY,
                "contains_sensitive": "true" if sensitive else "false",
                "file": SimpleUploadedFile("d.ttl", VALID_TTL + f"# {self.n}\n".encode()),
            },
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)
        return r.data["id"]

    def approve(self, sid, by=None, **body):
        self.client.force_authenticate(by or self.mod)
        # The module shares one store across tests, so subjects overlap: acknowledge (#162).
        body.setdefault("acknowledged_existing", True)
        return self.client.post(f"{URL}{sid}/approve/", body, format="json")

    def retry(self, sid, by=None):
        self.client.force_authenticate(by or self.mod)
        return self.client.post(f"{URL}{sid}/retry-import/", {}, format="json")

    def detail(self, sid):
        self.client.force_authenticate(self.mod)
        return self.client.get(f"{URL}{sid}/").data

    # --- happy path --------------------------------------------------------

    def test_approve_imports_original_into_own_named_graph(self):
        sid = self.upload()
        r = self.approve(sid)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "IMPORTED")
        graph = f"{GRAPH_NS}{sid}"
        self.assertEqual(r.data["graph_iri"], graph)
        self.assertEqual(count_graph(graph), r.data["triple_count"])
        steps = [(e["from_status"], e["to_status"]) for e in r.data["events"]]
        self.assertEqual(steps[-2:], [("PENDING_REVIEW", "APPROVED"), ("APPROVED", "IMPORTED")])

    def test_provenance_written_to_provenance_partition(self):
        sid = self.upload()
        self.approve(sid)
        sub = DatasetSubmission.objects.get(pk=sid)
        prov = GraphPartition.PROVENANCE.uri(suffix=f"submission-{sid}")
        objects = {o for _, _, o in graph_rows(prov)}
        for expected in ("CAIR-Nepal", CC_BY, str(sid), sub.sha256):
            self.assertIn(expected, objects)
        self.assertIn(f"https://cair-nepal.org/heritagegraph/resource/agent/user-{self.user.id}", objects)
        self.assertTrue(any(o.startswith("20") for o in objects))  # approval time

    def test_nothing_written_to_public_graph(self):
        sid = self.upload()
        before = count_graph(PUBLIC_GRAPH)
        self.approve(sid)
        self.assertEqual(count_graph(PUBLIC_GRAPH), before)

    # --- never published ---------------------------------------------------

    def test_withheld_claims_and_private_records_are_not_loaded(self):
        tenure = KumariTenure.objects.create(name="Test Private Tenure", status="accepted")
        private = resource_uri_for_instance(tenure)
        r = "https://cair-nepal.org/heritagegraph/resource"
        hg = "https://cair-nepal.org/heritagegraph/"
        # No blank nodes or untyped subjects: the validator refuses them.
        data = f"""@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix hg: <{hg}> .
<{r}/monument/1> a hg:ArchitecturalStructure ;
    rdfs:label "Test Temple" ;
    hg:residence_structure <{r}/monument/2> ;
    hg:embodiedDeity <{r}/deity/1> ;
    rdfs:seeAlso <{private}> .
<{r}/person/1> a <http://www.cidoc-crm.org/cidoc-crm/E21_Person>, hg:KumariTenure ;
    rdfs:label "Test Tenure In File" .
<{r}/monument/2> a hg:ArchitecturalStructure ;
    rdfs:label "Test House" ;
    rdfs:seeAlso <{r}/person/1> .
""".encode()
        self.client.force_authenticate(self.user)
        response = self.client.post(
            URL,
            {
                "title": "Withheld dataset",
                "institution": "CAIR-Nepal",
                "licence": CC_BY,
                "contains_sensitive": "false",
                "file": SimpleUploadedFile("w.ttl", data),
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["status"], "PENDING_REVIEW", response.data)
        sid = response.data["id"]
        report = DatasetSubmission.objects.get(pk=sid).validation_report
        # The reviewer is told before approving; four triples will load.
        self.assertEqual(report["left_out_triples"], report["counts"]["triples"] - 4)
        approved = self.approve(sid)
        self.assertEqual(approved.status_code, 200, approved.data)
        self.assertEqual(approved.data["status"], "IMPORTED")

        rows = graph_rows(f"{GRAPH_NS}{sid}")
        self.assertEqual(
            {(s.removeprefix(r), p.rsplit("/", 1)[-1].rsplit("#", 1)[-1]) for s, p, _ in rows},
            {
                ("/monument/1", "type"),
                ("/monument/1", "label"),
                ("/monument/2", "type"),
                ("/monument/2", "label"),
            },
            rows,
        )
        submission = DatasetSubmission.objects.get(pk=sid)
        self.assertEqual(storage.read_original(submission.storage_key), data)

    # --- guards ------------------------------------------------------------

    def test_contributor_cannot_approve(self):
        sid = self.upload()
        r = self.approve(sid, by=self.user)
        self.assertEqual(r.status_code, 403)
        self.assertEqual(DatasetSubmission.objects.get(pk=sid).status, "PENDING_REVIEW")

    def test_moderator_cannot_approve_own_submission(self):
        sid = self.upload(by=self.mod)
        r = self.approve(sid, by=self.mod)
        self.assertEqual(r.status_code, 403)
        self.assertIn("own", str(r.data["details"]).lower())
        self.assertEqual(DatasetSubmission.objects.get(pk=sid).status, "PENDING_REVIEW")

    def test_sensitive_flagged_cannot_be_approved(self):
        sid = self.upload(sensitive=True)
        r = self.approve(sid)
        self.assertEqual(r.status_code, 409)
        self.assertIn("sensitive", str(r.data["details"]).lower())
        self.assertEqual(DatasetSubmission.objects.get(pk=sid).status, "PENDING_REVIEW")

    def test_second_approval_gets_409_and_imports_once(self):
        sid = self.upload()
        self.assertEqual(self.approve(sid).status_code, 200)
        with mock.patch.object(
            KnowledgeGraphStore, "insert_ntriples", side_effect=AssertionError("re-import")
        ):
            r = self.approve(sid, by=self.mod2)
        self.assertEqual(r.status_code, 409)
        events = DatasetSubmission.objects.get(pk=sid).events.filter(to_status="APPROVED")
        self.assertEqual(events.count(), 1)

    def test_existing_subjects_acknowledgement_is_accepted_but_not_enforced(self):
        sid = self.upload()
        r = self.approve(sid, acknowledged_existing=True)
        self.assertEqual(r.status_code, 200, r.data)

    # --- failure and retry -------------------------------------------------

    def test_store_failure_gives_import_failed_with_note_then_retry_succeeds(self):
        sid = self.upload()
        with mock.patch.object(KnowledgeGraphStore, "insert_ntriples", return_value=False):
            r = self.approve(sid)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "IMPORT_FAILED")
        last = r.data["events"][-1]
        self.assertEqual(last["to_status"], "IMPORT_FAILED")
        self.assertTrue(last["note"])
        self.assertEqual(self.detail(sid)["graph_iri"], "")

        r = self.retry(sid)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "IMPORTED")
        self.assertEqual(count_graph(f"{GRAPH_NS}{sid}"), r.data["triple_count"])

    def test_store_exception_gives_import_failed_not_500(self):
        sid = self.upload()
        with mock.patch.object(
            KnowledgeGraphStore, "insert_ntriples", side_effect=RuntimeError("store down")
        ):
            r = self.approve(sid)
        self.assertEqual(r.data["status"], "IMPORT_FAILED")
        self.assertIn("store down", r.data["events"][-1]["note"])

    def test_retry_after_partial_load_leaves_no_duplicates(self):
        sid = self.upload()
        graph = f"{GRAPH_NS}{sid}"
        real = KnowledgeGraphStore.insert_ntriples

        def partial_then_fail(store, nt, *, graph_uri):
            real(store, "\n".join(nt.strip().splitlines()[:2]), graph_uri=graph_uri)
            return False

        with mock.patch.object(KnowledgeGraphStore, "insert_ntriples", partial_then_fail):
            self.approve(sid)
        self.assertEqual(count_graph(graph), 2)
        r = self.retry(sid)
        self.assertEqual(r.data["status"], "IMPORTED")
        self.assertEqual(count_graph(graph), r.data["triple_count"])

    def test_count_mismatch_is_a_failure(self):
        sid = self.upload()
        DatasetSubmission.objects.filter(pk=sid).update(triple_count=99)
        r = self.approve(sid)
        self.assertEqual(r.data["status"], "IMPORT_FAILED")
        self.assertIn("99", r.data["events"][-1]["note"])

    def test_retry_only_from_import_failed(self):
        sid = self.upload()
        self.assertEqual(self.retry(sid).status_code, 409)  # pending
        self.approve(sid)
        self.assertEqual(self.retry(sid).status_code, 409)  # imported

    def test_stranded_approved_is_queued_and_retry_import_completes_it(self):
        from apps.dataset_submissions.transitions import transition

        sid = self.upload()
        # Simulates a crash after the APPROVED commit and before the import ran.
        transition(DatasetSubmission.objects.get(pk=sid), "APPROVED", actor=self.mod, note="Approved")
        self.client.force_authenticate(self.mod)
        queue = self.client.get(f"{URL}queue/").data["results"]
        self.assertIn(sid, [x["id"] for x in queue])

        self.assertEqual(self.retry(sid, by=self.user).status_code, 403)
        r = self.retry(sid, by=self.mod2)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "IMPORTED")
        self.assertEqual(count_graph(f"{GRAPH_NS}{sid}"), r.data["triple_count"])
        # No second APPROVED transition was recorded.
        approved = DatasetSubmission.objects.get(pk=sid).events.filter(to_status="APPROVED")
        self.assertEqual(approved.count(), 1)

    def test_stranded_approved_retry_import_keeps_guards(self):
        from apps.dataset_submissions.transitions import transition

        sid = self.upload()
        transition(DatasetSubmission.objects.get(pk=sid), "APPROVED", actor=self.mod, note="Approved")
        self.assertEqual(self.retry(sid, by=self.mod).status_code, 200)  # not the contributor
        own = self.upload(by=self.mod)
        transition(DatasetSubmission.objects.get(pk=own), "APPROVED", actor=self.mod2, note="Approved")
        self.assertEqual(self.retry(own, by=self.mod).status_code, 403)  # own submission
        flagged = self.upload(sensitive=True)
        transition(DatasetSubmission.objects.get(pk=flagged), "APPROVED", actor=self.mod, note="x")
        self.assertEqual(self.retry(flagged, by=self.mod2).status_code, 409)

    def test_retry_requires_moderator(self):
        sid = self.upload()
        self.assertEqual(self.retry(sid, by=self.user).status_code, 403)

    def test_importing_twice_leaves_graph_identical(self):
        from apps.dataset_submissions import importer

        sid = self.upload()
        self.approve(sid)
        graph = f"{GRAPH_NS}{sid}"
        before = graph_rows(graph)
        importer.load_original(DatasetSubmission.objects.get(pk=sid))
        self.assertEqual(graph_rows(graph), before)

    def test_importer_hook_for_catalog_sync_is_called(self):
        sid = self.upload()
        with mock.patch("apps.dataset_submissions.importer.sync_catalog") as hook:
            self.approve(sid)
        hook.assert_called_once()
