"""Images for records imported from Wikidata: exact Q-ID only, credit required.

No network: the command reads a snapshot written by the test.
"""

import json
import tempfile
from io import StringIO
from pathlib import Path

from apps.cidoc_data.models import ArchitecturalStructure, LodExternalIdentity
from apps.cidoc_data.public_catalog import KIND_BY_MODEL, card, qids_for
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

BASE = "https://cair-nepal.org/heritagegraph/resource/structure/"


def media(name="Cami.jpg", **over):
    return {
        "url": f"https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/{name}/1920px-{name}",
        "file": name,
        "descriptionUrl": f"https://commons.wikimedia.org/wiki/File:{name}",
        "license": "CC BY-SA 4.0",
        "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0",
        "artist": "A. Photographer",
        "source": "Wikimedia Commons",
        "retrieved": "2026-12-28",
        **over,
    }


class ApplyWikidataImagesTests(TestCase):
    def record(self, iri_id="Q10", cited="Q10", status="accepted", **fields):
        obj = ArchitecturalStructure.objects.create(
            name="Cami",
            status=status,
            country="TR",
            source_citation=f"http://www.wikidata.org/entity/{cited}\nWikidata items",
            **fields,
        )
        LodExternalIdentity.objects.create(
            external_iri=BASE + iri_id,
            content_type=ContentType.objects.get_for_model(ArchitecturalStructure),
            object_id=str(obj.pk),
            import_pass="dataset_submission",
        )
        return obj

    def run_command(self, *args, items=None):
        items = items or {"Q10": {"revision": 7, "media": media()}}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "images.json"
            path.write_text(json.dumps({"retrieved": "2026-12-28", "items": items}))
            out = StringIO()
            call_command(
                "apply_wikidata_images", "--snapshot", str(path), *args, stdout=out
            )
        return out.getvalue()

    def test_dry_run_writes_nothing(self):
        obj = self.record()
        self.assertRegex(self.run_command(), r"filled\s+1")
        obj.refresh_from_db()
        self.assertEqual(obj.media, [])

    def test_fills_image_and_cites_the_item_revision(self):
        obj = self.record(field_sources={"labels": "kept"})
        self.run_command("--apply")
        obj.refresh_from_db()
        self.assertEqual(obj.media, [media()])
        self.assertEqual(obj.field_sources["labels"], "kept")
        for part in ("Q10", "revision 7", "Cami.jpg", "A. Photographer", "CC BY-SA"):
            self.assertIn(part, obj.field_sources["media"])
        self.assertRegex(self.run_command("--apply"), r"unpublished\s+1")

    def test_public_address_does_not_change(self):
        obj = self.record()
        self.run_command("--apply")
        obj.refresh_from_db()
        qid = qids_for(ArchitecturalStructure, [obj.pk]).get(str(obj.pk))
        shown = card(KIND_BY_MODEL[ArchitecturalStructure], obj, qid)
        self.assertEqual(shown["id"], f"hg-structure-{obj.pk}")
        self.assertEqual(shown["image"]["license"], "CC BY-SA 4.0")

    def test_leaves_doubtful_and_occupied_records_alone(self):
        own = {"url": "https://example.org/own.jpg"}
        disagree = self.record(iri_id="Q10", cited="Q11")
        occupied = self.record(iri_id="Q12", cited="Q12", media=[own])
        pending = self.record(iri_id="Q13", cited="Q13", status="pending_review")
        uncredited = self.record(iri_id="Q14", cited="Q14")
        ready = ("Q10", "Q11", "Q12", "Q13")
        items = {q: {"revision": 1, "media": media()} for q in ready}
        items["Q14"] = {"revision": 1, "media": media(license="")}
        self.run_command("--apply", items=items)
        for obj, want in (
            (disagree, []),
            (occupied, [own]),
            (pending, []),
            (uncredited, []),
        ):
            obj.refresh_from_db()
            self.assertEqual(obj.media, want)

    def test_missing_snapshot_is_an_error(self):
        with self.assertRaises(CommandError):
            call_command("apply_wikidata_images", "--snapshot", "nope.json")
