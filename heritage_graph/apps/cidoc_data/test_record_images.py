"""Images applied by source IRI, and the choice of a heidICON photograph.

No network: snapshots and heidICON answers are canned.
"""

import importlib.util
from pathlib import Path

from apps.cidoc_data.models import (
    ArchitecturalStructure,
    LodExternalIdentity,
    Monument,
)
from apps.cidoc_data.record_images import apply_record_images
from django.contrib.contenttypes.models import ContentType
from django.test import SimpleTestCase, TestCase

BASE = "https://cair-nepal.org/heritagegraph/resource/"
TOOL = Path(__file__).resolve().parents[3] / "tools" / "fetch_heidicon_images.py"
CC0 = "49ee6e95-2174-4f56-8ce6-784447162e48"
IN_COPYRIGHT = "2b1af15f-fb14-4070-b219-0622df8554c1"


def item(**over):
    media = {
        "url": "https://heidicon.ub.uni-heidelberg.de/eas/a/image/jpeg",
        "file": "LAL2400_P_20201106_04",
        "descriptionUrl": "https://heidicon.ub.uni-heidelberg.de/detail/1",
        "license": "CC0 1.0",
        "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
        "artist": "A. Photographer",
        "source": "heidICON",
        **over,
    }
    return {"media": media, "citation": "heidICON 1, found by DANAM code LAL2400"}


class ApplyRecordImagesTests(TestCase):
    def record(self, model, iri, status="accepted", **fields):
        obj = model.objects.create(name="Bahah", status=status, **fields)
        LodExternalIdentity.objects.create(
            external_iri=BASE + iri,
            content_type=ContentType.objects.get_for_model(model),
            object_id=str(obj.pk),
        )
        return obj

    def test_fills_structures_and_monuments_only_when_empty(self):
        own = {"url": "https://example.org/own.jpg"}
        rows = {
            "structure/a": self.record(ArchitecturalStructure, "structure/a"),
            "monument/b": self.record(Monument, "monument/b"),
            "structure/c": self.record(
                ArchitecturalStructure, "structure/c", media=[own]
            ),
            "structure/d": self.record(
                ArchitecturalStructure, "structure/d", status="pending_review"
            ),
            "structure/e": self.record(ArchitecturalStructure, "structure/e"),
        }
        items = {BASE + k: item() for k in rows}
        items[BASE + "structure/e"] = item(artist="")
        self.assertEqual(apply_record_images({"items": items})["filled"], 2)
        rows["monument/b"].refresh_from_db()
        self.assertEqual(rows["monument/b"].media, [])  # the dry run wrote nothing
        apply_record_images({"items": items}, dry_run=False)
        got = {}
        for key, obj in rows.items():
            obj.refresh_from_db()
            got[key] = obj.media
        full = [item()["media"]]
        self.assertEqual(
            got,
            {
                "structure/a": full,
                "monument/b": full,
                "structure/c": [own],
                "structure/d": [],
                "structure/e": [],
            },
        )
        self.assertIn("LAL2400", rows["structure/a"].field_sources["media"])
        self.assertEqual(
            apply_record_images({"items": items}, dry_run=False)["filled"], 0
        )


class ChooseHeidiconPhotoTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        spec = importlib.util.spec_from_file_location("fetch_heidicon", TOOL)
        cls.tool = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.tool)

    def photo(
        self, name, text, licence=CC0, holder="A. Photographer", day="2020-01-01"
    ):
        return {
            "_system_object_id": 1,
            "ressourcen": {
                "res_kommentar_intern": name,
                "res_beschreibung": {"en-US": text},
                "res_relationstyp": "Architekturfotografie",
                "res_rechteinhaber": holder,
                "res_lizenz": {"_uuid": licence},
                "res_datierung_norm": {"from": day},
                "asset": [
                    {
                        "versions": {
                            "preview": {
                                "class": "image",
                                "status": "done",
                                "url": "https://heidicon.ub.uni-heidelberg.de/x",
                            }
                        }
                    }
                ],
            },
        }

    def test_prefers_the_newest_open_view_of_the_whole_monument(self):
        photos = [
            self.photo("LAL1_P_1", "Vasu Bahah, view from N", day="2016-01-01"),
            self.photo("LAL1_P_2", "Vasu Bahah, view from W", day="2020-01-01"),
            self.photo(
                "LAL1_P_3", "Vasu Bahah, main altar, view from N", day="2023-01-01"
            ),
            self.photo("LAL1_P_4", "Dance performance, view from N", day="2024-01-01"),
            self.photo("LAL1_P_5", "", day="2024-01-01"),
            self.photo(
                "LAL1_P_6", "Vasu Bahah, view from S", IN_COPYRIGHT, day="2024-01-01"
            ),
            self.photo(
                "LAL1_P_7", "Vasu Bahah, view from S", holder="", day="2024-01-01"
            ),
            self.photo("LAL1-003_P_1", "Vasu Bahah, view from S", day="2024-01-01"),
            self.photo("LAL10_P_1", "Vasu Bahah, view from S", day="2024-01-01"),
        ]
        self.assertEqual(self.tool.choose("LAL1", photos)["file"], "LAL1_P_2")

    def test_no_open_photo_gives_the_reason(self):
        closed = [self.photo("LAL1_H_1", "Vasu Bahah, view from N", IN_COPYRIGHT)]
        self.assertEqual(self.tool.choose("LAL1", closed), "no_open_licence")
        self.assertEqual(self.tool.choose("LAL1", []), "no_photograph")
