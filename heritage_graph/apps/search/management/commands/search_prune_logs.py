from datetime import timedelta

from apps.search.models import SearchQueryLog
from django.core.management.base import BaseCommand
from django.utils import timezone


class Command(BaseCommand):
    help = "Delete search query logs older than --days (default 90)."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=90)

    def handle(self, *args, **opts):
        cutoff = timezone.now() - timedelta(days=opts["days"])
        deleted, _ = SearchQueryLog.objects.filter(created_at__lt=cutoff).delete()
        self.stdout.write(f"deleted {deleted} log rows older than {opts['days']} days")
