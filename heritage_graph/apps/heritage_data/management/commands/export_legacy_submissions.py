"""Read-only export of legacy Submission tables to JSONL + manifest (issue #62).

    python manage.py export_legacy_submissions export --output-dir /safe/dir
    python manage.py export_legacy_submissions verify --output-dir /safe/dir

The output directory is mandatory and must be outside the repository unless
--allow-in-repo is given. The database is only read.
"""

import subprocess
from pathlib import Path

from apps.heritage_data.services.data_inventory import (
    export_legacy_submissions,
    verify_legacy_export,
)
from django.core.management.base import BaseCommand, CommandError


def _repo_root():
    here = Path(__file__).resolve().parent
    try:
        top = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            cwd=here,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
        return Path(top).resolve()
    except (OSError, subprocess.CalledProcessError):
        return Path(__file__).resolve().parents[5]


class Command(BaseCommand):
    help = (
        "Export legacy Submission tables to JSONL with a manifest, or verify an export."
    )

    def add_arguments(self, parser):
        parser.add_argument("action", choices=["export", "verify"])
        parser.add_argument("--output-dir", required=True)
        parser.add_argument("--allow-in-repo", action="store_true")

    def handle(self, *args, **options):
        out = Path(options["output_dir"]).resolve()
        if options["action"] == "export":
            root = _repo_root()
            if not options["allow_in_repo"] and (out == root or root in out.parents):
                raise CommandError(
                    f"Refusing output inside the repository ({root}); pass --allow-in-repo to override."
                )
            try:
                manifest = export_legacy_submissions(out)
            except FileExistsError as exc:
                raise CommandError(str(exc)) from exc
            for table, info in manifest["tables"].items():
                self.stdout.write(f"{table}: {info['rows']} rows")
            self.stdout.write(f"checksum: {manifest['checksum_sha256']}")
            return
        problems = verify_legacy_export(out)
        if problems:
            raise CommandError("Verification FAILED:\n" + "\n".join(problems))
        self.stdout.write(
            "Verification OK: manifest matches files and live row counts."
        )
