"""Move gallery files from the public MEDIA_ROOT into private gallery storage."""

from apps.heritage_data.gallery_media import move_legacy_gallery_files
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = (
        "Move heritage_data.Media files still under the public MEDIA_ROOT into "
        "GALLERY_MEDIA_PRIVATE_ROOT. Idempotent; run once per deployment."
    )

    def handle(self, *args, **options):
        moved = move_legacy_gallery_files()
        self.stdout.write(
            self.style.SUCCESS(f"Moved {moved} gallery file(s) to private storage.")
        )
