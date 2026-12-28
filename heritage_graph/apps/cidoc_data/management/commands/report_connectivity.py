"""Report how connected the public catalog is. Read-only; prints counts only."""

from __future__ import annotations

import json

from apps.cidoc_data.connectivity_report import build_report, format_report
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = (
        "Count records per class, relations by predicate, unconnected records, "
        "field coverage and structure place gaps. Read-only."
    )

    def add_arguments(self, parser):
        parser.add_argument("--json", action="store_true", help="Print JSON.")

    def handle(self, *args, **options):
        report = build_report()
        self.stdout.write(
            json.dumps(report, indent=2) if options["json"] else format_report(report)
        )
