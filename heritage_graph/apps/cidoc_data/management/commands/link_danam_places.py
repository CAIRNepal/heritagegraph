"""``manage.py link_danam_places``: turn imported place columns into links."""

import json
from pathlib import Path

from apps.cidoc_data.danam_import.constants import CRM_P55
from apps.cidoc_data.danam_import.nq import build_full_index
from apps.cidoc_data.danam_import.place_links import BATCH_SIZE, link_all_places
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = (
        "Turn the place a DANAM import recorded for each structure into a cited "
        "has_current_location assertion, and repair location names that repeat "
        "the structure's own name. A place is linked only when the import file "
        "states it. Writes nothing without --apply."
    )

    def add_arguments(self, parser):
        parser.add_argument("file", help="The N-Quads file the records came from.")
        parser.add_argument("--apply", action="store_true", help="Write the changes.")
        parser.add_argument("--json", action="store_true", help="Print as JSON.")
        parser.add_argument("--batch-size", type=int, default=BATCH_SIZE)
        parser.add_argument(
            "--samples", type=int, default=10, help="How many changes to list."
        )

    def handle(self, *args, **options):
        if options["batch_size"] < 1:
            raise CommandError("--batch-size must be at least 1.")
        path = Path(options["file"])
        if not path.is_file():
            raise CommandError(f"No such file: {path}")
        index = build_full_index(path)
        result = link_all_places(
            pairs={
                (subject, obj.value)
                for subject, statements in index.by_subject.items()
                for predicate, obj, _graph in statements
                if predicate == CRM_P55 and obj.kind == "iri"
            },
            sha256=index.sha256,
            apply=options["apply"],
            batch_size=options["batch_size"],
            sample_size=options["samples"],
        )
        data = {
            "applied": options["apply"],
            "counts": dict(sorted(result.counts.items())),
            "samples": result.samples,
        }
        if options["json"]:
            self.stdout.write(json.dumps(data, indent=2, ensure_ascii=False))
            return
        self.stdout.write(
            "Applied." if options["apply"] else "Dry run: nothing was written."
        )
        for key, n in data["counts"].items():
            self.stdout.write(f"  {key:<40} {n:>7}")
        if result.samples:
            self.stdout.write("Samples")
        for s in result.samples:
            changes = []
            if s["link_to"]:
                changes.append(f"link to {s['link_to']!r}")
            if s["location_name"] is not None:
                changes.append(f"location_name -> {s['location_name']!r}")
            self.stdout.write(f"  #{s['pk']} {s['name']}: {'; '.join(changes)}")
