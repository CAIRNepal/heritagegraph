"""Delete stored bundle files for old withdrawn projects (records are kept)."""

from datetime import timedelta

from apps.heritage_data.bundle_storage import bundle_storage
from apps.heritage_data.models import ContributionBundle, Project
from django.conf import settings
from django.core.management.base import BaseCommand
from django.utils import timezone


class Command(BaseCommand):
    help = (
        "Delete stored contribution bundle files for projects that were withdrawn "
        "more than CONTRIBUTION_BUNDLE_RETENTION_DAYS ago. Dry run unless --apply."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply", action="store_true", help="Actually delete files."
        )
        parser.add_argument("--days", type=int, help="Override the retention window.")

    def handle(self, *args, **opts):
        days = opts["days"]
        if days is None:
            days = getattr(settings, "CONTRIBUTION_BUNDLE_RETENTION_DAYS", 90)
        cutoff = timezone.now() - timedelta(days=days)
        qs = ContributionBundle.objects.filter(
            project__state=Project.STATE_WITHDRAWN,
            project__updated_at__lt=cutoff,
            files_purged_at__isnull=True,
        ).exclude(archive_path="")
        storage = bundle_storage()
        count = 0
        for cb in qs:
            count += 1
            verb = "Deleting" if opts["apply"] else "Would delete"
            self.stdout.write(f"{verb} {cb.archive_path} (bundle {cb.bundle_id})")
            if opts["apply"]:
                storage.delete(cb.archive_path)
                cb.archive_path = ""
                cb.files_purged_at = timezone.now()
                cb.save(update_fields=["archive_path", "files_purged_at", "updated_at"])
        suffix = "" if opts["apply"] else " (dry run; pass --apply to delete)"
        self.stdout.write(f"{count} bundle(s) matched{suffix}.")
