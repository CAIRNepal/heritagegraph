"""Read-only row-count inventory of every table (issue #62).

    python manage.py data_inventory [--json]

Only SELECT/COUNT; any write statement raises. Needs no Redis/Celery/Oxigraph.
"""

import json

from apps.heritage_data.services.data_inventory import build_inventory, format_inventory
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Print row counts for every table, flagging legacy and anonymous data (read-only)."

    def add_arguments(self, parser):
        parser.add_argument("--json", action="store_true", help="Emit JSON only.")

    def handle(self, *args, **options):
        inv = build_inventory()
        if options["json"]:
            self.stdout.write(json.dumps(inv, indent=2, sort_keys=True))
        else:
            self.stdout.write(format_inventory(inv))
