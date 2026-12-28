from apps.cidoc_data import public_catalog as cat
from apps.search import indexing
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Rebuild the search index from the published catalog."

    def add_arguments(self, parser):
        parser.add_argument(
            "--kind", action="append", help="A kind key; repeatable. Default all."
        )
        parser.add_argument(
            "--dry-run", action="store_true", help="Report, write nothing."
        )
        parser.add_argument(
            "--if-empty",
            action="store_true",
            help="Do nothing when the index already has rows (for container start).",
        )
        parser.add_argument(
            "--missing",
            action="store_true",
            help="Only kinds with published records and no rows (for container start).",
        )
        parser.add_argument(
            "--embeddings",
            action="store_true",
            help="Also (re)compute embeddings for semantic search.",
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help="With --embeddings: re-embed unchanged chunks.",
        )

    def handle(self, *args, **opts):
        if opts["if_empty"]:
            from apps.search.models import SearchSuggestion

            if SearchSuggestion.objects.exists():
                self.stdout.write("search index already built; skipping")
                return
        kinds = opts["kind"]
        for k in kinds or []:
            if k not in cat.KIND_BY_KEY:
                raise CommandError(
                    f"Unknown kind '{k}'. Known: {', '.join(cat.KIND_BY_KEY)}"
                )
        if opts["missing"]:
            from apps.search.models import SearchDocument

            indexed = set(SearchDocument.objects.values_list("kind", flat=True))
            kinds = [
                kind.key
                for kind in cat.KINDS
                if kind.key not in indexed
                and (not kinds or kind.key in kinds)
                and cat.published(kind).exists()
            ]
            if not kinds:
                self.stdout.write("search index has every kind; skipping")
                return
        report = indexing.reindex(kinds, dry_run=opts["dry_run"])
        verb = "would index" if opts["dry_run"] else "indexed"
        for key, row in report.items():
            self.stdout.write(
                f"{key}: {verb} {row['indexed']}, removed {row['removed']}"
            )
        if opts["embeddings"]:
            from apps.search import semantic

            if opts["dry_run"]:
                self.stdout.write("embeddings: skipped in dry run")
            elif not semantic.available():
                raise CommandError(
                    "Semantic search is not available: set SEARCH_SEMANTIC_ENABLED, "
                    "OPENROUTER_API_KEY and use PostgreSQL with pgvector."
                )
            else:
                stats = semantic.index_embeddings(kinds, force=opts["force"])
                self.stdout.write(f"embeddings: {stats}")
