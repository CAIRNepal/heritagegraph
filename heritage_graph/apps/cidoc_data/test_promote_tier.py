"""``promote_tier`` management command, observed through the HTTP seam.

Reuses the leak fixture: before/after visibility per viewer, plus the command's
own output (dry run lists records and newly exposed relations).
"""

import io

from apps.cidoc_data.models import Deity, HeritageAssertion, PromotionAudit
from apps.cidoc_data.test_access_layer import (
    API,
    LEAK,
    AccessLayerFixture,
    _client,
)
from apps.heritage_data.models import Media
from django.core.management import call_command
from django.core.management.base import CommandError


def run(*args):
    out = io.StringIO()
    call_command("promote_tier", *args, stdout=out)
    return out.getvalue()


class PromoteTierTest(AccessLayerFixture):
    def setUp(self):
        self.target = self.hidden_deity["restricted"]  # object of a_obj_hidden
        self.url = f"{API}/deities/{self.target.pk}/"

    def tiers(self):
        return dict(Deity.objects.values_list("pk", "access_tier"))

    def _assert_edge_listed(self, client):
        ids = {a["id"] for a in client.get(f"{API}/assertions/").json()["results"]}
        return str(self.a_obj_hidden.id) in ids

    def test_dry_run_changes_nothing_and_lists_records_and_new_relations(self):
        before = self.tiers()
        out = run("--domain", "deity", "--ids", str(self.target.pk))
        self.assertEqual(self.tiers(), before)
        self.assertEqual(PromotionAudit.objects.count(), 0)
        self.assertEqual(_client().get(self.url).status_code, 404)
        self.assertIn("DRY RUN", out)
        self.assertIn(str(self.target.pk), out)
        self.assertIn(str(self.a_obj_hidden.id), out)  # hub -> promoted deity
        # An edge that stays hidden is not announced.
        self.assertNotIn(str(self.a_own_a.id), out)

    def test_apply_makes_record_and_edge_visible_per_viewer(self):
        for client in (_client(), _client(self.dave), _client(self.bob)):
            self.assertEqual(client.get(self.url).status_code, 404)
            self.assertFalse(self._assert_edge_listed(client))
        run(
            "--domain",
            "deity",
            "--ids",
            str(self.target.pk),
            "--apply",
            "--as",
            "staffer",
        )
        for client in (_client(), _client(self.dave), _client(self.bob)):
            self.assertEqual(client.get(self.url).status_code, 200)
            self.assertTrue(self._assert_edge_listed(client))
        # Other hidden rows stay hidden for strangers.
        other = self.hidden_deity["community_only"]
        self.assertEqual(_client().get(f"{API}/deities/{other.pk}/").status_code, 404)
        body = _client().get(f"{API}/deities/").content.decode()
        self.assertNotIn(f"{LEAK}-deity-community_only", body)

    def test_apply_writes_one_audit_row_per_batch(self):
        run("--domain", "deity", "--tier", "restricted", "--apply", "--as", "staffer")
        self.assertEqual(PromotionAudit.objects.count(), 1)
        row = PromotionAudit.objects.get()
        self.assertEqual(row.actor, "staffer")
        self.assertEqual(row.domain, "deity")
        self.assertEqual(row.old_tier, "restricted")
        self.assertEqual(row.new_tier, "public")
        ids = {r["id"] for r in row.records}
        self.assertIn(self.target.pk, ids)
        self.assertIn(self.own_a.pk, ids)
        self.assertNotIn(self.hub.pk, ids)
        self.assertIsNotNone(row.created_at)
        self.assertEqual(PromotionAudit._meta.db_table, "promotion_audit")

    def test_promotion_leaves_media_and_neighbours_unchanged(self):
        media = Media.objects.create(media_type="image", file="heritage_media/x.jpg")
        media_before = list(Media.objects.values())
        tiers_before = self.tiers()
        run(
            "--domain",
            "deity",
            "--ids",
            str(self.target.pk),
            "--apply",
            "--as",
            "staffer",
        )
        self.assertEqual(list(Media.objects.values()), media_before)
        after = self.tiers()
        changed = {k for k in after if after[k] != tiers_before[k]}
        self.assertEqual(changed, {self.target.pk})
        self.assertEqual(after[self.target.pk], "public")
        media.refresh_from_db()

    def test_apply_requires_identified_actor(self):
        with self.assertRaises(CommandError):
            run("--domain", "deity", "--ids", str(self.target.pk), "--apply")
        with self.assertRaises(CommandError):
            run(
                "--domain",
                "deity",
                "--ids",
                str(self.target.pk),
                "--apply",
                "--as",
                "nobody",
            )
        self.assertEqual(self.tiers()[self.target.pk], "restricted")

    def test_selection_is_required_and_domain_validated(self):
        with self.assertRaises(CommandError):
            run("--domain", "deity")
        with self.assertRaises(CommandError):
            run("--domain", "nonsense", "--tier", "restricted")

    def test_already_public_ids_are_skipped_and_not_audited(self):
        out = run(
            "--domain", "deity", "--ids", str(self.hub.pk), "--apply", "--as", "staffer"
        )
        self.assertEqual(PromotionAudit.objects.count(), 0)
        self.assertIn("Nothing to promote", out)

    def test_assertion_count_unchanged(self):
        n = HeritageAssertion.objects.count()
        run("--domain", "deity", "--tier", "restricted", "--apply", "--as", "staffer")
        self.assertEqual(HeritageAssertion.objects.count(), n)
