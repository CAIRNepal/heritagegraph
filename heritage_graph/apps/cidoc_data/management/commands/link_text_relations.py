"""``manage.py link_text_relations``: links from columns that name a record."""

import json

from apps.cidoc_data.text_relations import link_text_relations
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = (
        "Link records named in text columns: exact identifiers become cited "
        "assertions, name matches become submitted relationship proposals for a "
        "moderator. Writes nothing without --apply."
    )

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Write the changes.")
        parser.add_argument(
            "--author",
            help="Username that owns the name-match proposals. It cannot approve them.",
        )
        parser.add_argument("--json", action="store_true", help="Print as JSON.")
        parser.add_argument(
            "--samples", type=int, default=10, help="How many changes to list."
        )

    def handle(self, *args, **options):
        author = None
        if options["author"]:
            author = get_user_model().objects.filter(username=options["author"]).first()
            if author is None:
                raise CommandError(f"No user named {options['author']!r}.")
        result = link_text_relations(
            apply=options["apply"], author=author, sample_size=options["samples"]
        )
        data = {"applied": options["apply"], **result}
        if options["json"]:
            self.stdout.write(json.dumps(data, indent=2, ensure_ascii=False))
            return
        self.stdout.write(
            "Applied." if options["apply"] else "Dry run: nothing was written."
        )
        for key, n in data["counts"].items():
            self.stdout.write(f"  {key:<40} {n:>7}")
        for sample in data["samples"]:
            self.stdout.write(f"  [{sample['kind']}] {sample['note']}")
