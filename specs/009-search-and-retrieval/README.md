# Search, autocomplete and retrieval: plan

- Status: implemented (phases 1 to 4 and the keyword half of 5); PostgreSQL paths verified by CI only, see "Implementation notes"
- Date: 2026-12-11
- Builds on: `specs/003-grounded-chatbot`, `specs/008-storytelling-assistant`
- Discord sign-off for phases 3 and 4 was given on 2026-12-11. See "Scope and sign-off".

## Goal

One search layer that serves every consumer of the catalog:

1. **Autocomplete** in the search boxes. Fast (p95 under 50 ms on the server), tolerant of typos and of romanization variants such as "Swayambhu", "Swoyambhu" and "Swayambhunath".
2. **Full search**: ranked results with facets (kind, place, type, period).
3. **Retrieval for AI**: the assistant (spec 003 and 008), a later RAG story mode and a read-only MCP server all call the same function, so ranking, filters and the publication gate behave the same everywhere.

The rule: all search logic lives in one Python module. Views, the assistant and the MCP server are thin wrappers around it.

## What exists today

| Piece | Where | How it searches |
|---|---|---|
| Public suggest | `GET /api/cidoc/public/suggest/`, `suggest()` in `apps/cidoc_data/public_catalog.py` | `icontains` on `name`, `labels__ne`, `labels__en` across the 7 `KINDS`. Ranks exact, prefix, word prefix, substring. Cached 300 s. Tested in `test_public_suggest.py`. |
| Public browse search | `search_q()` in `public_catalog.py`, used by `public_records` | `icontains` over `Kind.search` fields plus `labels` |
| Universal search | `GET /api/cidoc/search/`, `universal_search()` in `apps/cidoc_data/views.py` | `icontains` over a separate, hand-written model and field map (persons, locations, events, traditions, deities, guthis, ...) |
| Discovery feed | `apps/cidoc_data/discovery.py`, `DISCOVERY_TYPE_MAP` | `icontains`, published rows only |
| Assistant retrieval | `apps/assistant/services/retrieval.py`, `build_graph_context()` | Calls the discovery queryset: 2 rows per type, no ranking |
| Frontend consumers | `heritage_graph_ui/src/components/command-menu.tsx`, `contribute/entity-search.tsx`; `heritage_graph_landing/src/lib/catalog-api.ts`, `components/imdb/RecordSidebar.tsx` | Call the endpoints above |

Data that search can use and does not yet:

- Alternative names: `alternate_names` (comma-separated text), `aliases`, `curated_aliases` (JSON), `labels` (JSON by language).
- Wikidata QIDs from `qids_for()` and DBpedia links from `apps/graph/reconciliation/`. Their alternate labels are a cheap source of synonyms.
- Dates are EDTF strings (`construction_date`, validated by `validate_edtf`). They can be filtered only as text.

### Gaps

1. Three search paths with three field maps. A change in one does not reach the others, and the assistant sees a different ranking from the website.
2. No typo tolerance. "Pashupathinath" finds nothing.
3. No accent folding. A romanized name with diacritics ("Pāṭan") does not match "patan".
4. Alternative names are only partly searched, and Wikidata labels are not used at all.
5. `icontains` on descriptions does not scale and cannot rank. There are no facet counts.
6. The assistant gets 2 rows per type in model order, not the best matches.
7. **Development and backend CI run on SQLite** (`settings/development.py`, `.github/workflows/backend-tests.yml` with `DJANGO_ENV: development`). `pg_trgm`, `unaccent`, full-text search and pgvector cannot be tested there today.

## Decisions

### D1. A new `apps/search` app owns all search logic

```
apps/search/
  normalize.py      # normalize(text): casefold, strip accents, collapse spaces; keeps Devanagari intact
  models.py         # SearchSuggestion, SearchDocument, (phase 3) SearchChunk, SearchQueryLog
  backends/
    postgres.py     # pg_trgm + unaccent + tsvector
    fallback.py     # icontains + Python normalisation, for SQLite dev and tests
  services.py       # suggest(), search(), retrieve(), facets(); the only public API
  indexing.py       # build rows from a published record; called by signals and the rebuild command
  signals.py        # on_commit reindex of one record
  management/commands/search_reindex.py
```

`services.py` picks the backend from the database vendor (`connection.vendor`). Consumers never import a backend.

### D2. The publication gate is applied inside the service, first

Every query starts from `published(kind)` / `published_metadata_q()`. There is no owner or staff widening in `retrieve()`, because its callers include anonymous visitors, the LLM and MCP clients. The signed-in search (dashboard, contribute) may widen through `apply_cidoc_retrieve_visibility`, but only through an explicit `viewer=` argument that `retrieve()` does not accept.

Index rows are written only for published records, and removed when a record leaves the published state. The gate is still re-applied at query time, so a stale index row can never leak a record.

### D3. A suggestions table for autocomplete

`SearchSuggestion` holds one row per name a record goes by: `name`, each alias, each `alternate_names` entry, each `labels` value, curated aliases and Wikidata alternate labels.

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | |
| `label` | text | as displayed, "Swayambhunath" |
| `normalized` | text | `normalize(label)` |
| `kind` | text | a `Kind.key`: structure, monument, festival, deity, person, guthi, ritual |
| `content_type`, `object_id` | FK, UUID | the target record |
| `lang` | varchar(8) | `en`, `ne`, `new`, ... |
| `source` | text | `name`, `alias`, `label`, `wikidata`, `curated` |
| `is_primary` | bool | true for the record's main name |
| `weight` | int | curator boost plus popularity (phase 5) |
| `created_at`, `updated_at` | datetime | |

Indexes (Postgres): `normalized text_pattern_ops` for prefix, GIN `gin_trgm_ops` for fuzzy. `db_table = "search_suggestion"`.

Query order: exact match, then prefix, then word prefix, then trigram similarity above a threshold (start at 0.3, tune with the golden set). Ties break on `is_primary`, then `weight`. Results collapse to one row per record and show the matched alias ("Swoyambhu, also Swayambhunath").

Labels in every registry language (Nepali and Turkish included) are searchable. Per-language normalisation is planned in `guides/multilingual-and-multimodal-plan.md` (ADR 0003). The Nepali interface translation stays paused.

### D4. A search document per record for full search

`SearchDocument` holds one row per published record: `kind`, target, `title`, `body`, `place`, `type`, `year_start`, `year_end`, `facets` (JSON), and a `search_vector`.

- Weights: A for name and aliases, B for place and type, C for description, note and biography.
- Use the `simple` config with `unaccent` for names and places, since stemming damages proper nouns. Use `english` only for description text.
- `websearch_to_tsquery` so visitors can use quotes and `-exclude`.
- Combine with trigram on the title so a misspelt name still ranks.
- Highlight with `SearchHeadline`.

Search documents (not the CIDOC models) carry the index, so this needs no change to the ontology or the generated models.

### D5. Dates become numeric year ranges in the index only

`indexing.py` parses the EDTF string into `year_start` and `year_end` (integers, BCE negative, `1500?` and `15XX` widen the range). The display string stays as it is in the record. Period filtering is then a range overlap query. Records with no parsable date have null years and are excluded only when a period filter is set.

### D6. Facets

Counts grouped by `kind`, `place`, `type` and a fixed list of period buckets, filtered by the current query. Popular unfiltered combinations are cached in Redis for 60 s. Picking a facet from the autocomplete ("Lalitpur", a place) applies a filter instead of running a text search.

### D7. One `retrieve()` for AI consumers

```python
@dataclass(frozen=True)
class Hit:
    ref: str          # public id, as public_id() returns it
    kind: str
    title: str
    snippet: str
    url: str          # public page, used as the citation
    facets: dict      # place, type, period, licence
    score: float

def retrieve(query: str, *, filters: dict | None = None, k: int = 10,
             mode: Literal["keyword", "hybrid"] = "keyword") -> list[Hit]: ...
```

- Phase 1 and 2: `mode="keyword"` only.
- Phase 3: `hybrid` merges keyword and vector results with reciprocal rank fusion (c = 60).
- `build_graph_context()` in the assistant is rewritten on top of `retrieve()`. Its return shape stays the same, so spec 008's grounding and source cards are unchanged.
- `Hit` is the one schema for search results. The REST serializer, the assistant and MCP all return it.

### D8. Next.js

- Reuse `command-menu.tsx` and `components/ui/command.tsx` (cmdk), which already follow the combobox pattern. Results grouped by kind, labels from `en.json`.
- Debounce 150 ms, cancel the previous request with `AbortController`, minimum 2 characters (matching `SUGGEST_MIN_CHARS`).
- Search state lives in the URL (`?q=&kind=&place=&from=&to=`) and the public results page renders on the server.
- No new colours, fonts or components outside the existing tokens and shadcn primitives.

### D9. Keep the existing endpoints and response shapes

`/api/cidoc/public/suggest/`, `/api/cidoc/search/` and `public_records` keep their URLs and response shapes; they switch to `apps/search/services.py` internally. New fields (`matched_label`, `facets`) are additive. The landing site and the dashboard need no changes to keep working.

### D10. Oxigraph is not the search engine

Oxigraph stays the RDF projection and SPARQL endpoint. Search reads Postgres, which is the source of truth. A dedicated engine (Meilisearch, Typesense, OpenSearch) is out of scope until the logs show Postgres is not enough (see "Later").

## Phases

### Phase 1: keyword search service (no visible change)

1. Create `apps/search`, add it to `INSTALLED_APPS`, models and migrations.
2. Migration with `TrigramExtension()` and `UnaccentExtension()`, and an `IMMUTABLE` wrapper `f_unaccent(text)`. Each runs only when `connection.vendor == "postgresql"`, so SQLite migrations still pass.
3. `normalize.py`, `indexing.py` (including the EDTF to year range parser), both backends, `services.py`.
4. `post_save` and `post_delete` receivers that reindex one record in `transaction.on_commit`; a Celery task for large rebuilds.
5. `manage.py search_reindex [--kind KIND] [--dry-run]`.
6. Postgres CI job (see testing plan).

Done when: the service passes the golden set on Postgres, the fallback passes the shared contract tests on SQLite, and no endpoint has changed yet.

### Phase 2: switch consumers

1. `public_catalog.suggest()` and `search_q()` call the service. `universal_search()` calls it with the signed-in visibility.
2. `build_graph_context()` calls `retrieve()`.
3. Facets and URL state on the public results page, and grouped results in the command menu.
4. `SearchQueryLog`: query (normalized, truncated to 80 characters), channel (`web`, `assistant`, `mcp`), result count, clicked ref. No user id for anonymous calls, no IP, no full prompts. Retention 90 days.
5. Django admin for curated aliases and boosts on `SearchSuggestion`.
6. Zero-result response carries "did you mean" suggestions from trigram similarity.

### Phase 3: semantic retrieval (needs Discord sign-off)

1. Postgres image changes from `postgres:16-alpine` to an image with pgvector, in every compose file.
2. `SearchChunk`: target, `field`, `lang`, `text`, `embedding`, `model_name`, `content_hash`, HNSW cosine index. One chunk is a metadata card ("Name: ... Kind: ... Place: ... Built: ...") and the rest are description chunks.
3. Embeddings computed in a Celery task, skipped when `content_hash` has not changed. Model must be multilingual. The provider choice (hosted through OpenRouter or a self-hosted model) is the open question for Discord.
4. `retrieve(mode="hybrid")` with reciprocal rank fusion. The website keeps `keyword` until the evaluation shows hybrid is better.
5. `manage.py search_reindex --embeddings [--model NAME]`.

### Phase 4: MCP server (needs Discord sign-off)

A separate read-only process that imports Django and exposes three tools: `search_catalog(query, kind, place, from_year, to_year, limit)`, `get_record(ref)`, `lookup_vocabulary(kind, prefix)`. Each tool calls `apps/search/services.py` and `public_catalog.record()`, so it sees only published data. Anonymous, rate-limited by the same Redis throttles as the assistant, `limit` capped at 25. Stdio for local use; streamable HTTP behind Traefik only after sign-off.

### Phase 5: evaluation and tuning

Weights from click logs, a reranker over the top 50 if the golden set shows a gain, query-to-filter extraction for the assistant ("Newar festivals in Bhaktapur" becomes `kind=festival, place=Bhaktapur`).

## Scope and sign-off

| Change | Group under `CLAUDE.md` |
|---|---|
| `apps/search`, new models, `pg_trgm` and `unaccent`, reindex command, Postgres CI job | Allowed: a feature using existing patterns |
| Switching the existing endpoints to the service with the same response shapes | Allowed: no API break |
| Facets and grouped autocomplete with existing components and tokens | Allowed: a page section using existing patterns |
| Postgres image with pgvector, an embedding provider | Discord first: core infrastructure |
| A public MCP endpoint | Discord first: a new public API surface |
| A dedicated search engine | Discord first: a core technology |

## Testing plan

### T0. Test infrastructure

- **Postgres CI job.** Add a second job to `backend-tests.yml` with a `postgres:16` service (pgvector image from phase 3) that runs `python manage.py test apps.search apps.cidoc_data.test_public_suggest apps.assistant` against Postgres. Keep the existing SQLite job unchanged. Postgres-only tests carry `@skipUnless(connection.vendor == "postgresql", ...)`, so the SQLite job skips them and reports them as skipped.
- **Fixture corpus** `apps/search/fixtures/search_corpus.json`: about 60 published records across the 7 kinds, plus pending, rejected and restricted records that must never appear. It includes romanization variants, Devanagari labels, diacritics, EDTF dates of each shape, and duplicate names across kinds.
- **Golden set** `apps/search/fixtures/golden_queries.yaml`: 50 queries written with curators, each with expected refs and the minimum acceptable rank. The first draft covers the cases below; curators review it before phase 2 ships.

### T1. Unit tests (both databases)

| Area | Cases |
|---|---|
| `normalize()` | case folding; accent stripping ("Pāṭan" to "patan"); Devanagari unchanged; whitespace collapse; empty and over-long input; idempotent |
| EDTF to years | `1637`, `1637-05`, `1637?`, `~1637`, `16XX`, `1600/1650`, `-0250`, unknown, empty, invalid; start never above end |
| `indexing.py` | a record yields one suggestion per distinct name, alias, label and curated alias; duplicates collapse; blank aliases skipped; comma-separated `alternate_names` split and trimmed |
| `rrf_merge()` | order with one list, two lists, overlapping and disjoint lists, ties, empty input, `k` larger than the input |

### T2. Service contract tests (both backends)

One test class, run once per backend, so the SQLite fallback and Postgres agree on everything except fuzzy ranking.

- Exact before prefix before word prefix before substring (the cases in `test_public_suggest.py` move here).
- Alias match returns the record once, with `matched_label`.
- Category and kind filters; limit and its cap; short query returns nothing without a database query.
- Period filter: overlap at both edges, open ranges, null-year records excluded only when a period is set.
- Facet counts equal the counts of the filtered result set.
- Cache: a second identical query does no database work; reindexing a record invalidates its cached suggestions.

### T3. Postgres-only tests

- Typos: "Pashupathinath", "Swoyambu", "Bhaktpur" find the right record in the top 3.
- Accent folding through `f_unaccent` in the index.
- Devanagari trigram matching of an existing label returns the record (confirms `pg_trgm` handles the script under the database locale).
- `websearch_to_tsquery`: quoted phrase, `-exclude`, `or`.
- Weighting: a name match outranks a description-only match.
- `SearchHeadline` wraps the match and escapes HTML in record text.
- `EXPLAIN` shows the trigram and prefix indexes in use (asserted on the plan text, on the fixture corpus padded to 5,000 rows).

### T4. Access and publication (the most important group)

- Every service function and every endpoint returns nothing from pending, rejected, draft or restricted records, for anonymous callers, the assistant and the MCP tools.
- A record that is unpublished after indexing disappears from results at once, before the reindex signal runs (query-time gate), and its index rows are removed after commit.
- `retrieve()` has no parameter that widens visibility; a test asserts its signature.
- Signed-in search: the owner sees their own pending record in `universal_search`, another user does not, staff do.
- New routes are added to `test_access_layer.py` or `ROUTE_COVERAGE`, as `CLAUDE.md` requires, with an anonymous and a forbidden case each.

### T5. Indexing lifecycle

- Create, edit (name, alias, description), publish, unpublish and delete each update the index after commit, and nothing changes when the transaction rolls back.
- `search_reindex --dry-run` writes nothing; a full rebuild gives the same rows as incremental indexing (compare row sets).
- Phase 3: an unchanged `content_hash` makes no embedding call (mocked provider); a model change re-embeds every chunk; a provider error leaves keyword search working and logs no record text.

### T6. API regression

- `public/suggest/`, `search/` and `public_records` return the same keys as before for the existing fixtures (snapshot of the key sets, not the values).
- `heritage_graph_ui/src/lib/__tests__/fixtures/backend-routes.json` still matches.
- Bad input: over-long `q`, unknown `kind`, non-numeric years, `limit` out of range all give a 400, never a 500.

### T7. Assistant and MCP

- `build_graph_context()` returns the same `(text, sources)` shape, sources come from `retrieve()`, and their order follows the ranking.
- Every source in an assistant answer resolves to a published public page.
- Prompt-injection text inside a record description reaches the model only as quoted source text (reuse the spec 008 guard tests).
- MCP (phase 4): each tool's schema; `limit` capped; unpublished refs return "not found", the same as missing ones; throttling applies.

### T8. Frontend (Vitest and Playwright)

- Vitest: the debounce sends one request for fast typing; an older response never overwrites a newer one (abort); grouping by kind; URL state round-trip; facet chips add and remove parameters.
- Accessibility: arrow keys, Enter, Escape and Home/End in the combobox; `aria-activedescendant` follows the highlight; the results count is announced in a live region; axe reports no violations on the results page.
- Playwright (`tests/webapp-testing/`): type a misspelt name, pick a suggestion, land on the record; apply a place facet and share the URL; zero-result page shows suggestions.
- `npx tsc --noEmit`, `npx eslint src`, `npm test` and `npm run check:locales` pass. New strings go in `en.json` only; the missing `ne.json` keys are expected and noted in the pull request.

### T9. Relevance evaluation

`manage.py search_eval [--mode keyword|hybrid]` runs the golden set and prints recall@5, MRR@10 and nDCG@10, and lists each query that fell below its minimum rank.

- Baseline: run it against today's `icontains` path before phase 1, so the gain is measured, not assumed.
- Gates: phase 2 ships only if recall@5 and MRR@10 are at least the baseline on every golden query category. Hybrid replaces keyword on the website only if nDCG@10 improves and no exact-name query loses rank.
- The Postgres CI job runs it and fails on a drop of more than 0.02 in any metric against the committed result file.

### T10. Performance

- Locust or a management-command benchmark on the fixture corpus padded to 50,000 suggestions: suggest p95 under 50 ms and full search p95 under 300 ms on the server, cold and warm cache.
- Query count per request is bounded and does not grow with the number of results (extends the existing `test_query_count_is_bounded_not_per_result`).
- Reindexing one record takes one transaction and a bounded number of queries.

### T11. Manual checks before each phase ships

- Ten queries from curators, including misspellings they have seen, checked on staging.
- Keyboard-only and screen reader (NVDA) pass of the search box and results page.
- Logs show no tokens, no IPs and no prompt text.

## Open questions

1. Which embedding model and provider (phase 3)? Multilingual coverage of Nepali and Newar romanizations decides it, so test candidates on the golden set first.
2. Should Wikidata alternate labels be imported once by command, or refreshed on reconciliation in `apps/graph/reconciliation/`?
3. Do the legacy models in `universal_search` (`Location`, `Event`, `Tradition`) get search documents, or does that endpoint narrow to the 7 public `KINDS`?
4. Who owns the golden set, and how often is it reviewed?
5. Should development move to Postgres (docker compose already runs it), so that local search matches production?

## Later, only if the logs show the need

| Signal | Next step |
|---|---|
| Over about a million records, or slow facets | Meilisearch or Typesense, synced from Postgres by the same `indexing.py` |
| BM25 ranking without leaving Postgres | ParadeDB `pg_search` |
| Answers weak despite good recall | Cross-encoder reranker inside `retrieve()` |

Postgres stays the source of truth in every case.

## Implementation notes

Where the build differs from the plan above. The code and `documentation/developer/SEARCH_SERVICE.md` are the reference.

| Plan | Built | Why |
|---|---|---|
| `unaccent` extension and `f_unaccent()` | Accent stripping in Python (`normalize.py`), same function at index and query time | One code path on both databases, no extension to install, Devanagari kept intact |
| `SearchHeadline` highlighting | Plain snippet around the first matching term (`make_snippet`) | Works on SQLite too; markup in snippets would need escaping on every consumer |
| `content_type` on suggestions | `kind` plus `object_id` | The kind key already names the model |
| `pgvector` Python package, `HnswIndex` in the model | Raw SQL for `<=>`, a custom field, HNSW created in migration `0002` | No new runtime dependency; the column degrades to text when the extension is missing |
| Switch every compose file to a pgvector image | Not done | `postgres:16-alpine` to a Debian-based image changes the C library and can invalidate text indexes on an existing data volume. The maintainers need to plan that move; see "Open for maintainers" |
| `fixtures/search_corpus.json` | `tests/corpus.py` | Easier to review and keeps the access cases next to the data |
| Locust benchmark (T10) | Query-count tests only | No load tool is in the repo; measure p95 on staging with the real catalog |
| Playwright and axe (T8) | Vitest on the new client, parameter and suggestion code | The combobox itself was not changed; its existing ARIA tests still pass |
| `universal_search` legacy models | Catalog kinds gain index matches; Location, Event and Tradition stay substring-only | They have no search documents; answers open question 3 |

## Open for maintainers

1. **pgvector in production.** Semantic search stays off until the Postgres image provides the `vector` extension. The CI job already uses `pgvector/pgvector:pg16`. Moving the compose files needs a dump and restore (or a locale check) rather than an image swap.
2. **First run on PostgreSQL.** The PostgreSQL backend, the trigram and full-text queries and the `test_postgres.py` cases were written and compiled to SQL but not executed against a server on the machine that built them. Treat the `search-postgres` CI job as the first real run.
3. **Golden set review.** `golden_queries.json` covers the fixture corpus. Curators still need to write the 50 real queries and set a baseline with `search_eval` against production data before and after the switch.
4. **Embedding model.** `baai/bge-m3` is the default. Test candidates on the real golden set before enabling it.
