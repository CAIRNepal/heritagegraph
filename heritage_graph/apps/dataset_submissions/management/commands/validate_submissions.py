"""Validate and import the dataset submissions too large for a web request.

Uploads of at least ``DATASET_BACKGROUND_VALIDATION_MIN_BYTES`` are saved as
SUBMITTED and answered at once; this command checks them and moves each to
PENDING_REVIEW or VALIDATION_FAILED. Once a moderator approves such a file it
stays APPROVED until this command imports it (IMPORTED or IMPORT_FAILED).
``--loop`` repeats forever with ``--interval`` seconds between passes; it is what
the ``datasetvalidator`` compose service runs. A failing pass is logged and
retried, never fatal.
"""

from __future__ import annotations

import logging
import time

from apps.dataset_submissions.services import import_pending, validate_pending
from django.core.management.base import BaseCommand
from django.db import close_old_connections

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Validate SUBMITTED and import APPROVED large dataset submissions."

    def add_arguments(self, parser):
        parser.add_argument("--loop", action="store_true", help="Run forever.")
        parser.add_argument(
            "--interval",
            type=int,
            default=5,
            help="Seconds between passes (default 5).",
        )

    def handle(self, *args, **options):
        interval = max(1, int(options["interval"]))
        while True:
            close_old_connections()  # a long-lived loop must not keep a dead connection
            try:
                done = validate_pending()
                if done:
                    self.stdout.write(f"Validated {done} submission(s).")
                imported = import_pending()
                if imported:
                    self.stdout.write(f"Imported {imported} submission(s).")
            except Exception:  # noqa: BLE001 — e.g. the database is restarting
                logger.exception("validate_submissions: pass failed")
                self.stderr.write("validate_submissions: pass failed (see log)")
            if not options["loop"]:
                return
            time.sleep(interval)
