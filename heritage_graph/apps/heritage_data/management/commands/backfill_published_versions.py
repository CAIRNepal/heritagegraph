"""Give every published record that has no version history a version 1."""

from apps.heritage_data.record_versions import backfill_published_versions
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = (
        "Record version 1 for each published public-catalog record that has no "
        "published version yet, from its live row. Safe to run repeatedly."
    )

    def handle(self, *args, **options):
        created = backfill_published_versions()
        self.stdout.write(self.style.SUCCESS(f"Recorded {created} initial version(s)."))
