"""DBpedia reconciliation: exact links, filled fields, curator confirmation.

No network: the client is a fake that answers from canned data, and the HTTP
transport is exercised with a fake session.

Run:
    cd heritage_graph
    DJANGO_ENV=development python manage.py test apps.cidoc_data.test_dbpedia -v2
"""

from unittest import mock

from apps.cidoc_data.dbpedia_enrichment import reconcile_published
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    EntityCluster,
    LodExternalIdentity,
)
from apps.graph.reconciliation import dbpedia as dbp
from apps.graph.reconciliation.dbpedia import (
    DbpediaClient,
    DbpediaMatch,
    DbpediaUnavailable,
)
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient, APITestCase

R = dbp.RESOURCE_PREFIX
WD = "http://www.wikidata.org/entity/"
MEDIA = {
    "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Temple.jpg/1600px-Temple.jpg",
    "file": "Temple.jpg",
    "descriptionUrl": "https://commons.wikimedia.org/wiki/File:Temple.jpg",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0",
    "artist": "A. Photographer",
    "source": "Wikimedia Commons",
    "retrieved": "2026-12-10",
}


class FakeClient:
    """Answers from canned data; records what was asked."""

    def __init__(
        self, matches=None, ambiguous=(), media=None, candidates=(), down=False
    ):
        self.matches = matches or {}
        self.ambiguous = set(ambiguous)
        self.media = media or {}
        self.candidates = list(candidates)
        self.down = down
        self.asked: list = []

    def _check(self):
        if self.down:
            raise DbpediaUnavailable("down")

    def lookup_wikidata(self, qids):
        self._check()
        qids = list(qids)
        self.asked.append(("wikidata", qids))
        return {
            q: m for q, m in self.matches.items() if q in qids
        }, self.ambiguous & set(qids)

    def by_resource(self, resource):
        self._check()
        return next((m for m in self.matches.values() if m.resource == resource), None)

    def commons_media(self, files):
        self._check()
        return {f: self.media[f] for f in files if f in self.media}

    def search(self, label, *, limit=6):
        self._check()
        return self.candidates


def temple(name="Test Temple", qid=None, **extra):
    obj = ArchitecturalStructure.objects.create(
        name=name, structure_type="temple", status="accepted", **extra
    )
    if qid:
        LodExternalIdentity.objects.create(
            external_iri=WD + qid,
            content_type=ContentType.objects.get_for_model(
                obj, for_concrete_model=True
            ),
            object_id=str(obj.pk),
        )
    return obj


def match(qid="Q1", resource=R + "Test_Temple", **kw):
    return DbpediaMatch(
        resource=resource,
        wikidata=qid,
        label="Test Temple",
        labels=kw.pop("labels", {"ne": "परीक्षण मन्दिर"}),
        image_file=kw.pop("image_file", "Temple.jpg"),
    )


# -- transport and parsing ---------------------------------------------------


class _Resp:
    def __init__(self, status=200, body=None, headers=None):
        self.status_code = status
        self._body = body if body is not None else {}
        self.headers = headers or {}

    def raise_for_status(self):
        if self.status_code >= 400:
            import requests

            raise requests.HTTPError(f"{self.status_code}")

    def json(self):
        return self._body


class ParsingTest(SimpleTestCase):
    def test_commons_file_from_thumbnail_url(self):
        url = "http://commons.wikimedia.org/wiki/Special:FilePath/Pashupatinath_Temple-2020.jpg?width=300"
        self.assertEqual(
            dbp.commons_file_from_url(url), "Pashupatinath Temple-2020.jpg"
        )
        self.assertEqual(
            dbp.commons_file_from_url(
                "https://en.wikipedia.org/wiki/Special:FilePath/X.jpg"
            ),
            "",
        )
        self.assertEqual(dbp.commons_file_from_url(""), "")

    def test_wikipedia_url_only_for_english_resources(self):
        self.assertEqual(
            dbp.wikipedia_url(R + "Boudhanath"),
            "https://en.wikipedia.org/wiki/Boudhanath",
        )
        self.assertEqual(dbp.wikipedia_url("http://example.org/x"), "")

    def test_normalise_ignores_case_and_diacritics(self):
        self.assertEqual(
            dbp.normalise("Gaṇeśa  Temple"), dbp.normalise("ganesa temple")
        )

    def test_resource_iri_is_validated(self):
        self.assertTrue(dbp.RESOURCE_RE.match(R + "Boudhanath"))
        for bad in (
            "http://dbpedia.org/resource/a b",
            R + "x>y",
            "http://evil.example/resource/x",
            R + "",
        ):
            self.assertFalse(dbp.RESOURCE_RE.match(bad), bad)


class TransportTest(SimpleTestCase):
    def make(self, *responses):
        session = mock.Mock()
        session.get.side_effect = list(responses)
        return DbpediaClient(session, pause=0)

    @mock.patch.object(dbp.time, "sleep")
    def test_a_down_endpoint_is_reported_not_swallowed(self, _sleep):
        c = self.make(*[_Resp(502, headers={"Retry-After": "900"})] * 3)
        with self.assertRaises(DbpediaUnavailable):
            c.sparql("SELECT * WHERE {}")
        # The wait is capped, never the 900 seconds the server asked for.
        self.assertTrue(all(call.args[0] <= 6 for call in _sleep.call_args_list))

    @mock.patch.object(dbp.time, "sleep")
    def test_a_transient_error_is_retried(self, _sleep):
        ok = _Resp(200, {"results": {"bindings": [{"s": {"value": "x"}}]}})
        c = self.make(_Resp(503), ok)
        self.assertEqual(c.sparql("q"), [{"s": {"value": "x"}}])


class QueryTest(SimpleTestCase):
    def rows_client(self, rows):
        c = DbpediaClient(mock.Mock(), pause=0)
        c.sparql = mock.Mock(return_value=rows)
        return c

    def test_exact_match_reads_labels_and_image(self):
        rows = [
            {
                "wd": {"value": WD + "Q1"},
                "s": {"value": R + "Pashupatinath_Temple"},
                "label": {"value": "Pashupatinath Temple", "xml:lang": "en"},
                "thumb": {
                    "value": "http://commons.wikimedia.org/wiki/Special:FilePath/Pashupati.jpg?width=300"
                },
            },
            {
                "wd": {"value": WD + "Q1"},
                "s": {"value": R + "Pashupatinath_Temple"},
                "label": {"value": "पशुपतिनाथ मन्दिर", "xml:lang": "ne"},
            },
            {
                "wd": {"value": WD + "Q1"},
                "s": {"value": R + "Pashupatinath_Temple"},
                "label": {"value": "Latin text under ne", "xml:lang": "ne"},
            },
        ]
        found, ambiguous = self.rows_client(rows).lookup_wikidata(["Q1"])
        self.assertEqual(ambiguous, set())
        m = found["Q1"]
        self.assertEqual(m.resource, R + "Pashupatinath_Temple")
        self.assertEqual(m.image_file, "Pashupati.jpg")
        # Only a Devanagari label counts under ne.
        self.assertEqual(m.labels, {"ne": "पशुपतिनाथ मन्दिर"})

    def test_two_resources_for_one_item_is_ambiguous_and_unmatched(self):
        rows = [
            {"wd": {"value": WD + "Q2"}, "s": {"value": R + "A"}},
            {"wd": {"value": WD + "Q2"}, "s": {"value": R + "B"}},
        ]
        found, ambiguous = self.rows_client(rows).lookup_wikidata(["Q2"])
        self.assertEqual(found, {})
        self.assertEqual(ambiguous, {"Q2"})

    def test_a_malformed_qid_is_never_sent(self):
        c = self.rows_client([])
        c.lookup_wikidata(["Q1> } DROP", "not-a-qid"])
        c.sparql.assert_not_called()

    def test_by_resource_rejects_a_non_resource_iri(self):
        with self.assertRaises(ValueError):
            self.rows_client([]).by_resource("http://evil.example/x")

    def test_by_resource_is_none_when_it_is_not_an_article(self):
        self.assertIsNone(self.rows_client([]).by_resource(R + "Nope"))

    def test_search_scores_label_and_nepal_and_never_reaches_certainty(self):
        rows = [
            {
                "s": {"value": R + "Boudhanath"},
                "label": {"value": "Boudhanath"},
                "country": {"value": R + "Nepal"},
            },
            {"s": {"value": R + "Boudha"}, "label": {"value": "Boudha, Texas"}},
            {
                "s": {"value": R + "Boudhanath_Stupa"},
                "label": {"value": "Boudhanath"},
                "lat": {"value": "27.72"},
                "lon": {"value": "85.36"},
            },
            {"s": {"value": "http://evil.example/x"}, "label": {"value": "Boudhanath"}},
        ]
        got = self.rows_client(rows).search("Boudhanath")
        self.assertEqual(
            [c["iri"] for c in got][:2], [R + "Boudhanath", R + "Boudhanath_Stupa"]
        )
        self.assertTrue(all(c["score"] <= 0.9 for c in got))
        self.assertGreater(got[0]["score"], got[-1]["score"])
        self.assertNotIn("http://evil.example/x", [c["iri"] for c in got])

    def test_search_keeps_a_description_that_only_one_row_carries(self):
        rows = [
            {"s": {"value": R + "Boudhanath"}, "label": {"value": "Boudhanath"}},
            {
                "s": {"value": R + "Boudhanath"},
                "label": {"value": "Boudhanath"},
                "comment": {"value": "A stupa in Kathmandu."},
                "thumb": {
                    "value": "http://commons.wikimedia.org/wiki/Special:FilePath/B.jpg"
                },
            },
        ]
        (got,) = self.rows_client(rows).search("Boudhanath")
        self.assertEqual(got["description"], "A stupa in Kathmandu.")
        self.assertTrue(got["thumbnail"].endswith("B.jpg"))

    def test_search_uses_the_virtuoso_text_index_and_skips_categories(self):
        c = self.rows_client([])
        c.search("Pashupatinath Temple")
        query = c.sparql.call_args.args[0]
        # An angle-bracket <bif:contains> silently matches nothing on DBpedia.
        self.assertIn("?label bif:contains '\"Pashupatinath Temple\"'", query)
        self.assertNotIn("<bif:contains>", query)
        self.assertIn("resource/Category:", query)

    def test_search_text_cannot_break_out_of_the_query(self):
        c = self.rows_client([])
        c.search('x"} UNION { ?s ?p ?o')
        query = c.sparql.call_args.args[0]
        self.assertNotIn('"}', query.split("bif:contains")[1].split("\n")[0])

    def test_commons_media_needs_a_free_stated_licence(self):
        def page(title, licence, nonfree=""):
            meta = {"LicenseShortName": {"value": licence}}
            if nonfree:
                meta["NonFree"] = {"value": nonfree}
            return {
                "title": f"File:{title}",
                "imageinfo": [
                    {
                        "url": "https://u/x.jpg",
                        "descriptionurl": "https://d",
                        "extmetadata": meta,
                    }
                ],
            }

        c = DbpediaClient(mock.Mock(), pause=0)
        c._get = mock.Mock(
            return_value={
                "query": {
                    "pages": {
                        "1": page("ok.jpg", "CC BY-SA 4.0"),
                        "2": page("none.jpg", ""),
                        "3": page("fair.jpg", "Fair use", "true"),
                    }
                }
            }
        )
        got = c.commons_media(["ok.jpg", "none.jpg", "fair.jpg"])
        self.assertEqual(list(got), ["ok.jpg"])
        self.assertEqual(got["ok.jpg"]["license"], "CC BY-SA 4.0")


# -- writing ------------------------------------------------------------------


@override_settings(RDF_SYNC_ENABLED=False)
class ReconcileTest(TestCase):
    def run_it(self, client, **kw):
        kw.setdefault("dry_run", False)
        return reconcile_published(client, kinds=["structure"], **kw)

    def test_dry_run_reports_and_writes_nothing(self):
        t = temple(qid="Q1")
        report = self.run_it(
            FakeClient({"Q1": match()}, media={"Temple.jpg": MEDIA}), dry_run=True
        )
        self.assertEqual(report.counts["linked"], 1)
        self.assertEqual(report.counts["filled:media"], 1)
        t.refresh_from_db()
        self.assertEqual(t.media, [])
        self.assertFalse(
            LodExternalIdentity.objects.filter(external_iri__startswith=R).exists()
        )

    def test_link_fills_empty_image_and_labels_with_provenance(self):
        t = temple(qid="Q1")
        self.run_it(FakeClient({"Q1": match()}, media={"Temple.jpg": MEDIA}))
        t.refresh_from_db()
        self.assertEqual(t.media, [MEDIA])
        self.assertEqual(t.labels["ne"], "परीक्षण मन्दिर")
        self.assertIn(R + "Test_Temple", t.field_sources["media"])
        self.assertIn("Q1", t.field_sources["media"])
        self.assertIn("Temple.jpg", t.field_sources["media"])
        self.assertIn(R + "Test_Temple", t.field_sources["labels"])
        # The record's own name and text are not touched.
        self.assertEqual(t.name, "Test Temple")

    def test_existing_image_and_labels_are_never_replaced(self):
        own = [{"url": "https://upload.wikimedia.org/own.jpg", "license": "CC0"}]
        t = temple(
            qid="Q1",
            media=own,
            labels={"ne": "आफ्नै नाम"},
            field_sources={"labels": "Curator."},
        )
        self.run_it(FakeClient({"Q1": match()}, media={"Temple.jpg": MEDIA}))
        t.refresh_from_db()
        self.assertEqual(t.media, own)
        self.assertEqual(t.labels["ne"], "आफ्नै नाम")
        self.assertEqual(t.field_sources["labels"], "Curator.")

    def test_identifier_joins_the_cluster_beside_wikidata(self):
        t = temple(qid="Q1")
        self.run_it(FakeClient({"Q1": match()}))
        cluster = EntityCluster.objects.get(
            external_identifiers__dbpedia=R + "Test_Temple"
        )
        self.assertEqual(cluster.external_identifiers["dbpedia"], R + "Test_Temple")
        # A wikidata IRI already on the cluster is kept, not overwritten.
        cluster.external_identifiers["wikidata"] = WD + "Q1"
        cluster.save()
        self.run_it(FakeClient({"Q1": match()}))
        cluster.refresh_from_db()
        self.assertEqual(cluster.external_identifiers["wikidata"], WD + "Q1")
        self.assertEqual(
            LodExternalIdentity.objects.filter(external_iri=R + "Test_Temple").count(),
            1,
        )
        self.assertTrue(t.pk)

    def test_rerun_is_idempotent(self):
        temple(qid="Q1")
        client = FakeClient({"Q1": match()}, media={"Temple.jpg": MEDIA})
        self.run_it(client)
        again = self.run_it(client)
        self.assertEqual(again.counts.get("filled:media", 0), 0)
        self.assertEqual(again.counts["linked"], 1)
        self.assertEqual(
            EntityCluster.objects.filter(
                external_identifiers__dbpedia=R + "Test_Temple"
            ).count(),
            1,
        )

    def test_one_resource_is_never_linked_to_two_records(self):
        a = temple("A", qid="Q1")
        b = temple("B", qid="Q2")
        client = FakeClient({"Q1": match("Q1"), "Q2": match("Q2")})
        report = self.run_it(client)
        self.assertEqual(report.counts["linked"], 1)
        self.assertEqual(report.counts["skipped:resource_linked_to_another_record"], 1)
        self.assertEqual(
            LodExternalIdentity.objects.filter(external_iri=R + "Test_Temple").count(),
            1,
        )
        self.assertTrue(a.pk and b.pk)

    def test_ambiguous_and_missing_matches_are_skipped_not_guessed(self):
        temple("A", qid="Q1")
        temple("B", qid="Q2")
        report = self.run_it(FakeClient({}, ambiguous={"Q1"}))
        self.assertEqual(report.counts["skipped:several_dbpedia_resources"], 1)
        self.assertEqual(report.counts["no_dbpedia_match"], 1)
        self.assertFalse(
            LodExternalIdentity.objects.filter(external_iri__startswith=R).exists()
        )

    def test_records_without_a_wikidata_item_or_unpublished_are_not_touched(self):
        temple("No QID")
        draft = temple("Draft", qid="Q9")
        ArchitecturalStructure.objects.filter(pk=draft.pk).update(status="draft")
        client = FakeClient({"Q9": match("Q9")})
        report = self.run_it(client)
        self.assertEqual(report.outcomes, [])
        self.assertEqual(client.asked, [])

    def test_an_image_without_a_resolved_licence_is_not_used(self):
        t = temple(qid="Q1")
        self.run_it(
            FakeClient({"Q1": match()}, media={})
        )  # Commons gave nothing usable
        t.refresh_from_db()
        self.assertEqual(t.media, [])
        self.assertNotIn("media", t.field_sources)

    def test_limit_bounds_the_batch(self):
        for i in range(3):
            temple(f"T{i}", qid=f"Q{i + 1}")
        client = FakeClient(
            {f"Q{i + 1}": match(f"Q{i + 1}", R + f"T{i}") for i in range(3)}
        )
        report = self.run_it(client, limit=2)
        self.assertEqual(len(report.outcomes), 2)

    def test_dbpedia_down_writes_nothing_and_raises(self):
        t = temple(qid="Q1")
        with self.assertRaises(DbpediaUnavailable):
            self.run_it(FakeClient(down=True))
        t.refresh_from_db()
        self.assertEqual(t.media, [])


# -- curator endpoints ----------------------------------------------------------

User = get_user_model()
CAND = "/api/v1/cidoc/dbpedia/candidates/"
LINK = "/api/v1/cidoc/dbpedia/link/"
PUBLIC = "/api/v1/cidoc/public/records/"


@override_settings(RDF_SYNC_ENABLED=False)
class EndpointTest(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.t = temple(qid="Q1")
        cls.ref = f"hg-structure-{cls.t.pk}"
        cls.staff = User.objects.create_user("curator", password="x", is_staff=True)
        cls.user = User.objects.create_user("visitor", password="x")

    def as_user(self, user):
        c = APIClient()
        if user:
            c.force_authenticate(user)
        return c

    def patched(self, fake):
        return mock.patch(
            "apps.cidoc_data.dbpedia_views.DbpediaClient", return_value=fake
        )

    def test_anonymous_and_ordinary_users_are_refused(self):
        body = {"ref": self.ref, "resource": R + "Test_Temple"}
        for user, expected in ((None, (401, 403)), (self.user, (403,))):
            c = self.as_user(user)
            self.assertIn(c.get(CAND, {"ref": self.ref}).status_code, expected)
            self.assertIn(c.post(LINK, body, format="json").status_code, expected)
        self.assertFalse(
            LodExternalIdentity.objects.filter(external_iri__startswith=R).exists()
        )

    def test_candidates_for_a_published_record(self):
        fake = FakeClient(
            candidates=[
                {
                    "authority": "dbpedia",
                    "iri": R + "Test_Temple",
                    "label": "Test Temple",
                    "score": 0.9,
                }
            ]
        )
        with self.patched(fake):
            r = self.as_user(self.staff).get(CAND, {"ref": self.ref})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["candidates"][0]["iri"], R + "Test_Temple")
        self.assertIsNone(r.json()["linked"])

    def test_unknown_record_is_404(self):
        with self.patched(FakeClient()):
            self.assertEqual(
                self.as_user(self.staff)
                .get(CAND, {"ref": "hg-structure-99999"})
                .status_code,
                404,
            )
            r = self.as_user(self.staff).post(
                LINK, {"ref": "hg-structure-99999", "resource": R + "X"}, format="json"
            )
        self.assertEqual(r.status_code, 404)

    def test_link_rejects_a_resource_that_is_not_a_dbpedia_iri(self):
        for bad in (
            "",
            "http://evil.example/resource/x",
            "javascript:alert(1)",
            R + "a b",
        ):
            r = self.as_user(self.staff).post(
                LINK, {"ref": self.ref, "resource": bad}, format="json"
            )
            self.assertEqual(r.status_code, 400, bad)

    def test_link_rereads_dbpedia_and_fills_the_record(self):
        fake = FakeClient({"Q1": match()}, media={"Temple.jpg": MEDIA})
        with self.patched(fake):
            r = self.as_user(self.staff).post(
                LINK, {"ref": self.ref, "resource": R + "Test_Temple"}, format="json"
            )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["filled"], ["media", "labels"])
        self.assertEqual(
            r.json()["wikipedia"], "https://en.wikipedia.org/wiki/Test_Temple"
        )
        self.t.refresh_from_db()
        self.assertEqual(self.t.media, [MEDIA])

    def test_public_record_shows_the_dbpedia_and_wikipedia_links(self):
        with self.patched(FakeClient({"Q1": match()})):
            self.as_user(self.staff).post(
                LINK, {"ref": self.ref, "resource": R + "Test_Temple"}, format="json"
            )
        body = APIClient().get(f"{PUBLIC}Q1/").json()
        self.assertEqual(body["external_ids"]["dbpedia"], R + "Test_Temple")
        self.assertEqual(
            body["external_ids"]["wikipedia"],
            "https://en.wikipedia.org/wiki/Test_Temple",
        )
        self.assertIn("wikidata", body["external_ids"])

    def test_a_resource_that_is_not_an_article_is_404_and_a_taken_one_is_409(self):
        with self.patched(FakeClient({})):
            r = self.as_user(self.staff).post(
                LINK, {"ref": self.ref, "resource": R + "Nope"}, format="json"
            )
        self.assertEqual(r.status_code, 404)
        other = temple("Other", qid="Q2")
        with self.patched(FakeClient({"Q1": match()})):
            self.as_user(self.staff).post(
                LINK, {"ref": self.ref, "resource": R + "Test_Temple"}, format="json"
            )
            r = self.as_user(self.staff).post(
                LINK,
                {"ref": f"hg-structure-{other.pk}", "resource": R + "Test_Temple"},
                format="json",
            )
        self.assertEqual(r.status_code, 409)

    def test_dbpedia_down_is_503_and_writes_nothing(self):
        with self.patched(FakeClient(down=True)):
            r = self.as_user(self.staff).post(
                LINK, {"ref": self.ref, "resource": R + "Test_Temple"}, format="json"
            )
            c = self.as_user(self.staff).get(CAND, {"ref": self.ref})
        self.assertEqual(r.status_code, 503)
        self.assertEqual(c.status_code, 503)
        self.assertFalse(
            LodExternalIdentity.objects.filter(external_iri__startswith=R).exists()
        )
