"""Give every published record that has no version history a version 1."""

from apps.cidoc_data import public_catalog as cat
from apps.heritage_data.record_versions import backfill_published_versions
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = (
        "Record version 1 for each published public-catalog record that has no "
        "published version yet, from its live row. Safe to run repeatedly."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--kind", action="append", help="A kind key; repeatable. Default all."
        )

    def handle(self, *args, **options):
        keys = options["kind"] or []
        unknown = [key for key in keys if key not in cat.KIND_BY_KEY]
        if unknown:
            raise CommandError(f"Unknown kind: {', '.join(unknown)}")
        models = [cat.KIND_BY_KEY[key].model for key in keys] or None
        created = backfill_published_versions(models)
        self.stdout.write(self.style.SUCCESS(f"Recorded {created} initial version(s)."))
