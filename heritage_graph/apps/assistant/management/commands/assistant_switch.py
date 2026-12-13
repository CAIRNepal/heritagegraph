from apps.assistant import guard
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Turn the AI assistant on or off immediately (no redeploy)."

    def add_arguments(self, parser):
        parser.add_argument(
            "state", choices=["on", "off", "anon-off", "anon-on", "status"]
        )
        parser.add_argument("--reason", default="", help="Shown to maintainers.")

    def handle(self, *args, state, reason, **options):
        current = guard.get_switch()
        if state == "status":
            self.stdout.write(
                f"enabled={current.enabled} anonymous={current.anonymous_enabled} "
                f"reason={current.reason!r} "
                f"spend_today_usd={guard.spend_today_usd():.2f}"
            )
            return
        if state in ("on", "off"):
            new = guard.set_switch(
                enabled=state == "on",
                reason=reason,
                anonymous_enabled=current.anonymous_enabled,
            )
        else:
            new = guard.set_switch(
                enabled=current.enabled,
                reason=reason,
                anonymous_enabled=state == "anon-on",
            )
        self.stdout.write(
            f"assistant enabled={new.enabled} anonymous={new.anonymous_enabled}"
        )
