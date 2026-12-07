# Search suggestions (landing site)

The header search box on the landing site suggests records as you type.

## What was wrong

Each keystroke called the general browse endpoint (`/api/v1/cidoc/public/records/`). For every record kind (about six) it ran two `COUNT` queries plus a data query, built full cards, and searched **names, descriptions, notes and the whole `labels` JSON** with `icontains`. Results were sorted **alphabetically**, so typing "pashu" showed whatever came first in A-Z order, not the best match.

## What it does now

A dedicated endpoint, `GET /api/v1/cidoc/public/suggest/`:

| Param | Meaning |
|---|---|
| `q` | at least 2 characters (shorter returns `[]` with no database work) |
| `category` | optional: monuments, festivals, deities, persons, guthis, rituals |
| `limit` | default 6, max 10 |

- **Names only.** Matches `name` and the Nepali and English labels (`labels.ne`, `labels.en`), never descriptions, so results are things *called* that.
- **Ranked.** Exact name, then name starts with the query, then a word starts with it, then anywhere. Ties are alphabetical. In the database via a `CASE` expression, so only the best rows are fetched.
- **Cheap.** One small query per kind, no counts, no summaries in the response.
- **Cached.** Results are cached for 5 minutes in the Django cache (Redis in production), keyed by category, limit and the lower-cased query. The response also carries `Cache-Control` so the browser, the landing server and any CDN can reuse it.
- **Published only.** Uses the same visibility rule as the rest of the public catalog: drafts and restricted records never appear.

Landing site path: `SearchCombobox` -> `/api/suggest` (route handler) -> `apiRecordSource.search` -> `fetchCatalogSuggest` -> backend. The combobox already debounced input (200 ms) and cancelled stale requests.

## Files

- `heritage_graph/apps/cidoc_data/public_catalog.py` (`suggest`)
- `heritage_graph/apps/cidoc_data/public_catalog_views.py` (`public_suggest`), `urls.py`
- `heritage_graph_landing/src/lib/catalog-api.ts` (`fetchCatalogSuggest`), `api-record-source.ts`
- Tests: `apps/cidoc_data/test_public_suggest.py`, `heritage_graph_landing/src/lib/api-record-source.test.ts`

```
cd heritage_graph
DJANGO_ENV=development python manage.py test apps.cidoc_data.test_public_suggest
```

## Not done yet

- **Typo tolerance** ("pashupatinth"). On PostgreSQL, enable `pg_trgm`, add a trigram GIN index on `name`, and fall back to `TrigramSimilarity` when the prefix search returns fewer than `limit` rows.
- **Transliteration** (typing "pashupati" to find a Devanagari-only record) needs a transliteration table.
- An **index** on `lower(name)` for each kind helps prefix matches once the catalog is large; `icontains` cannot use it, `istartswith` can.
- The curator app's `⌘K` command menu and `components/contribute/entity-search.tsx` use their own search paths and were not changed.
