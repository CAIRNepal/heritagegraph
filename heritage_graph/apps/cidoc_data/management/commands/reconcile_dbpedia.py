"""Link published records to DBpedia and fill their empty image and label fields.

    python manage.py reconcile_dbpedia                    # dry run: report only
    python manage.py reconcile_dbpedia --apply            # write, then rdf_rebuild
    python manage.py reconcile_dbpedia --kind structure --limit 50
    python manage.py reconcile_dbpedia --candidates hg-structure-761

Only records that already have a Wikidata item are matched, through DBpedia's
``owl:sameAs``; that match is exact. ``--candidates`` prints fuzzy name matches
for one record so a curator can confirm one; it never writes.
"""

from __future__ import annotations

from apps.cidoc_data.dbpedia_enrichment import reconcile_published
from apps.cidoc_data.public_catalog import KIND_BY_KEY, resolve
from apps.graph.reconciliation.dbpedia import DbpediaClient, DbpediaUnavailable
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.test import override_settings


class Command(BaseCommand):
    help = "Link published records that have a Wikidata item to DBpedia."

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply", action="store_true", help="Write. Without it nothing changes."
        )
        parser.add_argument(
            "--kind",
            action="append",
            choices=sorted(KIND_BY_KEY),
            help="Only this kind (repeatable).",
        )
        parser.add_argument(
            "--limit", type=int, default=None, help="At most this many records per run."
        )
        parser.add_argument(
            "--no-rebuild", action="store_true", help="Skip rdf_rebuild after --apply."
        )
        parser.add_argument(
            "--candidates",
            metavar="REF",
            help="Print fuzzy DBpedia candidates for one record, hg-<kind>-<pk>.",
        )

    def handle(self, *args, **options):
        client = DbpediaClient()
        if options["candidates"]:
            return self._candidates(client, options["candidates"])

        dry_run = not options["apply"]
        try:
            # A single rebuild afterwards is the same result as projecting every
            # row on save, in a fraction of the time (see import_wikidata_heritage).
            with override_settings(RDF_SYNC_ENABLED=False):
                report = reconcile_published(
                    client,
                    kinds=options["kind"],
                    limit=options["limit"],
                    dry_run=dry_run,
                )
        except DbpediaUnavailable as exc:
            raise CommandError(
                f"DBpedia or Commons is unavailable, nothing was written: {exc}"
            ) from exc

        self.stdout.write(
            self.style.MIGRATE_HEADING(
                "DBpedia reconciliation" + (" (dry run)" if dry_run else "")
            )
        )
        for key, n in sorted(report.counts.items()):
            self.stdout.write(f"  {key:<42} {n}")
        for o in report.outcomes:
            if o.linked:
                filled = ", ".join(o.filled) or "link only"
                verb = "would link" if dry_run else "linked"
                self.stdout.write(f"  {verb:<10} {o.ref}  {o.resource}  [{filled}]")
        if dry_run:
            self.stdout.write("Dry run: nothing was written. Re-run with --apply.")
        elif report.counts.get("linked") and not options["no_rebuild"]:
            call_command("rdf_rebuild", purge_imports=True)

    def _candidates(self, client: DbpediaClient, ref: str) -> None:
        found = resolve(ref)
        if found is None:
            raise CommandError(f"No published record {ref!r}.")
        kind, obj = found
        try:
            candidates = client.search(getattr(obj, "name", "") or "")
        except DbpediaUnavailable as exc:
            raise CommandError(f"DBpedia is unavailable: {exc}") from exc
        self.stdout.write(f"{ref}  {getattr(obj, 'name', '')}")
        if not candidates:
            self.stdout.write("  no candidates")
        for c in candidates:
            self.stdout.write(f"  {c['score']:.2f}  {c['iri']}  {c['label']}")
        self.stdout.write(
            "Confirm one through POST /api/v1/cidoc/dbpedia/link/ (curator only)."
        )
