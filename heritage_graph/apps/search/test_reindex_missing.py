"""``search_reindex --missing``: kinds added by a release get their rows on start.
Every record here is invented test data.
"""

from apps.cidoc_data.models import Deity, Tradition
from apps.heritage_data.models import PublishedVersion
from apps.search.models import SearchDocument
from django.core.management import call_command
from django.test import TestCase


class MissingKindsTest(TestCase):
    def setUp(self):
        Deity.objects.create(name="Test Deity", status="accepted")
        Tradition.objects.create(name="Test Way", status="accepted")
        call_command("search_reindex", verbosity=0, stdout=__import__("io").StringIO())
        SearchDocument.objects.filter(kind="tradition").delete()

    def run_quietly(self, *args):
        from io import StringIO

        out = StringIO()
        call_command(*args, stdout=out)
        return out.getvalue()

    def test_only_a_kind_with_no_rows_is_indexed(self):
        SearchDocument.objects.filter(kind="deity").update(title="Kept")
        self.run_quietly("search_reindex", "--missing")
        self.assertEqual(SearchDocument.objects.filter(kind="tradition").count(), 1)
        self.assertEqual(SearchDocument.objects.get(kind="deity").title, "Kept")

    def test_versions_can_be_recorded_for_chosen_kinds(self):
        PublishedVersion.objects.all().delete()
        self.run_quietly("backfill_published_versions", "--kind", "tradition")
        self.run_quietly("backfill_published_versions", "--kind", "tradition")
        self.assertEqual(
            [v.record_content_type.model for v in PublishedVersion.objects.all()],
            ["tradition"],
        )
