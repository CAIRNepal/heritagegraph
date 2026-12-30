# Public landing site: data, deployment and gotchas

The landing site (`heritage_graph_landing`, Next.js 15) is the public, read-only face of HeritageGraph. Every record, image and connection on it is read from the backend's public catalog API. There is no bundled or sample data; if the backend has no published records, the site shows empty states, not invented content.

## How data flows

```
Browser ──► Landing (Next.js server) ──► Backend  /api/v1/cidoc/public/records/…
   │              │  cached 5 min (Next data cache)        │ published records only
   │              └─ /api/suggest, /api/cards              └─ Postgres + ontology
   └─ never calls the backend for catalog data (no CORS needed for it)
```

- **Pages** (`/`, `/heritage/<id>`, `/explore`) are rendered on the server. Backend reads are cached for `CATALOG_REVALIDATE_SECONDS` (default 300). To drop it at once, see [Urgent takedown](DOKPLOY.md#urgent-takedown).
- **Sitemap** (`/sitemap.xml`) lists every record from `GET /cidoc/public/record-ids/`, following its cursor. Above 50,000 addresses it is an index of `/sitemaps/<n>.xml` parts. A backend without that endpoint gives the first 600 records of each category (`src/lib/sitemap.ts`).
- **Search suggestions and "recently viewed"** are fetched by the browser from the landing site's own route handlers (`/api/suggest`, `/api/cards`), which call the backend. The browser never needs the backend URL for these.
- **The chat widget** is the one exception: it calls the assistant API directly from the browser, so `NEXT_PUBLIC_API_URL` must be reachable by visitors and the backend's `CORS_ALLOWED_ORIGINS` must include the landing origin.

## Record URLs

`/heritage/<id>`, where `<id>` is:

| Form | Example | When |
| --- | --- | --- |
| Wikidata QID | `/heritage/Q380384` | The record is linked to a Wikidata item (`LodExternalIdentity`). This is the canonical form. |
| Local reference | `/heritage/hg-structure-12` | A published record with no Wikidata item. Format `hg-<kind>-<pk>`; kinds: `structure`, `monument`, `festival`, `deity`, `person`, `guthi`, `ritual`. |

- A local reference for a record that *does* have a QID answers with a **308 redirect** to the QID URL, so each record has one URL.
- `/view/<category>/<pk>` (the old route) redirects to the record, so older links keep working.
- **Old name slugs (`/heritage/pashupatinath-temple`) return 404.** They were never stored, so they cannot be mapped. Add redirects at the proxy if any were published externally.
- A local reference changes if a Wikidata link is added later (it then redirects), and is not stable if the underlying row is deleted. Link a record to Wikidata to make its URL permanent.

## Backend API contract

Defined in `heritage_graph/apps/cidoc_data/public_catalog.py` and `public_catalog_views.py`; contract tests in `test_public_catalog.py`; listed in `/schema/public/`.

- `GET /api/v1/cidoc/public/records/?category=&q=&has_image=&country=&sort=name|recent&page=&page_size=` returns cards, `total`, `total_pages`, `counts` per category and `countries` (published records per ISO 3166-1 alpha-2 code, ignoring the `country` filter itself) for the current query. `country_categories` splits the same totals by category (`{"NP": {"monuments": 120}}`). Every card carries its `country`; an invalid `country` is a 400. The home page's "Heritage by country" ledger reads both and links each number to `/explore?country=<code>[&category=<slug>]`; Explore lists country, period, type and place filters beside the results, and record pages print the place with its country (the Kathmandu distance and Nepal locator map appear only for points inside Nepal). `sort=name` lists names that do not start with a letter (unnamed records, numbers, quotes) last. `facets=1` adds place, type and period counts, limited to `country` when it is given. `page_size` max 60, and `page × page_size` is capped at 600 (400 beyond that).
- The same endpoint takes `deity=`, `tradition=`, `festival=` and `within=` (record references; `within` includes places inside the place), echoed with names as `applied`; a reference that names no published record of that kind is a 400. `facets=1` also returns `related` (counts per record for those four filters) and `type_tree` (structure classes, a parent counting its children; `type=<class>` matches the class and everything under it). `map=1`, optionally with `bbox=west,south,east,north`, returns `map`: clustered points from records' own coordinates, with a count of records not shown (no coordinates, or care labels). `/explore?view=map` draws them on the site's own Nepal and Türkiye outlines, with no tile service; when results lie in both, it opens on the country with more of them and links to the other. Every facet is counted without its own filter. Anonymous requests with `facets` or `map` are limited to `THROTTLE_CATALOG_FACETS` (default 60/min per IP). The limit applies only when `LANDING_SERVER_KEY` is set, so set it on the landing server and the backend; without it the backend logs a warning at startup and applies no facet limit. The site asks for facets only on Explore and for the shortcut on record pages, and on a 429 shows the list without filters or map.
- `GET /api/v1/cidoc/public/records/<ref>/` returns one record: facts, labels (incl. Nepali), credited images, relations, sources, ontology class and external identifiers. 404 for unknown, unpublished or non-public records. A relation with an accepted claim that states a confidence or a registered source also carries `evidence` (`confidence`, and `source` with `name`, `citation`, `url`, `removed`); nothing about who made or reviewed the claim is returned. A source whose `access_tier` is not `public` is never named (`source` is null), and only http(s) addresses are returned. Outgoing dedications, invocations and traditions also carry `target_linked` (public records holding the same relation to that target), and `relation_groups` count `monuments` and give the weakest `confidence` and `monument_confidence` among what they count.
- `GET /api/v1/cidoc/public/records/<ref>/related/` returns up to six records that share a deity, festival, place or tradition with this one, each a card with `because` (`kind`, `id`, `name`). Records directly related to it are left out, a country or province (a place with places inside, at most one step from the top) is not a reason, and traditions and places are never offered as results. Only certain or likely claims with a predicate that says what is shared count (`PREDICATES` in `catalog_related.py`), and a tradition held by more than a tenth of the public records that state a tradition is never the only reason. The landing site gives this read 2 s and no retry. Cached for 60 s under the search version (`apps/cidoc_data/catalog_related.py`).

Only rows that pass `published_metadata_q()` (status approved or legacy-empty **and** `access_tier == "public"`) are ever returned, and a relation is returned only if the far end passes the same gate.

## Grounded in the ontology and the data

The page shows what the data holds and hides what it does not:

- **Kind of record** is the ontology class (for example *Architectural structure*, CIDOC-CRM *E22 Human-Made Object*) and links to the CIDOC class.
- **Connections** are `HeritageAssertion` relations, grouped by their predicate (`dedicated_to` → "Dedicated to", `has_current_location` → "Located at", …). The label text lives in `PREDICATE_LABELS` in `public_catalog.py`; an unknown predicate falls back to its code, humanised.
- **Lead sentence** (`src/lib/lead-sentence.ts`): composed from the record's facts and accepted relations, with "probably" or "possibly" for a claim held with less than certainty. Beside a summary it adds only what the summary leaves out; without a summary it is also the meta description.
- **Each connection** has a closed disclosure with its confidence, citation and source. A small SVG graph (`src/lib/neighbourhood.ts`) draws the same links and one hop further, from the page's own catalog payloads (ADR 0001); the list is its accessible equivalent.
- **Order** (`src/lib/page-layout.ts`): places, deities and traditions lead with their connections; a festival with where, when and whom it honours.
- **Related through shared links** replaces "More to explore" when the related route returns records.
- **Evidence**: each record lists its `DataSource` and citation text; every image shows its artist, source and licence.
- **Sections with no data do not render.** There are no ratings, visitor reflections, timelines, sensitivity notes, FAQs or news until the backend has real data for them. The layout (`src/lib/page-layout.ts`) already hides empty sections, so adding such data later needs a mapper change, not a redesign.
- Nepali names come from `labels["ne"]`.

## Configuration

| Variable | When | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | **Build** (inlined) | Backend as visitors see it: chat widget and "open data" links. Also the fallback for server reads. |
| `NEXT_PUBLIC_APP_URL` | **Build** (inlined) | Curator app: Contribute / Sign in links. |
| `API_INTERNAL_URL` | Runtime | Where the *server* reads the catalog, e.g. `http://backend:8000`. |
| `SITE_URL` | Runtime | This site's public origin: canonical URLs, sitemap, Open Graph, JSON-LD. |
| `CATALOG_REVALIDATE_SECONDS` | Runtime | Cache lifetime of backend responses (default 300). |
| `CATALOG_TIMEOUT_MS` | Runtime | Per-request timeout (default 8000). One retry on 5xx/network errors. |

Compose files set these for the base, production, Coolify and Dokploy stacks.

## Loading data

The catalog is whatever is published in the backend. To load the frozen Wikidata snapshot (structures, festivals, deities, people, with Commons images):

```
cd heritage_graph
python manage.py import_wikidata_heritage          # then rebuilds the RDF store
```

On Windows set `PYTHONUTF8=1` (the importer reads files without an explicit encoding). Records imported this way are `accepted` and `public`, so they appear immediately.

To link those records to DBpedia and Wikipedia and fill missing images and Nepali labels:

```
python manage.py reconcile_dbpedia                 # dry run: prints what would change
python manage.py reconcile_dbpedia --apply         # writes, then rebuilds the RDF store
python manage.py reconcile_dbpedia --candidates hg-structure-761   # fuzzy matches, never written
```

Only published records that already have a Wikidata item are matched, through DBpedia's `owl:sameAs`; an item with two DBpedia resources is skipped. A link adds the DBpedia identifier, a Commons image whose licence resolves, and Devanagari labels the record lacks. It never replaces an existing name, text, image or label. DBpedia's public endpoint is slow (10 to 20 seconds a query) and goes down for maintenance; the command then stops with "unavailable" and writes nothing, so re-run it later.

## Failure behaviour (by design)

- **Backend down:** record and explore pages show an error or "unavailable" state; the home page keeps its search and shows an inline notice; suggestions fail silently and Enter still searches. A failed read is never cached, and never shown as "not found": only a real 404 from the backend produces a 404 page.
- **Build never needs the backend.** Record pages use `generateStaticParams() → []` plus `revalidate = 300`, so they render on first request. The home page is `force-dynamic` because a build-time render with no backend would ship the "unavailable" fallback.
- **Health check** is `/api/health` and never calls the backend, so a backend outage does not restart a healthy site.

## Gotchas

1. **`ALLOWED_HOSTS` must include the internal host name** (`backend`). Otherwise Django rejects the landing server's requests with 400. Added to the compose defaults.
2. **`SECURE_SSL_REDIRECT=True` bounces plain-HTTP internal calls.** The landing server sends `X-Forwarded-Proto: https` when `API_INTERNAL_URL` is set, which the backend trusts (`SECURE_PROXY_SSL_HEADER`). Don't point `API_INTERNAL_URL` at a host that is exposed to the internet without a proxy that strips that header.
3. **One rate-limit bucket for the whole site.** DRF's anonymous throttle (`THROTTLE_ANON`, default 120/min) keys on client IP, and every server-side read comes from the landing container. Caching keeps this low, but under real traffic raise `THROTTLE_ANON` for that source or the site will start receiving 429s (shown as "unavailable").
4. **`NEXT_PUBLIC_*` is baked in at build.** Changing it needs a rebuild; `API_INTERNAL_URL` and `SITE_URL` do not.
5. **Devanagari search needs Postgres.** Labels are a JSON column; SQLite stores it escaped, so a Nepali query matches nothing there. Postgres (production) works.
6. **Images are hot-linked from Wikimedia Commons** (`upload.wikimedia.org`, `thumb.wikimedia.org`) at the standard widths 500, 960 and 1920 px. Keep attribution visible (it is: credit and licence under every image). If you add a Content-Security-Policy, allow those two hosts in `img-src`. Heavy traffic may need a self-hosted image mirror; Wikimedia can rate-limit.
7. **Only TLS images are surfaced**; an `http://` media URL is dropped by the backend.
8. **The Monuments category merges two tables** (`ArchitecturalStructure` and `Monument`), which is why local references carry the kind.
9. **Stale browser data.** "Saved" and "Recently viewed" live in `localStorage`. Entries from before the move to Wikidata ids are silently ignored.
10. **The sitemap** is generated on demand and cached for a day; it follows the record-id cursor (or walks the catalog on an older backend) and returns a partial sitemap, not a 500, if the backend is down.

## Local development

```
cd heritage_graph && python manage.py runserver 8000
cd heritage_graph_landing && cp .env.example .env.local && npm install && npm run dev   # :3001
```

Tests: `npm test` (landing), `python manage.py test apps.cidoc_data.test_public_catalog` (backend).

## Not built yet

Ratings are intentionally absent. Not built because there is no data: timelines, significance designations, conservation status, sensitivity notes, visitor reflections, 3D and deep-zoom viewers, curated collections and quizzes. `/explore` has no material or style facets.
