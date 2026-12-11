from django.db import migrations

# Indexes that only exist on PostgreSQL. SQLite has no operator classes, GIN or
# HNSW, so each statement runs only when the connection is PostgreSQL.
POSTGRES_ONLY = [
    # Prefix matching for autocomplete under a non-C collation.
    "CREATE INDEX IF NOT EXISTS search_sugg_prefix ON search_suggestion (normalized text_pattern_ops)",
    # Typo tolerance: the % operator and LIKE '%x%' use this.
    "CREATE INDEX IF NOT EXISTS search_sugg_trgm ON search_suggestion USING gin (normalized gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS search_doc_title_trgm ON search_document USING gin (title_norm gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS search_doc_title_prefix ON search_document (title_norm text_pattern_ops)",
    "CREATE INDEX IF NOT EXISTS search_doc_vector ON search_document USING gin (search_vector)",
]


def create_indexes(apps, schema_editor):
    connection = schema_editor.connection
    if connection.vendor != "postgresql":
        return
    with connection.cursor() as cur:
        for sql in POSTGRES_ONLY:
            cur.execute(sql)
        # HNSW needs pgvector, which is optional.
        cur.execute("SELECT 1 FROM pg_extension WHERE extname = 'vector'")
        if cur.fetchone():
            cur.execute(
                "CREATE INDEX IF NOT EXISTS search_chunk_hnsw ON search_chunk "
                "USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)"
            )


def drop_indexes(apps, schema_editor):
    connection = schema_editor.connection
    if connection.vendor != "postgresql":
        return
    with connection.cursor() as cur:
        for name in (
            "search_sugg_prefix",
            "search_sugg_trgm",
            "search_doc_title_trgm",
            "search_doc_title_prefix",
            "search_doc_vector",
            "search_chunk_hnsw",
        ):
            cur.execute(f"DROP INDEX IF EXISTS {name}")


class Migration(migrations.Migration):
    dependencies = [("search", "0001_initial")]
    operations = [migrations.RunPython(create_indexes, drop_indexes)]
