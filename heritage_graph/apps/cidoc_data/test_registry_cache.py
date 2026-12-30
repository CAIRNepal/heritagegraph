"""The registry is built from YAML once, then again only when a source changes."""

import tempfile
from pathlib import Path
from unittest.mock import patch

from apps.cidoc_data import linkml_loader
from django.test import SimpleTestCase, override_settings


class RegistryCacheTests(SimpleTestCase):
    def setUp(self):
        linkml_loader.invalidate_registry_cache()
        self.addCleanup(linkml_loader.invalidate_registry_cache)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.extension = Path(tmp.name) / "extension.yaml"
        self.extension.write_text("classes: {}\n", encoding="utf-8")
        settings = override_settings(
            HERITAGEGRAPH_SCHEMA_EXTENSION_PATH=str(self.extension)
        )
        settings.enable()
        self.addCleanup(settings.disable)

    def _patched_build(self):
        return patch.object(
            linkml_loader,
            "build_fresh_payload",
            side_effect=lambda: {"schema_version": "same", "classes": {}},
        )

    def test_repeat_calls_build_once(self):
        with self._patched_build() as build:
            first = linkml_loader.get_effective_registry_payload()
            for _ in range(5):
                self.assertIs(linkml_loader.get_effective_registry_payload(), first)
        self.assertEqual(build.call_count, 1)

    def test_changed_source_file_rebuilds(self):
        with self._patched_build() as build:
            linkml_loader.get_effective_registry_payload()
            self.extension.write_text("classes: {}\nenums: {}\n", encoding="utf-8")
            linkml_loader.get_effective_registry_payload()
        self.assertEqual(build.call_count, 2)

    def test_invalidate_forces_rebuild(self):
        with self._patched_build() as build:
            linkml_loader.get_effective_registry_payload()
            linkml_loader.invalidate_registry_cache()
            linkml_loader.get_effective_registry_payload()
        self.assertEqual(build.call_count, 2)
