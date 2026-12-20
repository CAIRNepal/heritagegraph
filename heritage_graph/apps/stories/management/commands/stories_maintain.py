from apps.stories import maintenance
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Refresh story staleness, and optionally pre-tell untold records."

    def add_arguments(self, parser):
        parser.add_argument(
            "--pretell",
            type=int,
            default=0,
            help="Also word up to N untold records with the house narrator.",
        )

    def handle(self, *args, **opts):
        r = maintenance.refresh_stories()
        self.stdout.write(
            f"checked {r.checked}, stale {r.stale}, withdrawn {r.withdrawn}"
        )
        if opts["pretell"]:
            self.stdout.write(f"pre-told {maintenance.pretell(opts['pretell'])}")
