# AGENTS.md

Instructions for AI coding agents working in HeritageGraph, a Cultural Heritage Linked Open Data platform by CAIR-Nepal. Read this first, then [`CLAUDE.md`](CLAUDE.md) (conventions) and [`ARCHITECTURE.md`](ARCHITECTURE.md) (how it fits together). Terms: [`GLOSSARY.md`](GLOSSARY.md). Intent: [`PRODUCT.md`](PRODUCT.md), [`DESIGN.md`](DESIGN.md).

When this file and the code disagree, the code wins. Fix this file in the same change.

## Scope of changes: incremental only

Only incremental feature and minor changes are allowed. Theme, brand, structure and other significant changes need a discussion on the CAIR-Nepal Discord channel first. Read the full rule in [`CLAUDE.md`](CLAUDE.md#scope-of-changes-incremental-only) before making any change, and stop and ask if a request goes beyond it.

## Layout

| Path | What it is |
|------|-----------|
| `heritage_graph/` | Django 5.2 + DRF backend (Python 3.12). Apps: `heritage_data` (entities, review, projects, media), `cidoc_data` (CIDOC models, public catalog, visibility, identity), `graph` (Oxigraph engine, KG endpoints), `dataset_submissions`, `document_processing` (OCR suspended), `assistant`, `search` (the search and retrieval service, see below), `users` (custom `User`) |
| `heritage_graph_ui/` | Curator app, Next.js 15 (port 3000). Route groups: `(site)` public, `(entity)` public entity pages, `(dashboard)` signed in |
| `heritage_graph_landing/` | Public exploration site, Next.js 15 (port 3001 locally). Reads only the anonymous public API |
| `ontology/`, `tools/` | LinkML schema (`HeritageGraph.yaml`, v1.2.0) and the generators and registry inputs built from it |
| `documentation/`, `docs/`, `specs/` | Guides (index in [`DOCS.md`](DOCS.md)), design notes and ADRs, feature specs 001 to 007 |
| `tests/`, `infra/`, `evaluation/` | E2E runners, proxy and DB config, gold data for `kg_evaluate` |
| `heritagegraph_mcp/` | MCP server for AI assistants (Python 3.10+, its own `pyproject.toml` and venv, not in the Django requirements). Reads `graph/public` through the CARE SPARQL proxy. Guide: `heritagegraph_mcp/README.md` |

Data lives in PostgreSQL (SQLite in local dev); the published graph is in Oxigraph; Redis is the cache and optional Celery broker.

## Commands

| Task | Command |
|------|---------|
| Setup, then run | `make setup`, `make backend` (8000), `make frontend` (3000), `make landing` (3001) |
| Full stack | `docker compose up --build` |
| Backend tests | `cd heritage_graph && python manage.py test [apps.cidoc_data]` |
| Platform E2E | `make test-e2e` |
| Curator app checks | `cd heritage_graph_ui && npx tsc --noEmit && npx eslint src && npm test && npm run check:locales` (also `check:contrast`, `check:design`, `check:fonts`) |
| Regenerate from the ontology | `make generate`; verify with `make check` |
| Rebuild the public graph | `make rdf-rebuild`, then `python manage.py kg_purge_orphans --apply` |
| Link records to DBpedia | `python manage.py reconcile_dbpedia` (dry run), then `--apply` |
| Docs site | `make docs-serve` |
| MCP server | `make mcp-test`, `make mcp-image`, `make mcp-smoke MCP_URL=... MCP_KEY=...`, `make mcp-eval LABEL=...` (answers on the platform graph, `heritagegraph_mcp/eval/platform/`); vocabulary from the ontology: `make mcp-vocab` |

CI runs backend tests (including a migration check), frontend type-check, lint and locale parity, `make check`, and a strict docs build.

## Rules

1. **No secrets in code.** Use environment variables; `.env.example` lists them. Never commit `.env`.
2. **Settings.** `settings/__init__.py` dispatches on `DJANGO_ENV` to `development.py` (SQLite, debug, eager Celery) or `production.py`. Environment-specific changes go there, not in `base.py`. `ROOT_URLCONF` is `"urls"`.
3. **Edit the ontology at the source.** Change `ontology/HeritageGraph.yaml` or `tools/`, run `make generate`, commit the output. Never hand-edit `*.generated.*` or `ontology/HeritageGraph.ttl`; CI fails on drift.
4. **Two data models.** New work uses `CulturalEntity` + `Revision` (JSON) + `Activity`. The flat `Submission` is a read-only legacy archive (writes return 410).
5. **One visibility resolver.** `apps/cidoc_data/list_visibility.py` alone decides who may read a CIDOC row (public tier allowlist, own rows, staff; a relation needs both ends visible). Never filter inline. A new data-plane route must be covered in `test_access_layer.py` or listed in `ROUTE_COVERAGE`.
6. **Two public read contracts** ([ADR 0001](docs/adr/0001-two-read-contracts.md)). Public pages read the catalog (`/cidoc/public/records/`); graph surfaces read `/cidoc/kg/graph/` and `/cidoc/kg/neighborhood/`. Anonymous callers see accepted assertions only. No demo fallback.
7. **AI-derived claims stay candidates.** Nothing a model extracts is published without human review. Do not change the auto-accept and promotion defaults (off).
8. **Never render UNESCO status from graph literals.** `node.unescoStatus` and "World Heritage Site" in `rdfs:comment` mislabel zones, Nyatapola and Bhaktapur. Use `src/lib/unesco/status.ts`.
9. **Published records are never edited in place.** An edit stages a `Revision`; accepted content stays live. Status changes go through the transition guards (`canonical_status.py`, `dataset_submissions/transitions.py`). RDF projection runs in `transaction.on_commit`.
10. **Keep docs current.** Update this file for any new app, model, route or env var.
11. **Nepali is paused.** Do not add any Nepali content or Nepali-facing feature for now: no new `ne.json` strings or keys, no new Nepali labels or translations, and no language switch or English-to-Nepali control in any UI. Keep the existing Nepali content as it is: do not remove or rewrite it, and leave `ne.json` and Nepali fields in the data untouched. Add new strings to `en.json` only. `check:locales` will report the missing `ne.json` keys; that is expected, so say so in the pull request instead of adding Nepali text.
12. **Ink silhouettes (`src/ink/`).** The home hero of both frontends draws ink figures with one WebGL2 canvas per page (Canvas2D fallback; plain SVG with reduced motion). `heritage_graph_landing/src/ink/` is the source; `heritage_graph_ui/src/ink/` is a byte-identical mirror, so edit the landing copy and `cp` it across. Figure geometry is in `figures.ts` (all subpaths wind the same way); page copy and links are props. Colour comes only from the `--ink` token (and `--brand-gold` for the decorative thread field, `<InkStage graph>`). Test with `?inkSeed=42` and `?inkRenderer=canvas2d`. See `src/ink/README.md`.

Frontend rules (tokens, fonts, shadcn, API calls, i18n) are in [`CLAUDE.md`](CLAUDE.md) and [`DESIGN.md`](DESIGN.md).

## Authentication

- **Curator app:** Google sign-in only (NextAuth v4). Needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; Django needs the same client ID. `session.accessToken` is the Google ID token, sent as `Authorization: Bearer`. Source of truth: `src/lib/auth.ts`.
- **Django:** production accepts Google tokens and SimpleJWT. Development also accepts `X-Dev-User` (needs `HERITAGEGRAPH_DEV_AUTH`), GitHub tokens and sessions; DRF stops at the first class that raises. Dev login endpoints are off in production. `manage.py seed_dev_users` creates `developer@`, `curator@` and `researcher@localhost`.
- **Gating:** `src/middleware.ts` requires a session for `/curation`, `/platform-admin`, `/moderation`, `/account`, `/progression`, `/community/reviewer-request`, `/community/reviewer-guide` and `/community/staff`; `/contribute` uses `RequireAuth`. The API is always the authority.
- **Roles:** staff, the `Moderators` group (`manage.py setup_roles`), `ReviewerRole` (`community_reviewer`, `domain_expert`, `expert_curator`), and contributors for their own rows.
- **Role onboarding:** anyone signed in applies at `/community/reviewer-request`; staff and expert curators decide at `/platform-admin/applications`, and every application and decision sends a notification. New reviewers and moderators get a checklist on `/dashboard` (progress in `UserProfile.onboarding`) and data-driven guided tours (`src/lib/onboarding/tours.ts`, started with `?tour=<id>`). `/community/staff` lists admins, moderators and reviewers to signed-in users, without emails. Rules: `apps/heritage_data/role_onboarding.py`.

## API

Prefixes: `/data/`, `/cidoc/`, and the versioned `/api/v1/` mirror ([`VERSIONING.md`](documentation/api/VERSIONING.md)). Prefer `/data/...` over the legacy `/data/api/...`. Docs: `/docs`, `/redoc/`, `/schema/` (public subset `/schema/public/`). Health: `/health/`, `/health/detailed/`.

- **CIDOC records:** one viewset per type in `tools/ui-classmap.yaml` (registry in `documentation/ontology/ONTOLOGY.md`). `GET /api/v1/cidoc/schema/registry/` serves the registry. Writes need staff or the row's contributor. `GET /cidoc/<type>/<id>/page/` is the public entity page.
- **Public read (anonymous, published only):** `/cidoc/public/records/[<ref>/]` (filter `?country=` and per-country `countries` counts; records carry an ISO `country` code on `MetaData`, backfilled `NP` by migration `0030`), `discovery/`, `featured/`, `related/`, `search/`, `kg/graph/` (`scope=all` is staff-only), `kg/neighborhood/`. Contract tests: `test_public_api_contract.py`. The public site sends `X-HeritageGraph-Server-Key` (`LANDING_SERVER_KEY`) for its own throttle scope.
- **DBpedia reconciliation (curators only):** `GET /cidoc/dbpedia/candidates/?ref=hg-<kind>-<pk>` lists scored name matches; `POST /cidoc/dbpedia/link/` (`{ref, resource}`) links one after re-reading it from DBpedia. `reconcile_dbpedia` links published records that already have a Wikidata item through `owl:sameAs`; a name match alone is never written. A link fills only empty fields (a licence-checked Commons image, Devanagari labels) and cites each one in `field_sources`; DBpedia text is CC BY-SA and is not copied. Code: `apps/graph/reconciliation/dbpedia.py` (client), `apps/cidoc_data/dbpedia_enrichment.py`, `dbpedia_views.py`; tests: `test_dbpedia.py`. The public record exposes the links as `external_ids.dbpedia` and `external_ids.wikipedia`.
- **Contribution and review (`/data/`):** `cultural-entities/`, `contribution-queue/`, `revisions/`, `review-queue/`, `api/review-workspace/<uuid>/`, `review-flags/`, `reviewer-roles/`, proposals (`schema-extension-`, `entity-`, `relationship-proposals/`), `projects/`. Details: `documentation/contribution/CONTRIBUTION_FLOW.md`.
- **Contributor tracker (`/data/my-work/`):** one read-only list (`my-work/?limit=&cursor=`) and detail (`my-work/<kind>/<id>/`, kind `entity`, `relationship`, `dataset` or `photo`) of the signed-in user's own contributions, each with a `stage` from `apps/heritage_data/contribution_stage.py`. Built by `my_work.py`; the UI is `/contribute/my-contributions` and `/contribute/my-contributions/<kind>/<id>`. It never writes or changes a status.
- **Contribution and review (`/data/`):** `cultural-entities/`, `contribution-queue/`, `revisions/`, `review-queue/`, `api/review-workspace/<uuid>/`, `review-flags/`, `reviewer-roles/`, `reviewer-applications/` (`mine/`, `mine/withdraw/`; deciders: list, `counts/`, `<id>/approve/`, `<id>/reject/`), `staff-directory/`, `onboarding/`, proposals (`schema-extension-`, `entity-`, `relationship-proposals/`), `projects/`. Details: `documentation/contribution/CONTRIBUTION_FLOW.md`.
- **Dataset submissions (`/api/v1/data/dataset-submissions/`):** upload one Turtle file, validate, moderator approves, import to its own named graph, sync to the catalog. Guides in `documentation/contribution/DATASET_*`. Deploy notes: `BUNDLE_STORAGE_ROOT` must be a private persistent volume; run `setup_roles`; the `datasetvalidator` service handles large uploads; projection needs `RDF_SYNC_ENABLED`.
- **Gated media:** `GET /api/v1/data/gallery-media/<id>/file/` is the only way to read gallery files (media tier AND parent visibility, else 404). Files stay in private storage.
- **SPARQL:** `/sparql/` and `/api/v1/sparql/` (GET or POST, CARE-filtered, `THROTTLE_SPARQL` per IP). A request with `SPARQL_SERVICE_KEY` in `X-HeritageGraph-Server-Key` (the MCP server) uses one bucket at `THROTTLE_SPARQL_SERVICE` instead.
- **Assistant (`/api/v1/assistant/`):** `session/` (POST, issues a signed anonymous chat session; send it back as `X-HG-Chat-Session`), `chat/` (POST `{message, context?}`; history is held by the server per session, never sent by the client), `session/verify/` (POST `{token}`, Turnstile) and `status/` (GET, is it on for this caller). Replies carry `message`, `actions` (`navigate` with a server-resolved `route_id` and path; the model never writes a URL, see `routes.py`), `sources` and `session.remaining`. Abuse controls: pre-throttle gate (`permissions.py`: shared cache, kill switch, 8 KB body, strict schema), per-IP, per-subnet, per-session and global limits (`throttles.py`, `sessions.py`), suspicion-only CAPTCHA (428), spend tracking that trips the kill switch (`guard.py`), a Traefik edge limit (`rate-limit-assistant`). The assistant fails closed: in production it refuses requests unless the cache is Redis. Turn it off now with `python manage.py assistant_switch off --reason "..."` (also `on`, `anon-off`, `anon-on`, `status`) or in Django admin; `ASSISTANT_ENABLED=false` overrides. Retrieval is always the anonymous, published-only view. OpenRouter via `OPENROUTER_API_KEY`. Log tier, model and counts only, never prompts. Tests: `apps.assistant`. Plan: `specs/008-storytelling-assistant/README.md`.
- **Search (`/api/v1/search/`, anonymous, published only):** `GET /` (`q`, `category`, `kind`, `place`, `type`, `period`, `from`, `to`, `page`; returns ranked hits, `facets` and `did_you_mean`), `vocabulary/` (filter values) and `click/` (POST, logs a click, always 204). All search logic is in `apps/search/services.py`; the public suggest, browse (`place`, `type`, `period`, `facets=1`), universal search and the assistant's retrieval call it. Every hit is re-checked against `published_metadata_q()`; `retrieve()` cannot widen visibility. Index rebuild: `manage.py search_reindex` (also run by the entrypoint when the index is empty); bulk `update()` calls bypass signals, so rebuild after them. `search_eval` scores the golden set, `search_prune_logs` drops logs older than 90 days. Optional semantic search (pgvector, `SEARCH_SEMANTIC_ENABLED`, `SEARCH_EMBEDDING_MODEL`) and a read-only MCP server (`heritage_graph/mcp_server.py`, `requirements-mcp.txt`). Tests: `apps.search` (PostgreSQL-only cases run in the `search-postgres` CI job). Docs: `documentation/developer/SEARCH_SERVICE.md`; plan: `specs/009-search-and-retrieval/README.md`.
- **Record photographs and published versions:** `POST /cidoc/<type>/<id>/photos/` (signed-in, multipart) stages photos of a published record for review; accepting records a `PublishedVersion` (numbered 1, 2, 3 per record). Public reads: `/cidoc/public/records/<ref>/versions/[<n>/]`; renditions at `gallery-media/<id>/derivatives/w{500,960,1600}.jpg/`; reviewers withdraw with `POST gallery-media/<id>/withdraw/`. Curator route `/contribute/photos?record=<ref>`, landing route `/heritage/<id>/v/<n>`. Command: `backfill_published_versions`. Guide: `documentation/contribution/RECORD_PHOTOS_AND_VERSIONS.md`.
- **Retired:** `POST /data/api/form-submit/` and project `bundle-upload/` return 410.

## Knowledge graph operations

- `apps/graph/kg_engine/` projects accepted records into the public graph when `RDF_SYNC_ENABLED` is on, retrying through `RDFSyncOutbox`. Only published review statuses are projected (`publication_policy.py`). Guide: `documentation/knowledge-graph/RDF_ENGINE.md`.
- `rdf_rebuild` cannot see deleted rows. Always follow it with `kg_purge_orphans --apply`, or ghosts render as real heritage in the museum and graph view.
- `kg/graph` is cached in Redis (version token bumped on every store write). The `kgmaintenance` service drains the outbox every 5 minutes and purges orphans hourly.
- Local dev: restart the server after a management command writes to the embedded store.
- Other tools: `kg_verify`, `kg_quality_report`, `kg_evaluate`, `kg_rigor_audit`.

## Deployment

Compose files: `docker-compose.yml` (local, Traefik), `.prod.yml`, `-coolify.yml`, `-dokploy.yml`. Services: `postgres`, `redis`, `oxigraph` (internal only), `backend`, `frontend`, `landing`, `traefik` (local and prod only), and in Coolify and Dokploy `kgmaintenance` plus monitoring; Dokploy adds `datasetvalidator` and `mcp` (the MCP server, port 8080: `/mcp`, `/healthz`, `/readyz`, `/metrics` for the internal scrape only). `NEXT_PUBLIC_MCP_URL` (frontend build argument) makes `/methods` show researchers how to connect to it. `NEXT_PUBLIC_*` values are inlined at build time, so changing them needs a rebuild. Runbooks: `documentation/deployment/`.

The OCR pipeline is suspended (`OCR_ENABLED` is false and `ocr-worker` is not in the active compose files). See `documentation/pipelines/OCR.md`.

## More

[`DOCS.md`](DOCS.md) (published at https://cairnepal.github.io/heritagegraph/), `documentation/testing/TESTING.md`, `documentation/TROUBLESHOOTING.md`, `documentation/auth/`, `specs/`, [`CONTRIBUTING.md`](CONTRIBUTING.md).
