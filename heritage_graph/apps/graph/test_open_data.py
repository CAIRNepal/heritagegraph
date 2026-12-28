"""Snapshot, changes, gaps and batch matching."""

import tempfile
from datetime import timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.cidoc_data.models import Monument
from apps.graph import open_data


class OpenDataTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.monument = Monument.objects.create(name="Nyatapola", status="accepted", access_tier="public")
        Monument.objects.create(name="Hidden", status="draft", access_tier="public")

    def test_changes_and_gaps_show_published_records_only(self):
        from apps.search import indexing

        indexing.reindex()
        since = (timezone.now() - timedelta(days=1)).isoformat()
        changed = self.client.get("/api/v1/graph/changes/", {"since": since})
        self.assertEqual(changed.status_code, 200)
        self.assertEqual([r["name"] for r in changed.data["results"]], ["Nyatapola"])
        self.assertEqual(self.client.get("/api/v1/graph/changes/").status_code, 400)
        gaps = self.client.get("/api/v1/graph/gaps/", {"kind": "monument", "field": "point"})
        self.assertEqual(gaps.data["missing_counts"]["point"], 1)
        self.assertEqual(self.client.get("/api/v1/graph/gaps/", {"kind": "nope"}).status_code, 400)

    def test_snapshot_carries_no_addresses(self):
        triples = [
            ("https://x.test/a", "https://x.test/name", {"kind": "literal", "value": 'say "hi" to a@b.org'}),
            ("https://x.test/a", "https://x.test/by", {"kind": "uri", "value": "mailto:a@b.org"}),
        ]
        with tempfile.TemporaryDirectory() as folder, override_settings(GRAPH_SNAPSHOT_DIR=folder):
            with patch.object(open_data.KnowledgeGraphStore, "iter_named_graph_terms", return_value=iter(triples)):
                info = self.client.get("/api/v1/graph/snapshot/")
            self.assertEqual(info.status_code, 200)
            self.assertEqual(info.data["triples"], 1)
            body = b"".join(self.client.get("/api/v1/graph/snapshot/download/").streaming_content)
            self.assertNotIn(b"@b.org", body)
            self.assertIn(b'\\"hi\\"', body)

    def test_match_ranks_and_explains(self):
        from apps.search import indexing

        indexing.reindex()
        response = self.client.post(
            "/api/v1/search/match/", {"names": [{"name": "Nyatapol", "kind": "monument"}]}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)
        best = response.data["results"][0]["candidates"][0]
        self.assertEqual(best["ref"], f"hg-monument-{self.monument.pk}")
        self.assertIn("same type", best["reasons"])
        self.assertEqual(self.client.post("/api/v1/search/match/", {"names": []}, format="json").status_code, 400)
