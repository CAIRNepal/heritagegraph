"""Tests for museum narrative + imagery enrichment."""

from apps.cidoc_data.models import Monument
from apps.graph.kg_engine.museum_media import (
    clear_upload_media_index,
    media_bundle_for_resource,
)
from django.test import TestCase


class MuseumMediaTests(TestCase):
    def setUp(self):
        clear_upload_media_index()

    def test_label_alone_brings_no_prose_or_images(self):
        """No demo-corpus backfill: a famous label with no ORM data stays bare."""
        monument = Monument.objects.create(name="Boudhanath Stupa")
        bundle = media_bundle_for_resource(
            "monument", monument.pk, label=monument.name, instance=monument
        )
        self.assertIsNone(bundle.comment)
        self.assertEqual(bundle.images, [])
        self.assertIsNone(bundle.image_url)

    def test_orm_note_becomes_comment(self):
        monument = Monument.objects.create(
            name="Test Monument With Note",
            note="A UNESCO-listed stupa with documented ritual use.",
        )
        bundle = media_bundle_for_resource(
            "monument",
            monument.pk,
            label=monument.name,
            instance=monument,
        )
        self.assertIn("UNESCO", bundle.comment or "")
        self.assertEqual(bundle.narrative_source, "orm_note")
