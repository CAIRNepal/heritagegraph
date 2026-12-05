"""Keep the knowledge-graph projection in step with Postgres.

One pass:

1. Drain the RDF outbox (projection writes that failed at save time).
2. Every ``--purge-every`` passes, remove public-graph subjects whose Postgres
   row is gone (``kg_purge_orphans --apply``).

``--loop`` repeats forever with ``--interval`` seconds between passes; it is
what the ``kgmaintenance`` compose service runs. A failing step is logged and
retried on the next pass, never fatal: a store outage must not crash-loop the
container.
"""

from __future__ import annotations

import logging
import time

from django.core.management import call_command
from django.core.management.base import BaseCommand

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Drain the RDF outbox and purge orphaned graph subjects (once or looped)."

    def add_arguments(self, parser):
        parser.add_argument("--loop", action="store_true", help="Run forever.")
        parser.add_argument(
            "--interval", type=int, default=300, help="Seconds between passes."
        )
        parser.add_argument(
            "--purge-every",
            type=int,
            default=12,
            help="Run the orphan purge every N passes (default: hourly at 300s).",
        )
        parser.add_argument("--drain-limit", type=int, default=500)

    def handle(self, *args, **options):
        interval = max(30, int(options["interval"]))
        purge_every = max(1, int(options["purge_every"]))
        passes = 0
        while True:
            self._step("rdf_drain_outbox", "--limit", str(options["drain_limit"]))
            if passes % purge_every == 0:
                self._step("kg_purge_orphans", "--apply")
            passes += 1
            if not options["loop"]:
                return
            time.sleep(interval)

    def _step(self, command: str, *args: str) -> None:
        try:
            call_command(command, *args, stdout=self.stdout, stderr=self.stderr)
        except Exception:  # noqa: BLE001 — log and retry next pass
            logger.exception("kg_maintenance: %s failed", command)
            self.stderr.write(f"kg_maintenance: {command} failed (see log)")
