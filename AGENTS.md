# AGENTS.md — AI Agent Instructions for HeritageGraph

> **Purpose:** This file gives AI coding agents (GPT, Claude, Copilot, Cursor, Cody, etc.) the full context they need to work effectively in this codebase. Read this file first before making any changes.

---

## 🧠 What Is This Project?

**HeritageGraph** is a full-stack platform by CAIR-Nepal for digitally preserving and publishing cultural heritage data as linked open data. It has:

- A **Django REST Framework** backend (API, auth, data models)
- A **Next.js 15** main app (`heritage_graph_ui`) — dashboard, contribution forms, graph visualization
- A **Next.js 15** public exploration site (`heritage_graph_landing`) — separate deployment, talks only to the public API, no curator code
- **NextAuth v4 + Google OAuth** for authentication
- **Traefik** as reverse proxy (routes traffic, handles TLS)
- **PostgreSQL** as database (Django backend)

---

## 📁 Repository Structure

```
heritagegraph/
│
├── heritage_graph/              # Django backend (DRF)
│   ├── apps/
│   │   ├── heritage_data/       # Main app: submissions, moderation, profiles
│   │   ├── cidoc_data/          # CIDOC-CRM ontology, identity layer, RDF projection
│   │   ├── graph/               # KG engine (Oxigraph), museum enrichment, KG APIs
│   │   ├── document_processing/ # Document upload (OCR pipeline suspended)
│   │   ├── assistant/           # Grounded in-app chat (OpenRouter)
│   │   └── health_check.py      # /health/ endpoints for Docker/Traefik
│   ├── celery_app.py            # **NEW** Celery app initialization (imported from `heritage_graph/__init__.py`)
│   ├── settings/
│   │   ├── __init__.py          # Env-based dispatch (DJANGO_ENV → dev or prod)
│   │   ├── base.py              # Shared settings (apps, middleware, DRF config, Celery)
│   │   ├── development.py       # Dev: SQLite, DEBUG=True, Celery eager mode
│   │   └── production.py        # Prod: PostgreSQL, env-based secrets
│   ├── urls.py                  # Root URL configuration
│   ├── entrypoint.sh            # Docker entrypoint (migrate, superuser, start)
│   ├── manage.py                # Django management
│   └── requirements.txt         # Python dependencies
│
├── heritage_graph_ui/           # Next.js 15 main app (authenticated product UI)
│   ├── src/
│   │   ├── app/                 # App Router pages
│   │   │   ├── layout.tsx       # Root layout (SessionProvider, ThemeProvider)
│   │   │   ├── (dashboard)/     # Dashboard route group (sidebar layout)
│   │   │   │   ├── page.tsx     # Dashboard home (/)
│   │   │   │   ├── knowledge/   # Knowledge base CRUD (entity, person, etc.)
│   │   │   │   ├── contribute/  # Contribution forms
│   │   │   │   ├── curation/    # Moderation & activity logs
│   │   │   │   │   ├── contributions/  # Contribution queue
│   │   │   │   │   ├── activity/       # Activity log
│   │   │   │   │   ├── review/         # Triaged review queue
│   │   │   │   │   │   └── [id]/       # Three-panel review workspace
│   │   │   │   │   ├── identity/       # Identity resolution queue + workspace
│   │   │   │   │   ├── conflicts/      # Conflict resolution
│   │   │   │   │   └── dashboard/      # Reviewer dashboard
│   │   │   │   ├── community/   # Contributors & organizations
│   │   │   │   └── graphview/   # Graph visualization (Cytoscape)
│   │   │   └── api/auth/        # NextAuth API route
│   │   ├── components/          # Shared components (shadcn/ui, data tables, chat)
│   │   ├── providers/           # Context providers (ChatContext)
│   │   ├── hooks/               # Custom hooks (use-mobile)
│   │   └── lib/                 # Utilities (auth.ts, utils.ts, chat/)
│   ├── types/                   # TypeScript type augmentations
│   └── public/                  # Static assets
│
├── heritage_graph_landing/      # Next.js 15 public exploration site (port 3001 locally)
│   ├── src/app/                 # Pages: / , /explore, /api, /view/[resource]/[id]
│   ├── src/components/          # landing/, explore/, api-docs/, chat/ (ChatWidget), Navbar, Footer
│   ├── src/lib/                 # api.ts (public API client), config.ts, record.ts, assistant-client.ts
│   └── README.md                # Env: NEXT_PUBLIC_API_URL, NEXT_PUBLIC_APP_URL (build-time)
│
├── infra/                       # Infrastructure configs
│   ├── traefik/                 # Traefik reverse proxy config
│   ├── postgres/                # Database init scripts
│   └── docker/                  # Legacy docker-compose files (reference only)
│
├── docker-compose.yml           # Main compose: all services (dev)
├── docker-compose-coolify.yml   # Coolify (platform proxy; no in-repo Traefik)
├── docker-compose-dokploy.yml   # Dokploy (same + MIGRATION_AUTO_REPAIR, landing build args)
├── documentation/deployment/    # DEPLOYMENT.md, DOKPLOY.md, Coolify runbooks
├── docker-compose.prod.yml      # Production override (HTTPS, Let's Encrypt)
├── Dockerfile.backend           # Backend multi-stage build
├── Dockerfile.frontend          # Same as heritage_graph_ui/Dockerfile (repo-root `-f` alias)
├── Makefile                     # Convenience commands
├── .env.example                 # Environment variable template
├── tests/                       # E2E runners (see documentation/testing/TESTING.md)
└── documentation/               # Topic guides (see DOCS.md)
```

---

## Feature specifications (Spec Kit)

Feature specs and design artifacts live under `specs/`. Example:

- **Identity layer (claim-first)** — [`specs/005-identity-layer/spec.md`](specs/005-identity-layer/spec.md) (draft; ties together entity clusters, same-referent membership claims, merge/split audit, APIs, and reviewer workspace UI).

---

## ⚠️ Critical Rules — Read Before Coding

### 1. Never hardcode secrets
All secrets come from environment variables. See `.env.example` for the full list. Never commit `.env` files.

### 2. Django settings dispatch
Settings are loaded via `heritage_graph/settings/__init__.py` which reads `DJANGO_ENV`:
- `DJANGO_ENV=development` → imports `development.py` (SQLite, DEBUG=True)
- `DJANGO_ENV=production` → imports `production.py` (PostgreSQL, env-based)
- Both import `from .base import *`

### 3. Authentication varies by layer
- **Next.js app (`heritage_graph_ui`):** **Google sign-in only** (NextAuth v4 + `GoogleProvider`). There is no username/password or GitHub login in the UI. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the frontend environment; the same `GOOGLE_CLIENT_ID` must be set on Django for token verification.
- **Django API** (`DJANGO_ENV=development`): Tries `GoogleTokenAuthentication` first, then `GitHubTokenAuthentication`, then session and `JWTAuthentication`. Use `POST /api/token/` or Django admin when you need a JWT without the browser UI.
- **Django API** (`DJANGO_ENV=production`): Expects Google-issued tokens from the app (`GoogleTokenAuthentication`).
- **Login UI:** `/auth/login` — Google OAuth only; if env vars are missing, shows configuration guidance instead of a password form.

### 4. Two data model architectures co-exist
- **Legacy:** `Submission` model with 80+ flat CharField fields for heritage data
- **New:** `CulturalEntity` → `Revision` (JSONField) → `Activity` workflow
- Both are active. New features should use the `CulturalEntity` workflow.
- **Review system:** `ReviewerRole`, `ReviewDecision`, `ReviewFlag` models extend the `CulturalEntity` workflow with three-persona epistemic review (community_reviewer, domain_expert, expert_curator).

### 5. Frontend API calls use Bearer tokens
```tsx
fetch('http://backend.localhost/data/endpoint/', {
  headers: { Authorization: `Bearer ${session.accessToken}` }
})
```

### 6. UI components are shadcn/ui
Installed via `npx shadcn@latest add <component>`. Style: "new-york". Colors managed in `globals.css`. **Do not add custom colors to individual components.** Do not edit the primitives in `heritage_graph_ui/src/components/ui/`; restyle through tokens, the utilities below, or wrapper classes.

#### Design language (curator app, `heritage_graph_ui`)

The curator app follows the "Editorial Cultural Archive" language from DESIGN.md (an external spec; it is not checked into this repo, code comments cite it): parchment surfaces, carbon text, cinnabar `--primary`, flat 1px hairlines, sharp corners.

- **Tokens** live only in `heritage_graph_ui/src/app/globals.css`: `:root` (light) and `.dark` (dark), mapped to Tailwind via `@theme inline`. `--radius` is `0`, so every `rounded-*` utility resolves to square. Never add colours in components. After editing a token run `npm run check:contrast`.
- **Fonts** (`src/app/layout.tsx`, `next/font`): Inter (`--font-sans`) and Newsreader (`--font-serif`) for Latin text. Noto Sans Devanagari and Noto Serif Devanagari are loaded for Nepali and bound to `--font-sans` / `--font-serif` under `body:lang(ne)`. This is a deliberate deviation from DESIGN.md: Inter and Newsreader have no Devanagari glyphs, so without it Nepali text falls back to an arbitrary OS font.
- **Editorial utilities** (`globals.css`): `label-caps`, `reading-column`, `tabular-figures`, `field-scope` (on an ancestor: flat inputs, textareas and select triggers with `--input` border and foreground focus), `hairline-table` (on a `<table>`).
- **Button and link styles**: `archivalPrimaryButton`, `archivalSecondaryButton`, `archivalTextLink` in `src/lib/shell-styles.ts`, composed with `cn()` over the shadcn `Button`.
- **Flat rules**: every `--shadow-*` token is zero, so no shadows; no backdrop blur, no hover lift, no large radii. `rounded-full` only for avatars, status dots, pills and round icon buttons. The one sanctioned gradient is `from-hero-from to-hero-to`.
- **Checks** (in `heritage_graph_ui`): `npm run check:contrast` (WCAG on token pairs, light and dark) and `npm run check:design` (greps `src/` for old-language leftovers; `scripts/audit-design.allowlist.json` lists intentional exceptions with a reason). See `heritage_graph_ui/README.md`.
- The public landing (`heritage_graph_landing`) is a separate app with its own tokens and its own README; this section describes only the curator app (`heritage_graph_ui`).

### 7. Root URL conf is `urls` not `heritage_graph.urls`
The Django `ROOT_URLCONF` in base.py is set to `"urls"` — the file is at `heritage_graph/urls.py` but is imported as a top-level module because `WORKDIR` is `/app` in Docker.

### 8. CIDOC reads go through one visibility resolver
`apps/cidoc_data/list_visibility.py` is the only place that decides who may read a CIDOC row. It is an allowlist on `access_tier == "public"` (null/unknown tiers are withheld); contributors also see their own rows, staff see all, and a relation (assertion, cluster membership) needs both ends visible. Never filter inline: `ContributionFlowMixin.get_queryset` applies it to every non-mutating action, including custom `@action`s. `apps/cidoc_data/test_access_layer.py` holds the leak fixture and a route-coverage meta-test that fails when a route or action under the data plane is neither covered nor explicitly exempted in `ROUTE_COVERAGE`.

### 9. Two public read contracts (`docs/adr/0001-two-read-contracts.md`)
Public pages read the catalog (`/cidoc/public/records/`); graph surfaces (museum, graph view) read `/cidoc/kg/graph/` + `/cidoc/kg/neighborhood/`. Anonymous users see **accepted** assertions only (`apply_assertion_read_visibility`). No silent demo fallback: the museum is live by default (`NEXT_PUBLIC_MUSEUM_DEFAULT_SOURCE=demo` overrides), the frozen snapshot is a labelled sample at `?source=demo`, and the backend never backfills prose by label. `kg/graph` is cached in Redis with a version token bumped on every store write (`apps/graph/kg_engine/graph_cache.py`, header `X-KG-Cache`). The landing server sends `X-HeritageGraph-Server-Key` (`LANDING_SERVER_KEY`, same value on backend and landing) for its own `trusted_server` throttle scope. The `kgmaintenance` service runs `manage.py kg_maintenance --loop` (drains `RDFSyncOutbox`, purges orphans); `/health/detailed/` reports `kg_sync`.

---

## 🔌 API Endpoints Summary

### Backend (Django) — Port 8000

**Health:**
- `GET /health/` — basic health check
- `GET /health/detailed/` — includes DB connectivity
- `GET /health/ready/` — readiness probe
- `GET /health/live/` — liveness probe

**Documentation:**
- `GET /docs` — Swagger UI
- `GET /redoc/` — ReDoc
- `GET /schema/` — full OpenAPI schema (all APIs); the public subset is at `/schema/public/`

**Heritage Data (prefix: `/data/`):**
- **Routing note**: Most endpoints are available under both `/data/api/...` (legacy/canonical for existing clients) and `/data/...` (clean prefix). New clients should prefer `/data/...` when possible.
- `GET /data/api/submissions/`, `GET /data/api/submissions/<id>/` — **read-only legacy archive**; all writes (POST/PUT/PATCH/DELETE) return **410 Gone**
- `POST /data/api/form-submit/` — **retired**, returns 410 Gone (use `POST /api/v1/cidoc/<type>/`)
- `GET/POST /data/api/comments/` — comments on submissions/entities (legacy workflow)
- `GET /data/api/leaderboard/` — ranked contributors
- `GET /data/api/contributors/` — contributor directory
- `GET /data/api/personal-stats/` — current user stats
- `GET /data/api/progression/` — progression metrics

**CIDOC Data (prefix: `/cidoc/`):** Ontology **v1.1.0** (deployed 1.0.0 schema rebased onto the upstream 0.1.0 draft — see [`ontology/README.md`](ontology/README.md)) — full registry in [`documentation/ontology/ONTOLOGY.md`](documentation/ontology/ONTOLOGY.md) §5 and `tools/ui-classmap.yaml`. Registry keys ↔ Django models: `cidoc_registry_keys.py`.

- **Actors & spatiotemporal:** `/cidoc/persons/`, `/cidoc/locations/`, `/cidoc/events/`, `/cidoc/historical_periods/`, `/cidoc/traditions/`, `/cidoc/calendar_systems/`
- **Tangible heritage:** `/cidoc/structures/`, `/cidoc/iconographic_objects/`, `/cidoc/monuments/`
- **Conceptual & social:** `/cidoc/deities/`, `/cidoc/guthis/`, `/cidoc/caste_groups/`, `/cidoc/syncretic_relationships/`
- **Lifecycle events:** `/cidoc/rituals/`, `/cidoc/festivals/`, `/cidoc/productions/`, `/cidoc/consecrations/`, `/cidoc/enshrinements/`, `/cidoc/transfers_of_custody/`
- **Kumari tradition:** `/cidoc/kumari_tenures/`, `/cidoc/kumari_selections/`, `/cidoc/kumari_retirements/`
- **Provenance & identity:** `/cidoc/sources/` (LinkML `InformationObject`), `/cidoc/data_sources/` (lookup), `/cidoc/assertions/`, `/cidoc/entity-clusters/`, `/cidoc/identity-candidates/`
- **Schema registry:** `GET /api/v1/cidoc/schema/registry/` — classes, enums, `contribute_hub`, `semantic_patterns`, `registry_jsonschema`
- `/cidoc/search/?q=<query>` — cross-model search
- **Public read API (anonymous, published/accepted records only; used by the landing app):**
  - `GET /cidoc/discovery/?type=<monuments|festivals|deities|persons|guthis|rituals>&q=&page=&page_size=` — faceted browse. Response: `q, type, counts{per category}, results[], page, page_size, total, total_pages, next, previous`. `page_size` default and max 100 (the landing app asks for 24); `page` below 1 is clamped to 1, past the end returns empty `results`; unknown `type` or non-integer paging returns 400. Result rows: `id, resource, type, name, summary, location_hint, cultural_entity_id`.
  - `GET /cidoc/featured/?type=&limit=` — newest published records across categories (default limit 6, max 24). Response: `type, limit, results[]` (same row shape).
  - `GET /cidoc/public/records/?category=&q=&has_image=&sort=&page=&page_size=` and `GET /cidoc/public/records/<ref>/` — the landing site's catalog: cards with counts, and one full record (facts, labels, credited images, relations named by predicate, sources, ontology class). `<ref>` is a Wikidata QID (`Q380384`) or a local `hg-<kind>-<pk>` reference; published records only (`apps/cidoc_data/public_catalog.py`, tests `test_public_catalog.py`). See `documentation/deployment/LANDING_SITE.md`.
  - `GET /cidoc/related/?domain=<ontology key, e.g. deity>&id=<pk>&page=&page_size=&group=` — records referencing a record, grouped by referrer type. Applies the same publication gate as discovery (pending/rejected referrers are excluded from `results`, group `count` and `total_related`; see `test_public_related_visibility.py`).
  - `GET /cidoc/<resource>/<id>/page/` — **public entity page** (spec #121, T5). `@action` on every CIDOC viewset (`ContributionFlowMixin.page`); returns `{id, domain, sections: [{key, type, data}]}` from `apps/cidoc_data/entity_page.py`. Sections live in a registry (`SectionSpec(key, build(entity, ctx), domains, min_tier)`; `min_tier` is viewer clearance `public|authenticated|staff`); register a new `SectionSpec` and it appears with no other code path (first sections: `header` with preferred name, en/ne alternate names from `labels` and type chips; `signals`; `facts`, driven by the compiled `pagemap` in `registry.generated.json`, domains `structure` and `ritual`). The entity is resolved through the one visibility resolver, so a restricted/unknown-tier entity is a 404 for anonymous viewers. Responses send `Cache-Control: private, max-age=0, must-revalidate` and `Vary: Authorization, Cookie` (also on 404). Constants (carousel preview 10, see-all page size 24) are in `entity_page_config.py`. Tests: `EntityPageTest` in `test_access_layer.py`.
  - `GET /cidoc/<category>/<id>/` — read-only record retrieve (published only); `GET /cidoc/search/?q=` — cross-model search.
- `GET /schema/public/` — OpenAPI schema scoped to the public read endpoints only (discovery, search, featured, related, read-only record retrieve; see `apps/cidoc_data/openapi_public.py`). Served at the API root (not under `/api/v1/`); `?format=json` for JSON. Documented for humans on the landing app's `/api` page. Contract tests: `test_public_api_contract.py`, `test_public_openapi_schema.py`.
- **Ontology edit (UI):** From `/knowledge/<domain>/view/<id>`, **Edit** opens `/contribute/<domain>?id=<id>`. The form **GET**s the same detail resource as the view, then **PATCH**es with `Authorization: Bearer` (NextAuth). **Mutations** require an authenticated user who is **staff/superuser** or the row’s `contributor` (see `CidocObjectEditPermission` in `heritage_graph/apps/cidoc_data/permissions.py` and `ContributionFlowMixin.get_permissions` in `heritage_graph/apps/cidoc_data/views.py`).

**Cultural Entities (prefix: `/data/`):**
- `/data/cultural-entities/` — CRUD + submit/review actions
- `/data/contribution-queue/` — pending contributions queue
- `/data/revisions/` — revision history
- **Unified contribution pipeline (2026-06):** one canonical status vocabulary +
  transition guard (`apps/cidoc_data/canonical_status.py`, exposed as `canonical_status`);
  wrappers FK-link their CIDOC row (`cidoc_content_type`/`cidoc_object_id`); published
  records are never edited in place — edits stage a `Revision` for re-review while the
  accepted content stays live (`accepted_revision`); RDF projection is deferred to
  `transaction.on_commit`. QR notes promote into this pipeline via
  `POST /data/public-contributions/<id>/review/` with `target_type` (returns
  `promoted_entity_id`). Details: `documentation/contribution/CONTRIBUTION_FLOW.md`.

**Contributor projects (API: `/api/v1/data/projects/`):**
- List/detail support DRF limit-offset pagination; unauthenticated `GET` may list/retrieve **public** dossiers only
- `POST` create accepts optional `Idempotency-Key` (24h replay returns the same project per user)
- `POST .../transition/` — lifecycle; `{"blockers": [...]}` when `in_review` prerequisites fail
- `POST .../<slug>/rollback-merge/` — **Moderators** move a **merged** project back to **needs_revision** (uses last merge snapshot record)
- Throttles: project create (~10/h) and multipart asset upload (~50/day); env `PROJECT_ASSET_UPLOAD_MAX_BYTES`, `REVIEW_WEBHOOK_URL`
- `POST .../bundle-upload/` — **retired (410 Gone)**: answers `{"error", "details"}` pointing at `POST /api/v1/data/dataset-submissions/`, which replaces agent bundle uploads. No new bundles are created; `ContributionBundle` rows and stored archives from earlier uploads remain readable below. The upload validators in `apps/heritage_data/bundle_validation.py` are no longer called by any endpoint.
- `GET .../<slug>/bundle/` — streams the stored archive (`Cache-Control: private`) to the uploader or a reviewer/staff; 404 for anyone else
- Bundle storage: private `BUNDLE_STORAGE_ROOT` (outside `MEDIA_ROOT`, never served publicly); limits `BUNDLE_MAX_UPLOAD_BYTES`, `BUNDLE_MAX_UNCOMPRESSED_BYTES`, `BUNDLE_MAX_QUADS`. Ops: `python manage.py purge_contribution_bundles [--apply]` deletes stored files (keeps records) for withdrawn projects older than `CONTRIBUTION_BUNDLE_RETENTION_DAYS` (90); dry run by default
- Model: `ContributionBundle` (`contribution_bundle`) — one-to-one with `Project`; `bundle_id`, `named_graph`, `sha256`, `archive_path`, `summary`, `confirmations`, `license`

**Epistemic Review (prefix: `/data/`):**
- `/data/review-queue/` — triaged queue (filterable: all, new_claims, conflicts, flagged, expiring); supports `ordering`, `stale_days`, `contradictions_only`, `max_trust_tier_rank`, `min_worst_source_rank`, `my_domain`; each row includes `triage_priority`, `triage_breakdown`, `worst_source_tier`, `worst_source_type`
- `/data/review-queue/triage-policy/` — active `TriagePolicy` weights (JSON) for UI parity with scoring
- `/data/review-queue/queue_counts/` — count per queue type
- `GET /data/api/review-workspace/<uuid>/` — three-panel workspace data (includes the same triage fields as the queue row when the entity is in scope)
- `POST /data/api/review-workspace/<uuid>/decide/` — submit review decision
- `/data/review-flags/` — CRUD + resolve action
- `/data/reviewer-roles/` — role management + my_role/assign actions
- `GET /data/api/reviewer-dashboard/` — reviewer stats and metrics

**Schema extension proposals (prefix: `/data/`; see spec 006):**
- `/data/schema-extension-proposals/` — list/create proposals (authors see their own; staff and `Moderators` see all)
- `/data/schema-extension-proposals/<uuid>/submit/`, `withdraw/`, `approve/`, `reject/`, `publish/`, `audit/` — lifecycle + append-only audit trail
- Env: `HERITAGEGRAPH_SCHEMA_EXTENSION_PATH` — writable LinkML overlay path for publish (documented in `heritage_graph/.env.example`)
- Ops: `python manage.py seed_triage_policy` — ensure default active `TriagePolicy` row exists after migrate

**Knowledge graph proposals (prefix: `/data/` and `/cidoc/`; see spec 007 and [`specs/007-entity-relationship-proposals/README.md`](specs/007-entity-relationship-proposals/README.md)):**
- `/data/entity-proposals/` and `/data/relationship-proposals/` — moderator-gated drafts (`Moderators` or staff approve/reject; authors see own rows); lifecycle actions `submit/`, `withdraw/`, `approve/`, `reject/`, `audit/`
- `/cidoc/relationship-predicates/` — controlled vocabulary for `relationship.*` assertions (public read)
- `GET /cidoc/entity-clusters/suggest-duplicates/` — canonical-label substring hints (`q`, optional `type_scope`; authenticated)
- Ops: `python manage.py seed_relationship_predicates` — seed predicate rows after migrate

**Public graph hygiene (see [`documentation/knowledge-graph/RDF_ENGINE.md`](documentation/knowledge-graph/RDF_ENGINE.md) §Operations):**
- `python manage.py kg_purge_orphans [--apply]` — remove `graph/public` subjects whose Postgres row was deleted. `rdf_rebuild` iterates live rows and cannot see them, so out-of-band deletions leave ghosts that render as real heritage in the KG projection, Atlas, and Museum. Pair as `rdf_rebuild && kg_purge_orphans --apply`
- Publication requires an identifying label: `has_publishable_label` (`apps/cidoc_data/publication_policy.py`) withholds rows whose `name`/`title` is blank or a single stray character, regardless of approval status
- **Record visibility** (`MetaData.visibility`: `private` default, `restricted`, `public`). A record is publicly served only if visibility is `public` AND status is published AND `access_tier` is public; `publication_policy.is_published_for_rdf` is the single authority (`list_visibility.published_metadata_q` and `unpublished_resource_iris` mirror it). Anonymous callers only ever see that intersection.
  - **Temporary policy:** `private` and `restricted` are both visible only to the owner (`contributor == username`) and authorised reviewers/curators (`is_reviewer_or_staff`). Project/org membership grants nothing yet because record ownership and membership are not modelled; `restricted` is reserved for member access once they are.
  - **Authority:** the owner may start a record `private` or `restricted`; only a reviewer/curator may make it `public` (backend-enforced on create and on `POST /cidoc/<type>/<id>/set-visibility/`). Generic PATCH/PUT never changes visibility. Every change, including the initial value, writes a `VisibilityAuditEvent`; import-pipeline changes have no human `actor`. A reviewer confirming visibility clears `visibility_review_needed` (set by the backfill on legacy rows that were made public by default, for a sensitivity audit).
  - **Accept ≠ publish.** Accepting a contribution (`accept_contribution`) never changes visibility; applying a revision on accept never touches `visibility` either (`_CIDOC_APPLY_EXCLUDED`), so a stale revision cannot re-publish an unpublished record. A reviewer may accept and keep a record `private`/`restricted`, then **Publish** it as a separate step, and **Unpublish** by setting it back through the same action. `publication_policy.publication_blockers()` lists what else blocks publication (not accepted, non-public access tier, no identifying name); `set-visibility` refuses `public` with those reasons. The review workspace payload carries a `publication` block (visibility, `is_public`, `blockers`, `set_visibility_path`) that drives the Publish/Unpublish control on `/curation/review/<id>` (`PublicationControls`), so the UI restates no policy.
  - **Importers** (DANAM, Wikidata, `seed_db`, KG demo) must pass `visibility="public"` explicitly for data meant to be public; never rely on the private default. On re-import use `import_visibility.publish_imported_row`, which never undoes a human decision. Explicit `public` does not bypass publication: status and access tier still gate it. Accepting a contribution does not make it public; a reviewer sets visibility explicitly.
- Local dev only: a process with no writer handle caches a point-in-time `Store.read_only` snapshot, so a running dev server will not see writes made by a management command until restarted (`apps/graph/kg_engine/store.py`)

**OCR / Document processing (prefix: `/data/`, also available under `/api/v1/data/`):**
- `POST /data/ocr-documents/upload/` — multipart upload: creates `heritage_data.Media` and enqueues `document_processing.UploadedDocument` processing
- `GET /data/ocr-documents/<uuid>/` — OCR run status (includes JSON `processing_progress` while jobs run)
- `GET /data/ocr-documents/<uuid>/suggestions/` — JSON map of `ExtractedField` suggestions
- `GET /data/ocr-documents/<uuid>/review/` — supervised ingestion bundle (pages + OCR blocks + extracted fields + `saved_review_state`)
- `GET/PATCH /data/ocr-documents/<uuid>/review-state/` — persist contributor OCR / semantic draft (`field_decisions`, `block_corrections`, `ontology_handoff_key`)
- `POST /data/ocr-documents/<uuid>/finalize-review/` — stamp review completion (`finalized_at`) on draft JSON
- `GET /data/ocr-documents/<uuid>/compile-preview/` — server-side entity/relation sketch + `validation_errors` (no RDF in UI)
- `GET /data/ocr-documents/<uuid>/events/` — SSE stream of `{status, processing_progress}` (browser clients without Bearer on EventSource typically rely on polling the detail endpoint instead)
- `POST /data/ocr-documents/<uuid>/retry/` — staff-only requeue
- Chunked uploads (standalone ingestion): `POST /data/ocr-chunk-uploads/` (init JSON body), `POST /data/ocr-chunk-uploads/<uuid>/append/` (multipart `chunk`), `POST /data/ocr-chunk-uploads/<uuid>/complete/` → creates `Media` + OCR job (same signal-driven pipeline as multipart upload)
- Tabular (CSV / `.xlsx`): `POST /data/tabular-import-jobs/` (multipart file + provenance fields), `GET/PATCH /data/tabular-import-jobs/<uuid>/` (mapping + `row_review_state`), `GET /data/tabular-import-jobs/<uuid>/compile-preview/`

**Dataset submissions (prefix: `/api/v1/data/dataset-submissions/`, app `apps/dataset_submissions`, spec #152):**
- `POST /` — multipart upload of one `.ttl` (`file`, `title`, `description`, `institution`, `licence` IRI from `DATASET_ALLOWED_LICENCES`, `rights_statement`, `contains_sensitive`); optional `resubmission_of` (uuid of the contributor's own `VALIDATION_FAILED`/`REJECTED` submission; 400 unknown, 403 not yours, 409 wrong status); requires accepted contributor terms; throttled (`dataset_upload`). Returns the submission with its validation report (`PENDING_REVIEW` or `VALIDATION_FAILED`). 413 oversized (`DATASET_MAX_UPLOAD_BYTES`), 409 duplicate bytes.
- `GET /` (own only, newest first), `GET /{id}/`, `GET /{id}/download/` (`text/turtle` attachment) — owner or moderator (staff / Moderators group); others get 403.
- `GET /queue/` (moderators only: `PENDING_REVIEW` + `APPROVED` + `IMPORT_FAILED`, oldest first, paginated; `VALIDATION_FAILED` never listed). `POST /{id}/reject/` (moderators only; JSON/form `reason` required, 400 if missing or blank; `PENDING_REVIEW` -> `REJECTED` via `transition()`, 409 from any other status; the contributor reads `rejection_reason` on their detail). Non-moderators get 403. `POST /{id}/approve/` (moderators only; JSON body may carry `acknowledged_existing`, enforced, see Existing subjects below): 403 for the submission's own contributor, 409 if flagged sensitive or not `PENDING_REVIEW`; `PENDING_REVIEW` -> `APPROVED`, then `importer.import_submission` loads the original into `{DATASET_GRAPH_NAMESPACE}{uuid}` (replace: clear + insert, never the public graph), checks the graph triple count against `triple_count`, writes minimal provenance (opaque contributor IRI, institution, licence, id, SHA-256, approval time) to the provenance partition graph `.../prov/submission-<uuid>`, runs the catalog-sync hook `catalog_sync.sync_catalog` (see Catalog sync below; runs in the same DB transaction as the status change) and moves to `IMPORTED` with `graph_iri`. Any error -> `IMPORT_FAILED` with the error in the event note; the response is still 200 with the submission (check `status`). `POST /{id}/retry-import/` (moderators; same guards as approve: not the contributor, not sensitive; 409 unless `IMPORT_FAILED` or `APPROVED`) re-approves (from `IMPORT_FAILED`) and re-runs the import; replace semantics make it converge. A submission left `APPROVED` because the process died between approval and import is shown in the queue, and retry-import runs the import for it without a second `APPROVED` transition (under a row lock).
- Status changes only via `transitions.transition(submission, new_status, actor, note, **fields)` (locks row, checks the table, writes one `DatasetSubmissionEvent`; 409 on invalid). Events are append-only. Validation steps live in `validation.STEPS`. Originals are stored privately at `submissions/<id>/original.ttl` (bundle storage root). Errors are `{"error", "details"}`.
- **Catalog sync on approval (ticket #161, `catalog_sync.sync_catalog`)** runs inside the `APPROVED -> IMPORTED` transaction (an exception rolls back and gives `IMPORT_FAILED`). Subjects typed with one of the seven classes (`hg:ArchitecturalStructure`, `hg:BuddhistMonument`, `hg:Festival`, `hg:Deity`, `crm:E21_Person`, `hg:Guthi`, `hg:RitualEvent`) and an IRI `resource/<key>/<token>` whose key matches the class become published rows (`status=accepted`, `access_tier=public`, `source` = one `DataSource` per submission with `pid` = graph IRI and `license_iri` = the dataset licence). Row resolution: `LodExternalIdentity` for the IRI, else an all-digit token naming an existing pk (update), else create with an auto pk and bind the IRI (`import_pass="dataset_submission"`). Object-valued predicates between catalog subjects become accepted `relationship.<registry slot key>` `HeritageAssertion`s (`contributed_by="dataset:<uuid>"`; slot keys come from reversing `get_effective_registry_payload()`). Only fields present in the file are overwritten; unknown enum values are logged and skipped. Re-import is idempotent. The public IRI of a created row stays pk-derived (`hg-<key>-<pk>`, or the Wikidata QID); the contributor's IRI resolves only through `LodExternalIdentity` and the named graph. Validation stores `catalog_preview` (`[{iri, key, label, action: create|update}]`) in the report. `DataSource.license_iri` drives the public record's `license` line (blank keeps the old CC BY 4.0 CAIR-Nepal text). Tests: `apps/dataset_submissions/tests/test_catalog_sync_api.py`.
- **Existing subjects (ticket #162)**: validation step `existing_subjects_step` fills `report["existing_subjects"]` with `[{subject, source: "catalog"|"graph", detail}]` for each subject IRI that passed the namespace/IRI check and (a) resolves to a catalog row via `catalog_sync.find_row` (`source: catalog`) or (b) is a subject in any named graph except the submission's own (`source: graph`; chunked `VALUES` SPARQL, 50 IRIs per query; `detail` lists the graphs). Warnings only: `conforms` is unaffected. If the store query raises, `report["existing_check"]` is `{"ok": false, "error": ...}` (default `{"ok": true, "error": null}`) and validation still passes; the graph check is then treated as unknown. `approve` (not `retry-import`) returns 400 `{"error": "existing_subjects_unacknowledged", "details": {message, count, existing_subjects, existing_check_ok}}` with no state change unless the body has `acknowledged_existing` true, whenever the report lists existing subjects or `existing_check.ok` is false; the APPROVED event note then reads e.g. `Approved. Acknowledged 2 existing subjects` (plus `Acknowledged that the existing-subject check could not run`). Catalog rows are updated, not duplicated (#161 sync). Tests: `tests/test_existing_subjects_api.py`.
- **Review hardening (post-review fixes):** (1) `emit_datasource_rdf` escapes literals (backslash, quote, LF, CR, tab) and percent-encodes characters that could end an IRI, so contributor-controlled titles cannot inject triples. (2) `DataSource.datacite_creator` is the submitting institution; a contributor's personal name is never published. (3) `EventSerializer.get_actor` shows only "Moderator" / "System" to non-moderators; moderators and staff see the real actor. (4) Duplicate uploads: constraint `uniq_live_dataset_sha256` (unique `sha256` where status is SUBMITTED, PENDING_REVIEW, APPROVED, IMPORTED or IMPORT_FAILED) backs the 409 check; an `IntegrityError` in `create_submission` becomes the same `duplicate_file` 409. `VALIDATION_FAILED` and `REJECTED` are terminal, so resubmitting after those stays allowed. (5) `DATASET_PARSE_TIMEOUT_SECONDS` is a budget for the whole validation: the parser checks it per triple and `validate_turtle` checks it before each step (`validation_timeout` error). pyshacl cannot be interrupted mid-run, so one very large file can still exceed the budget inside the SHACL step; the triple cap (`DATASET_MAX_TRIPLES`) is the mitigation. (6) Concurrency: the test DB is SQLite where `select_for_update` is a no-op, so tests cover the sequential second approve (409, one import) rather than a threaded race. Views log approve/reject/retry and import failures (user ids only, no PII).
- **Unpublish (ticket #163, ops only, no HTTP endpoint):** `python manage.py unpublish_dataset <submission_uuid> [--dry-run | --yes]` (`apps/dataset_submissions/management/commands/unpublish_dataset.py`). Drops the named graph and provenance graph (store failure = `CommandError`), sets rows created only by this submission to `status=draft` (tracked in `DatasetCreatedRow`, written by `catalog_sync` at creation; a row whose `source` moved to a later dataset, and rows of submissions imported before tracking, are left alone), and sets its accepted `dataset:<uuid>` assertions to `superseded`. Submission, file and events are untouched and stay `IMPORTED`; the audit trail is the ops log (no transition fits). Idempotent. Rationale in `DATASET_SUBMISSION_MAPPING.md` section 11. Tests: `tests/test_unpublish_command.py`.
- **Final surface (ticket #168):** endpoints above under `/api/v1/data/dataset-submissions/` (`POST /`, `GET /`, `GET /{id}/`, `GET /{id}/download/`, `GET /queue/`, `POST /{id}/approve/`, `/{id}/reject/`, `/{id}/retry-import/`); UI routes `/contribute/dataset` and `/moderation`, `/moderation/[id]`; command `unpublish_dataset`; settings `DATASET_MAX_UPLOAD_BYTES`, `DATASET_MAX_TRIPLES`, `DATASET_PARSE_TIMEOUT_SECONDS`, `DATASET_GRAPH_NAMESPACE`, `DATASET_ALLOWED_LICENCES` (settings only), `THROTTLE_DATASET_UPLOAD` (default `20/day`). Docs: `documentation/contribution/DATASET_UPLOAD_GUIDE.md` (contributors), `DATASET_MODERATION_GUIDE.md` (moderators), `DATASET_SUBMISSION_MAPPING.md` (mapping), `DATASET_PILOT_NOTES.md` (pilot log template; the real Bhaktapur dataset has not been run yet, a human fills it). Glossary: `GLOSSARY.md` ("Dataset submission"). Full-flow tests of the shipped sample, including the RDF-sync projection into `graph/public` and removal by unpublish, and a byte-identity check of the UI sample copy: `tests/test_sample_flow.py`.
- **Deployment gotchas (dataset submissions):** (1) the original `.ttl` files live under `BUNDLE_STORAGE_ROOT` (`submissions/<id>/original.ttl`, private); that directory must be a persistent volume that survives deploys, or downloads and retry-import break. (2) Oxigraph must be reachable from the backend only (never expose it or its update endpoint publicly); `ALLOWED_HOSTS` and store URLs are unchanged. (3) The `Moderators` group must exist: run `python manage.py setup_roles` after deploy. (4) New env vars are all optional (`DATASET_*`, `THROTTLE_DATASET_UPLOAD`); apply migrations `dataset_submissions` 0001/0002/0003 and `cidoc_data` 0027 (0003 adds a partial unique constraint; it fails if two live submissions already share a SHA-256, so resolve those first). (5) Public projection needs `RDF_SYNC_ENABLED`; if it was off during import, run `rdf_rebuild`.

**In-app assistant (prefix: `/api/v1/assistant/`, public; requires `OPENROUTER_API_KEY` on the server):**
- `POST /api/v1/assistant/chat/` — grounded chat: `heritage_graph/apps/assistant/grounding/site.md` plus public discovery search excerpts (see `retrieval.py`). OpenAPI: `specs/003-grounded-chatbot/contracts/openapi-assistant-chat.v1.yaml`
- **LLM:** [OpenRouter](https://openrouter.ai/) OpenAI-compatible API (`openai` Python client, base URL `https://openrouter.ai/api/v1`). **Cost tiers** (server-side heuristics in `apps/assistant/services/routing.py`): `OPENROUTER_MODEL_FAST`, `OPENROUTER_MODEL_STANDARD` (required), `OPENROUTER_MODEL_PREMIUM`. Optional `OPENROUTER_HTTP_REFERER` / `OPENROUTER_X_TITLE` for OpenRouter app headers.
- **OCR / Vision** still uses `ANTHROPIC_API_KEY` (direct Anthropic) in `document_processing` — not OpenRouter.
- **Ops:** each user turn calls OpenRouter; log at **INFO** only `tier` + `model` (see `chat_completion.py`), not full prompts. Rate-limit or cap at the edge if exposed publicly

**Auth:**
- `POST /api/token/`, `POST /api/token/refresh/`, `POST /api/dev/login/`: `/api/token/*` is development only (`PASSWORD_AUTH_PATHS_ENABLED`). Dev login is gated by `APP_ENV` (`apps/heritage_data/dev_auth_utils.py`): development = `DEBUG` + `HERITAGEGRAPH_DEV_AUTH`; staging = flag + non-empty `DEV_AUTH_ALLOWED_EMAILS` (allowlisted emails or `@domain` only); production (also forced by `DJANGO_ENV=production`) = never. Not routed (404) when off. `python manage.py seed_dev_users` seeds fixed mock identities (`developer@localhost` admin, `curator@localhost`, `researcher@localhost`; table in `apps/heritage_data/dev_identities.py`, UI list in `src/lib/dev-identities.ts`); roles only come from the seed, never from the login endpoint.
- Public registration, Djoser `auth/*` and password reset are removed; Google is the only public login. Django admin password login is unchanged.

### Frontend Routes — Main app (`heritage_graph_ui`, port 3000)

- `/` — **public landing page** (hero + search, browse-by-category grid, featured records, provenance steps, contribute callout; works signed in or out, never redirects; section components in `src/components/landing/`). Category and featured data come from the public discovery API; if it is unreachable each section shows an inline error. The public navbar (`components/site-nav.tsx`, `landing` variant, shared by every `(site)` page) has a solid CTA: "Sign in" signed out, "Go to dashboard" signed in. The Nepali locale falls back to English per key (`src/i18n/request.ts` merges `en.json` under the active locale). Landing slugs and search map to routes through `src/lib/landing-routes.ts`; English copy lives under `landingHome` in `messages/en.json`.
- `/unesco` — **public UNESCO entry experience** (unlinked from navigation) (long-scroll editorial; works signed out). Facts come from `src/lib/unesco/ground-truth.ts`, photography from `src/data/unesco-imagery.json` (regenerate with `node scripts/freeze-unesco-imagery.mjs`). **Never render `node.unescoStatus` or UNESCO claims found in graph `rdfs:comment` literals** — both assert "World Heritage Site" on individual monument zones, and on Nyatapola Temple and the city of Bhaktapur, which are not zones at all. Resolve status through `src/lib/unesco/status.ts` instead.
- `/dashboard` — dashboard home (authenticated shell); moved off `/` in the 2026-08 entry redesign
- `/preview/entry-a`, `/preview/entry-b` — the two compositional directions the entry was chosen from; `noindex`, retained for comparison and safe to delete
- `/knowledge/<domain>` — knowledge base (entity, person, location, event, period, tradition, source)
- `/knowledge/<domain>/view/<id>` — **public, server-rendered entity page** (spec #121, T5). Lives in the `(entity)` route group (shares the root layout; `(entity)/layout.tsx` picks the workspace shell when signed in and the public `(site)` shell when anonymous). `page.tsx` fetches the `page/` action server-side with `cache: 'no-store'` and the viewer's bearer token and cookies (`lib/knowledge/entity-page-server.ts`); backend 404 becomes `notFound()`. Sections render from the type-keyed map in `components/knowledge/entity-page/section-map.tsx` (header, signals, facts; unknown types are skipped). Signed-in users also get the existing discussion/forks/history/assertions tabs (`page-client.tsx`) beneath the overview; domains without a page action (`entity`, non-CIDOC) keep the old view. Strings: `entityPage` in `messages/{en,ne}.json`. Note: `knowledge/structure/view/[id]` and `knowledge/entity/view/[id]` are dedicated routes in `(dashboard)` that shadow this one and are not yet migrated.
- `/contribute/<domain>` — contribution forms (add `?id=<recordId>` to edit an existing CIDOC record). Every form asks for the source (a registered DataSource, or a citation and its kind) and the contributor's confidence; a record with no source cannot be accepted. Registry slots with no column (links, some values) travel in the revision as `_links` / `_values`, are listed by name on the review page, and become `HeritageAssertion` rows on acceptance (`heritage_graph/apps/cidoc_data/registry_slots.py`); unknown keys get a 400. Link fields whose range has no record type (Actor, TimeSpan, …) are taken as text.
- `/contribute/dataset` — **dataset upload (Turtle)** (behind the contribute `RequireAuth` layout; linked from the `/contribute` hub; `/contribute/agent` redirects here). Form: title, description, institution, licence (3 CC IRIs), optional rights statement, contains-sensitive flag, `.ttl`-only file. Posts multipart to `POST /api/v1/data/dataset-submissions/` (201 even when validation fails; errors `{error, details}`), then renders the validation report. Sample at `public/samples/sample_bhaktapur.ttl` (copy of the backend fixture). Reusable pieces: `ValidationReport` / `SubmissionStatusLabel` (`src/components/contribute/dataset/ValidationReport.tsx`), `DatasetRequirements`, and `src/lib/dataset-submission/` (types, constants incl. `STATUS_LABELS`, `report.ts` grouping helpers, `upload.ts`). Component tests use Vitest + testing-library with a per-file `// @vitest-environment jsdom` docblock.
- `/contribute/pattern/<slug>` — guided **semantic workflows** (`tools/semantic-patterns.yaml`; registry key as slug)
- `/moderation` and `/moderation/[id]` — **dataset moderation** (moderators only, gated client-side by `ModeratorGate` via `useUserRoles().isModerator`; the API stays authoritative; sidebar link under Curation; the old `/moderate` stub is removed). Queue from `GET .../dataset-submissions/queue/` (warning markers come from per-row detail fetches because queue rows carry no flags). Detail shows metadata, sensitive banner (Approve disabled, "cannot be approved in v1"), `ValidationReport`, `CatalogPreviewTable` (records to be published), existing-record warning with the acknowledgement checkbox that gates Approve (`acknowledged_existing`), Reject (reason required), Retry import, event history, Download TTL. A failed import is HTTP 200 with status `IMPORT_FAILED`; the UI shows the last event note. Components in `src/components/moderation/`, API helpers in `src/lib/dataset-submission/api.ts`, i18n namespace `datasetModeration`.
- `/curation/contributions` — moderation queue
- `/curation/activity` — activity log
- `/curation/review` — triaged epistemic review queue
- `/curation/projects-review` — contributor project dossiers in `in_review`
- `/curation/review/<id>` — three-panel review workspace (triage strip uses workspace payload)
- `/curation/schema-extensions` — schema extension proposals (authors + moderators)
- `/contribute/entity-proposal` — propose canonical identity clusters (contributors)
- `/contribute/relationship-proposal` — propose binary relationship assertions (contributors); draft load via **`?id=<uuid>`**; optional URL hints **`subjectType`**, **`objectType`**, **`subjectId`**, **`objectId`**, **`predicateCode`**, **`temporal`** (for deep-links from semantic pattern steps)
- `/curation/kg-proposals` — moderate submitted entity and relationship proposals (moderators)
- `/curation/conflicts` — conflict resolution queue
- `/curation/dashboard` — reviewer dashboard
- `/community/contributors` — contributor list
- `/graphview` — graph visualization
- `/atlas` — redirects to `/heritage-museum?lens=map`, carrying `?selected=`/`?source=` so cited atlas links land on the same record
- `/heritage-museum` — the **Heritage Museum and Atlas as one page**: one collection, two lenses — **Exhibit** (whole photograph, label, sourced record panel, story) and **Map** (Leaflet map of Nepal in baked relief, `public/atlas/`; terrain/streets, Nepal/valley, colour by kind or period, lines with distances to located connections). The record, search, kind and period filters stay across lenses; one record panel (`components/museum/RecordPanel.tsx`) shows where (coordinates, region, altitude from the baked grids, or *no location of its own — within X* for borrowed points), when, what is at it, connections with distance and provenance, places within 15 km, and sources with a provenance tier (`lib/heritage-museum/provenance-tier.ts`: imported / reviewed / curated / in review — Wikidata imports are never badged reviewed). State lives in `lib/heritage-museum/museum-state.ts` and the URL: `?source=demo|live&node=<id>&lens=exhibit|map&kind=&era=&q=`; old `?view=` (including timeline/graph, which open the exhibit) and `?selected=` links still resolve. Opens on the illustrated **demo corpus** by default (`?source=live` or the source switch loads the live graph) at the best-connected photographed record. The demo corpus is the 46 curated sites (`src/data/heritage-demo.json`) plus about 385 records frozen from the reviewed knowledge graph (`src/data/heritage-demo-kg.json`, `npm run freeze:kg` / `check:kg` with the backend up): labels incl. Nepali, cited descriptions, licensed photos, own coordinates only, dates, typed links and each record's source; records naming a curated site of the same kind are folded into it. `/api/heritage-demo` serves both. Keyboard: 1–2 lenses, `/` search, ←/→ previous/next, Esc ends a walk through time. Collection shared with stories via `lib/heritage-museum/use-heritage-collection.ts`.
- `/platform-admin` — In-app user and reviewer role management (staff / expert curator)

### Frontend Routes — Public landing app (`heritage_graph_landing`, port 3001 locally, 3000 in Docker)

Separate deployment; reads the public API only (anonymous, no auth, no curator code) and links out to the curator app by URL. Every count, card and record comes from the API; nothing is hardcoded.

- `/` — hero + search, featured record and one rail per category (from `public/records/`), provenance section, contribute callout. Server-rendered per request (`force-dynamic`); backend reads are cached.
- `/explore` — server-rendered search, category tabs with counts and pagination over `public/records/`; state lives in the URL (works without JavaScript).
- `/how-it-works` — public explainer: animated record and reviewer journeys, the seven ways to contribute, the role ladder, and how to become a reviewer, moderator or admin. Content in `src/lib/how-it-works.ts`; notes in `documentation/contribution/PLATFORM_WORKFLOWS.md`.
- `/heritage/<Wikidata id or hg- reference>` — the record page, read from `public/records/<ref>/`; `/view/<category>/<pk>` redirects to it. Full data, deployment and gotchas: `documentation/deployment/LANDING_SITE.md`.
- `/api` — human docs for the public API (endpoint cards with example requests, link to `/schema/public/`).
- `/view/[resource]/[id]` — public record page (`resource` is a category key, e.g. `monuments`); shows the record plus a related-records panel from `related/` when it returns groups, and a link to the record's graph view in the curator app. Unknown or unpublished records render a 404.
- Navbar: the six categories link to filtered `/explore`; the primary **Curator access** button (and the contribute callout) links to `NEXT_PUBLIC_APP_URL`.
- **Chat widget** (`src/components/chat/ChatWidget.tsx`, mounted in the root layout): anonymous `POST {API}/api/v1/assistant/chat/` from the browser via `src/lib/assistant-client.ts`. Needs `OPENROUTER_API_KEY` on the backend and the landing origin in the backend's `CORS_ALLOWED_ORIGINS`.
- **Env vars are build-time** (`NEXT_PUBLIC_*` is inlined by `next build`): `NEXT_PUBLIC_API_URL` (public API base, no trailing slash) and `NEXT_PUBLIC_APP_URL` (curator app). Compose passes them as Dockerfile build args; changing them requires a rebuild. Server-rendered pages also fetch from `NEXT_PUBLIC_API_URL`, so it must be reachable from the landing container as well as the browser.
- Deployment: `heritage_graph_landing/Dockerfile` (multi-stage, non-root `nextjs`, standalone output, healthcheck on `/`); compose service `landing`.

---

## 🐳 Docker Services

| Service | Image | Internal Port | Traefik Route |
|---------|-------|--------------|---------------|
| `postgres` | postgres:16-alpine | 5432 | — (internal) |
| `redis` | redis:7-alpine | 6379 | — (internal, Celery broker) |
| `traefik` | traefik:latest | 80, 443, 8080 | `traefik.localhost` |
| `backend` | custom (Dockerfile.backend, runtime-lean target) | 8000 | `backend.localhost` |
| `frontend` | custom (heritage_graph_ui/Dockerfile) | 3000 | `frontend.localhost` |
| `landing` | custom (heritage_graph_landing/Dockerfile, standalone Next.js build) | 3000 | `landing.localhost` |
| `oxigraph` | ghcr.io/oxigraph/oxigraph | 7878 | — (internal RDF/SPARQL) |
| `kgmaintenance` | backend image, `kg_maintenance --loop` | — | — (Coolify/Dokploy: outbox drain + orphan purge) |

---

## 🔄 Celery & Async Task Processing

**Status:** Infrastructure present; **OCR worker suspended** in active Docker compose.

HeritageGraph uses **Celery + Redis** when async tasks are enabled:
- Broker: Redis (`redis://localhost:6379` in dev, env-based in prod)
- Result backend: Redis (separate database)
- Development: `CELERY_TASK_ALWAYS_EAGER=True` (tasks run synchronously for debugging)
- Production: OCR `ocr-worker` service is **not** in the active stack (`OCR_ENABLED` defaults false)

**Key Files:**
- `heritage_graph/celery_app.py` — Celery app initialization
- `heritage_graph/settings/base.py` — Celery configuration
- `requirements.txt` — `celery`, `redis` dependencies
- `requirements-ocr.txt` — Heavy OCR-specific dependencies (separate)

---

## 📄 OCR & Document Processing Pipeline

**Status:** ⚠️ **Suspended** — `OCR_ENABLED` defaults false; `ocr-worker` removed from active compose. See [`documentation/pipelines/OCR.md`](documentation/pipelines/OCR.md).

**Purpose:** Automatically extract and structure text from uploaded documents (PDFs, images, handwritten notes, stone inscriptions) to pre-populate heritage contribution forms.

**How It Works:**
1. User uploads document via `POST /data/api/form-submit/` or `POST /data/cultural-entities/`
2. Signal fires: `Media` created → `on_media_upload()` handler triggersautomatically
3. Creates `UploadedDocument` record with status='pending'
4. Queues Celery task: `classify_and_route_document(doc_id)`
5. Classifier determines document type (PDF digital/scanned, printed image, handwritten, stone inscription)
6. Routes to appropriate OCR engine:
   - **Digital PDFs** → `pdfplumber` (direct text extraction, no OCR)
   - **Printed Devanagari** → `Tesseract 5` (primary) + `EasyOCR` (fallback)
   - **Handwritten** → `TrOCR` (transformer-based HTR)
   - **Stone inscriptions** → `Claude Vision` (LLM rescue for difficult cases)
7. Task: `extract_structured_fields()` runs NER extraction → parses entities (PERSON, LOCATION, DATE, ARTIFACT, EVENT, TRADITION)
8. Task: `map_fields_to_form()` maps entities to form field structure
9. Result stored in `ExtractedField` records (ready for form pre-population)

**Models** (in `heritage_graph/apps/document_processing/models.py`):
- `UploadedDocument` — Main document record (document_type, status, raw_text, classification_confidence, processing timestamps)
- `DocumentPage` — Per-page OCR text + confidence score
- `OCRResult` — Engine-specific results audit trail (pdfplumber/tesseract/easyocr/trocr/claude_vision)
- `ExtractedField` — NER-extracted entities for form pre-population (field_name, field_value, confidence, vocabulary_match_score)

**Database Tables:**
- `document_processing_uploaded_document`
- `document_processing_document_page`
- `document_processing_ocr_result`
- `document_processing_extracted_field`

**Celery Tasks** (skeleton implementations in `heritage_graph/apps/document_processing/tasks.py`):
- `classify_and_route_document()` — Main pipeline entry, routes to engine
- `extract_text_pdfplumber()` — Digital PDFs (direct text)
- `extract_text_tesseract()` — Printed Devanagari (primary)
- `extract_text_easyocr_fallback()` — Multi-script fallback
- `extract_text_trocr()` — Handwritten HTR
- `vision_rescue_task()` — Claude Vision for inscriptions (per-document cap)
- `extract_structured_fields()` — NER extraction (Instructor + Claude)
- `map_fields_to_form()` — Entity → form field mapping
- `cleanup_failed_documents()` — Periodic cleanup

**Django Admin:**
- Accessible at `/admin/document_processing/`
- Color-coded status badges (pending/processing/completed/failed)
- Searchable, filterable document list
- Bulk actions: Retry failed, Delete results

**Environment Variables** (see `.env.example`):
- `CELERY_BROKER_URL` — Redis connection
- `CELERY_RESULT_BACKEND` — Redis result storage
- `OCR_ENABLED` — Enable/disable pipeline
- `TESSERACT_PATH` — Path to tesseract binary
- `ANTHROPIC_API_KEY` — Claude Vision API key
- `OCR_CONFIDENCE_THRESHOLD` — Min confidence (default: 0.6)
- `OCR_MAX_PAGES_PER_DOCUMENT` — Max pages to process
- `OCR_CLAUDE_VISION_MAX_CALLS_PER_DOCUMENT` — Cost control (default: 1)

**API Endpoint** (TODO - Phase 4):
- `GET /data/documents/<doc_id>/extracted-fields/` — Returns pre-filled form structure

**Next Steps (Phase 2+):**
- [ ] Implement classifier logic (document type detection)
- [ ] Implement OCR engines (pdfplumber, Tesseract, EasyOCR, TrOCR, Claude Vision)
- [ ] Implement NER extraction (Instructor + Claude)
- [ ] Deploy API endpoint for form pre-population
- [ ] Create frontend integration (show pre-filled forms with confidence badges)
- [ ] Add monitoring & logging
- [ ] Unit tests & end-to-end testing

**Documentation:**
- [`documentation/pipelines/OCR.md`](documentation/pipelines/OCR.md) — OCR pipeline architecture, implementation guide, and troubleshooting

---

## Gated gallery media

- `heritage_data.Media.access_tier` defaults to `restricted` on the field; existing rows were restricted by migration 0034.
- Files live in private storage (`GALLERY_MEDIA_PRIVATE_ROOT`, default `<repo>/private_media/gallery`), never under the public `MEDIA_ROOT`. The storage has no URL.
- Single endpoint: `GET /api/v1/data/gallery-media/<id>/file/` and `.../derivatives/<name>/` (`apps/heritage_data/gallery_media.py`, `gallery_views.py`). Effective visibility = media tier public AND parent CIDOC entity visible (owner/staff bypass); otherwise 404. Responses are `Cache-Control: private, no-cache` and vary on Authorization/Cookie.
- Hand-off: set `GALLERY_MEDIA_ACCEL_PREFIX=/_gallery_private/` to answer with `X-Accel-Redirect` (see `infra/nginx/gallery-media.conf`); unset = Django streams the file (dev/test).
- Existing files: run `python manage.py move_gallery_media_private` (idempotent; migration 0034 also tries it best-effort). Block `/media/heritage_media/` at the web server until done.
- `MetaData.media` JSON is a display-only legacy fallback (`legacy_media_fallback`), inherits the parent's visibility, not enforced.

## 🧪 Testing

- Platform E2E: `make test-e2e` (see [`tests/README.md`](tests/README.md))
- Backend unit: `cd heritage_graph && python manage.py test apps.cidoc_data`
- Frontend: No test framework configured yet
- Landing + public API smoke (plain HTTP, against a running API and landing app): `python tests/run_landing_smoke.py`, see [`tests/README.md`](tests/README.md)
- Docker validation: `docker compose config --quiet`

---

## 📚 Related Documentation

| File | Purpose |
|------|---------|
| [`documentation/contribution/FORMS.md`](documentation/contribution/FORMS.md) | **How forms work** — registry-driven **`OntologyForm`**, semantic patterns |
| [`documentation/contribution/CONTRIBUTION_FLOW.md`](documentation/contribution/CONTRIBUTION_FLOW.md) | Contribution pipeline (form → review → graph), endpoints, de-fragmentation record |
| [`documentation/contribution/CONTRIBUTION_UI_REPORT.md`](documentation/contribution/CONTRIBUTION_UI_REPORT.md) | Contribution UI audit + live functionality verification matrix |
| [`documentation/auth/AUTH.md`](documentation/auth/AUTH.md) | Authentication — NextAuth + Google OAuth + Django verification |
| [`documentation/auth/AUTH_GUIDE.md`](documentation/auth/AUTH_GUIDE.md) | How to add new OAuth providers |
| [`documentation/api/VERSIONING.md`](documentation/api/VERSIONING.md) | API versioning (`/api/v1/...`) |
| [`documentation/testing/TESTING.md`](documentation/testing/TESTING.md) | E2E tests and validation (`make test-e2e`) |
| `CLAUDE.md` | Coding conventions for AI agents |
| [`documentation/developer/SKILLS.md`](documentation/developer/SKILLS.md) | Feature capabilities matrix |
| `ARCHITECTURE.md` | System design, data flow, component relationships |
| [`documentation/developer/CONVENTIONS.md`](documentation/developer/CONVENTIONS.md) | Code style and file organization |
| [`documentation/TROUBLESHOOTING.md`](documentation/TROUBLESHOOTING.md) | Known issues and debugging |
| [`documentation/i18n/TRANSLATION.md`](documentation/i18n/TRANSLATION.md) | i18n workflow |
| [`documentation/deployment/DEPLOYMENT.md`](documentation/deployment/DEPLOYMENT.md) | Production deployment |
| [`documentation/pipelines/OCR.md`](documentation/pipelines/OCR.md) | OCR pipeline (suspended) |
| [`specs/007-entity-relationship-proposals/README.md`](specs/007-entity-relationship-proposals/README.md) | Entity & relationship proposals (007) |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Contributor instructions |
