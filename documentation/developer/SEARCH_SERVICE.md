# Search service

`apps/search` is the one place that decides what a query finds. The website, the assistant and the MCP server all call `apps/search/services.py`, so ranking, filters and the publication gate behave the same everywhere. Plan and decisions: [`specs/009-search-and-retrieval/README.md`](https://github.com/CAIRNepal/heritagegraph/blob/main/specs/009-search-and-retrieval/README.md).

## What it does

| Need | Function | Used by |
|---|---|---|
| Autocomplete | `services.suggest_matches(q, category, limit)` | `GET /api/v1/cidoc/public/suggest/` |
| Ranked search with facets | `services.search(q, ...)` | `GET /api/v1/search/` |
| Browse filters and facets | `services.filter_ids`, `services.facets_for` | `GET /api/v1/cidoc/public/records/?place=&type=&period=&facets=1` |
| Retrieval for AI | `services.retrieve(q, filters, k, mode)` | assistant (`build_graph_context`), MCP |
| Filter values | `services.vocabulary(facet, prefix)` | `GET /api/v1/search/vocabulary/`, MCP |

Typos, spelling variants, accents (`Pāṭan` finds `patan`), aliases (`alternate_names`, `aliases`), language labels and curated synonyms all match. Quotes and `-exclude` work in full search.

## The rule that matters

Index rows exist only for published records, and **every function re-checks each hit against `published_metadata_q()` before returning it**. `retrieve()` has no parameter that widens visibility. If you add a function here, gate it the same way and add a case to `apps/search/tests/test_services.py::PublicationGateTest`.

## Tables

| Table | Holds | Rebuilt from |
|---|---|---|
| `search_suggestion` | One row per name a record goes by | the catalog, plus `curated` rows editors add in Django admin (kept on rebuild) |
| `search_document` | One row per published record: title, aliases, body, place, type, year range, `search_vector` | the catalog |
| `search_chunk` | Passage text and its embedding | the catalog (semantic search only) |
| `search_query_log` | Query text (80 characters), channel, result count, clicked ref. No user, no IP. | n/a; `search_prune_logs` deletes rows older than 90 days |

Names are normalised in Python (`normalize.py`: case-fold, strip Latin accents, keep Devanagari) before they are stored and before they are queried. Dates become integer year ranges (`dates.py`, BCE negative) in the index only; the record keeps its display string.

## Keeping the index current

- A save, delete or status change of any catalog record updates its rows in `transaction.on_commit` (`signals.py`).
- `queryset.update(...)` and raw SQL bypass signals. Run `python manage.py search_reindex` after bulk edits. Until you do, the query-time gate still hides anything unpublished.
- The container entrypoint runs `search_reindex --missing` after `migrate`. It skips a kind that has any rows, so repair a half-indexed one with `search_reindex --kind <kind>`.
- Until the index exists, suggest, browse and the assistant fall back to plain substring matching, so a missing index degrades quality, not availability.

```bash
python manage.py search_reindex [--kind monument] [--dry-run]
python manage.py search_reindex --embeddings [--force]   # semantic search
python manage.py search_eval [--mode keyword|hybrid] [--golden path.json] [--baseline metrics.json]
python manage.py search_prune_logs [--days 90]
```

## Backends

`services.py` picks a backend from `connection.vendor`.

- **PostgreSQL** (production): `pg_trgm` for typos, weighted `tsvector` full-text (`simple` config) for ranking, GIN and `text_pattern_ops` indexes (migration `0002`).
- **SQLite** (development and the default CI job): substring matching and `difflib`. Same contract, simpler typo ranking.

`apps/search/tests/` runs on both. `test_postgres.py` is skipped on SQLite; the `search-postgres` job in `.github/workflows/backend-tests.yml` runs the whole app on `pgvector/pgvector:pg16`.

## Semantic search (optional)

Off by default. It needs `SEARCH_SEMANTIC_ENABLED=true`, `OPENROUTER_API_KEY`, PostgreSQL with the `vector` extension, then `search_reindex --embeddings`. Embeddings are computed through OpenRouter (`SEARCH_EMBEDDING_MODEL`, default `baai/bge-m3`, `SEARCH_EMBEDDING_DIMENSIONS`, default 1024) and re-computed only when a chunk's text or the model changes. `retrieve(mode="hybrid")` fuses keyword and vector results with reciprocal rank fusion and returns keyword results when semantic search is unavailable.

Migration `0001` creates the extension when the server provides it. Without it the embedding column is plain text and semantic search stays off; keyword search is unaffected.

## MCP server

`heritage_graph/mcp_server.py` exposes `search_catalog`, `get_record` and `lookup_vocabulary` (read-only, published records only, 60 calls a minute per tool, `limit` capped at 25). The functions live in `apps/search/mcp_tools.py` and are tested without the SDK.

```bash
pip install -r requirements-mcp.txt
DJANGO_ENV=development python mcp_server.py              # stdio
MCP_TRANSPORT=streamable-http python mcp_server.py       # behind a proxy
```

## Tests

```bash
cd heritage_graph
DJANGO_ENV=development python manage.py test apps.search
```

The golden set is `apps/search/fixtures/golden_queries.json`; `GoldenSetTest` fails when any query drops below its minimum rank.
