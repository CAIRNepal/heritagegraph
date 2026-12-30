"""Fill empty record images from a frozen snapshot keyed by source IRI.

    python manage.py apply_record_images --snapshot FILE           # dry run
    python manage.py apply_record_images --snapshot FILE --apply

Refresh the snapshot with ``tools/fetch_heidicon_images.py``; this command never
touches the network. Each saved record is projected to the graph as usual.
"""

from __future__ import annotations

import json
from pathlib import Path

from apps.cidoc_data.record_images import apply_record_images
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Fill the empty images of the records a snapshot names."

    def add_arguments(self, parser):
        parser.add_argument("--snapshot", required=True)
        parser.add_argument(
            "--apply", action="store_true", help="Write. Without it nothing changes."
        )
        parser.add_argument("--limit", type=int, default=None)

    def handle(self, *args, **options):
        path = Path(options["snapshot"])
        if not path.is_file():
            raise CommandError(f"Snapshot not found: {path}")
        report = apply_record_images(
            json.loads(path.read_text(encoding="utf-8")),
            dry_run=not options["apply"],
            limit=options["limit"],
        )
        for key, n in report.items():
            self.stdout.write(f"  {key:<34} {n}")
        if not options["apply"]:
            self.stdout.write("Dry run: nothing was written. Re-run with --apply.")
