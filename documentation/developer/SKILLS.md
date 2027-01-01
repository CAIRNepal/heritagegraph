# SKILLS.md — Feature Capabilities Matrix

> **Purpose:** This file maps every feature in HeritageGraph to the exact files that implement it. When an AI agent needs to work on a feature, it can look up exactly which files to read and modify.

---

## How to Use This File

Each feature is listed with:

- **Status:** `Working` | `Partial` | `Planned` | `Has Issues`
- **Backend files:** Django models, views, serializers, URLs involved
- **Frontend files:** React pages, components, hooks involved
- **Config files:** Docker, env vars, or infra files involved

---

## Authentication & Authorization

### Command line sign-in and API tokens — Working

- OAuth device flow with approval on `/device`; scoped, expiring `hgu_` tokens, listed and revoked on `/account`.
- Code: `apps/users/tokens.py`, `token_auth.py`, `token_views.py`; tests: `apps/users/test_api_tokens.py`.

### Google OAuth Login — Working

| Layer | Files |
|-------|-------|
| Backend auth class | `heritage_graph/apps/heritage_data/authentication.py` → `GoogleTokenAuthentication` |
| Backend DRF config | `heritage_graph/settings/base.py` → `REST_FRAMEWORK.DEFAULT_AUTHENTICATION_CLASSES` |
| Frontend NextAuth | `heritage_graph_ui/src/lib/auth.ts` → `authOptions` with Google provider |
| Frontend API route | `heritage_graph_ui/src/app/api/auth/[...nextauth]/route.ts` |
| Frontend session | `heritage_graph_ui/src/app/SessionProvider.tsx` |
| Frontend middleware | `heritage_graph_ui/src/middleware.ts` (gates `/curation`, `/platform-admin`, `/account`, etc.) |
| Type definitions | `heritage_graph_ui/types/next-auth.d.ts` |
| Env vars needed | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `NEXTAUTH_SECRET` |

### User Registration — Working

| Layer | Files |
|-------|-------|
| Backend view | `heritage_data/views.py` → `RegisterView`, `SimpleRegisterView` |
| Backend serializer | `heritage_data/serializers.py` → `RegisterSerializer` |
| Backend URL | Removed: public registration is closed (Google is the only public login) |

### JWT Token Management — Working

| Layer | Files |
|-------|-------|
| Obtain token (dev only, 404 in production) | `POST /api/token/` → SimpleJWT `TokenObtainPairView` |
| Refresh token | `POST /api/token/refresh/` → SimpleJWT `TokenRefreshView` |
| Blacklist token | `POST /data/blacklist/` → `BlacklistTokenView` |

### User Profiles — Working

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `UserProfile` (80+ profile fields) |
| Backend view | `heritage_data/views.py` → `UserProfileDetailView` |
| Backend serializer | `heritage_data/serializers.py` → `UserProfileSerializer` |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/account/page.tsx` |
| Frontend component | `heritage_graph_ui/src/components/nav-user.tsx` → auto-init via backend POST |

---

## Heritage Data Contribution

### Legacy Submission Flow — Working (being superseded)

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `Submission` (80+ CharFields) |
| Backend views | `heritage_data/views.py` → `SubmissionCreateView`, `SubmissionFormView` |
| Backend serializer | `heritage_data/serializers.py` → `SubmissionSerializer`, `FullSubmissionSerializer` |
| Frontend form | Legacy API only — no `places/` route (use ontology forms under `contribute/location/`, etc.) |

### New Cultural Entity Flow — Working

| Layer | Files |
|-------|-------|
| Backend models | `heritage_data/models.py` → `CulturalEntity`, `Revision`, `Activity` |
| Backend viewset | `heritage_data/views.py` → `CulturalEntityViewSet` |
| Backend serializers | `heritage_data/serializers.py` → `CulturalEntityCreateSerializer`, `CulturalEntityDetailSerializer` |
| Backend URL | `/data/cultural-entities/` (router-registered) |
| Frontend contribute | `heritage_graph_ui/src/app/(dashboard)/contribute/entity/` |
| Frontend edit | `heritage_graph_ui/src/app/(dashboard)/contribute/entity/edit/` |
| Frontend revise | `heritage_graph_ui/src/app/(dashboard)/contribute/entity/revise/` |
| Frontend knowledge | `heritage_graph_ui/src/app/(dashboard)/knowledge/entity/` |

### CIDOC-CRM Domain Models — Working

**Full registry** (26 navigable types + `data_source` lookup): [`../ontology/ONTOLOGY.md`](../ontology/ONTOLOGY.md) §5. Registry keys ↔ Django models: `cidoc_data/cidoc_registry_keys.py`.

| Domain | Backend Model | Registry key | Frontend routes |
|--------|--------------|--------------|-----------------|
| Cultural entity | `heritage_data` → `CulturalEntity` | `entity` | `knowledge/entity/`, `contribute/entity/` |
| Person | `Person` | `person` | `knowledge/person/`, `contribute/person/` |
| Place | `Location` | `location` | `knowledge/location/`, `contribute/location/` |
| Historical event | `Event` | `event` | `knowledge/event/`, `contribute/event/` |
| Period | `HistoricalPeriod` | `period` | `knowledge/period/`, `contribute/period/` |
| Tradition | `Tradition` | `tradition` | `knowledge/tradition/`, `contribute/tradition/` |
| Source / document | `Source` | `source` | `knowledge/source/`, `contribute/source/` |
| Structure | `ArchitecturalStructure` | `structure` | `knowledge/structure/`, `contribute/structure/` |
| Iconography | `IconographicObject` | `iconography` | `knowledge/iconography/`, `contribute/iconography/` |
| Monument | `Monument` | `monument` | `knowledge/monument/`, `contribute/monument/` |
| Ritual | `RitualEvent` | `ritual` | `knowledge/ritual/`, `contribute/ritual/` |
| Festival | `Festival` | `festival` | `knowledge/festival/`, `contribute/festival/` |
| Production | `Production` | `production` | `knowledge/production/`, `contribute/production/` |
| Consecration | `Consecration` | `consecration` | `knowledge/consecration/`, `contribute/consecration/` |
| Enshrinement | `Enshrinement` | `enshrinement` | `knowledge/enshrinement/`, `contribute/enshrinement/` |
| Transfer of custody | `TransferOfCustody` | `transfer_of_custody` | `knowledge/transfer_of_custody/`, `contribute/transfer_of_custody/` |
| Deity, Guthi, Calendar, Caste, Syncretism | `Deity`, `Guthi`, `CalendarSystem`, `CasteGroup`, `SyncreticRelationship` | see ONTOLOGY.md | matching `knowledge/<key>/` |
| Kumari lifecycle | `KumariTenure`, `KumariSelection`, `KumariRetirement` | `kumari_*` | `knowledge/kumari_*/` |
| Provenance & identity | `HeritageAssertion`, `EntityCluster` | `assertion`, `entity_cluster` | `knowledge/…`, identity queue at `/curation/identity` |

### Semantic workflows & ontology registry — Working

Guided contributor paths and the LinkML-driven **`OntologyForm`** share the **schema registry** API; optional **RDF projection** materializes slot-aligned triples.

| Layer | Files |
|-------|-------|
| Canonical schema | `ontology/HeritageGraph.yaml`, `tools/ui-classmap.yaml`, `tools/ui-presentation.yaml`, `tools/contribute-hub.yaml`, **`tools/semantic-patterns.yaml`** |
| Registry build | `heritage_graph/apps/cidoc_data/ontology_builder.py`, **`heritage_graph/apps/cidoc_data/linkml_loader.py`**, `tools/linkml_generate_registry.py` |
| API | `GET /api/v1/cidoc/schema/registry/` → `OntologySchemaRegistryView` in `cidoc_data/views.py` |
| Frontend provider | `heritage_graph_ui/src/lib/ontology/OntologyProvider.tsx`, `load-registry.ts`, **`types.ts`** (`SemanticPattern`) |
| Forms | `heritage_graph_ui/src/components/ontology-form.tsx`, `contribute/page-client.tsx`, **`contribute/pattern/[slug]/page.tsx`** |
| RDF sidecar (optional) | `heritage_graph/settings/base.py` → `RDF_SYNC_ENABLED`, `RDF_ENDPOINT_URL`, `OXIGRAPH_STORE_PATH`; **`cidoc_data/rdf_signals.py`**, **`cidoc_data/rdf_entity_projection.py`** |
| SHACL (generated) | `tools/emit_minimal_shacl.py` → `ontology/shapes/generated-heritagegraph-minimal-shacl.ttl` |

### DBpedia Reconciliation — Working

| Layer | Files |
|-------|-------|
| Client | `graph/reconciliation/dbpedia.py` (exact `owl:sameAs` by Wikidata item, one resource, scored name search, Commons licence lookup) |
| Linking | `cidoc_data/dbpedia_enrichment.py`: identifier on the identity cluster, empty image and label fields filled with per-field provenance |
| Batch | `manage.py reconcile_dbpedia [--apply] [--kind] [--limit] [--candidates REF]` |
| Images by exact Q-ID | `manage.py apply_wikidata_images --snapshot FILE [--apply] [--limit]` |
| Images by source IRI (heidICON, DANAM code) | `manage.py apply_record_images --snapshot FILE [--apply] [--limit]` |
| Connectivity report | `manage.py report_connectivity [--json]` (`cidoc_data/connectivity_report.py`, read-only; tests `cidoc_data/test_connectivity_report.py`) |
| Text relation links | `manage.py link_text_relations [--apply --author U]` (`cidoc_data/text_relations.py`; tests `cidoc_data/test_text_relations.py`) |
| DANAM place links | `manage.py link_danam_places <import.nq> [--apply]` and the importer (`cidoc_data/danam_import/place_links.py`; tests `cidoc_data/test_danam_place_links.py`) |
| Curator API | `GET /cidoc/dbpedia/candidates/`, `POST /cidoc/dbpedia/link/` (`IsPrivilegedCurator`) |
| Public | `external_ids.dbpedia` and `external_ids.wikipedia` on `/cidoc/public/records/<ref>/`; shown in the landing record's "About this record" |
| Tests | `cidoc_data/test_dbpedia.py` (no network) |

### Search Service (typo-tolerant suggest, facets, retrieval) — Working

| Layer | Files |
|-------|-------|
| Service | `apps/search/services.py` (`suggest_matches`, `search`, `retrieve`, `vocabulary`) |
| Index | `apps/search/indexing.py`, `signals.py`, `manage.py search_reindex` |
| API | `GET /api/v1/search/`, `/search/vocabulary/`, `POST /search/click/`; browse filters on `/cidoc/public/records/` |
| AI | assistant retrieval, `mcp_server.py`, optional pgvector (`semantic.py`) |
| Tests | `apps.search`, golden set in `apps/search/fixtures/` |
| Reference | `documentation/developer/SEARCH_SERVICE.md` |

### Cross-Model Search — Working

| Layer | Files |
|-------|-------|
| Backend view | `cidoc_data/views.py` → `SearchViewSet` |
| Backend URL | `GET /cidoc/search/?q=<query>` |
| Searches across | Person (name, description), Location (name), Event (name) |

---

## Moderation & Curation

### Submission Review — Working

| Layer | Files |
|-------|-------|
| Backend view | `heritage_data/views.py` → `SubmissionReviewView` |
| Backend model | `heritage_data/models.py` → `ModerationRecord` |
| Backend permissions | `heritage_data/permissions.py` → `IsReviewer` |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/moderate/` |

### Contribution Queue — Working

| Layer | Files |
|-------|-------|
| Backend viewset | `heritage_data/views.py` → `ContributionQueueViewSet` |
| Backend action | `moderate` action (accept/reject with feedback) |
| Backend serializer | `heritage_data/serializers.py` → `ModerateEntitySerializer` |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/curation/contributions/` |

### Activity Log — Working

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `Activity` |
| Backend viewset | `heritage_data/views.py` → `ActivityViewSet` |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/curation/activity/` |

### Epistemic Review System — Working

A three-persona review workflow for expert-reviewed heritage claims with conflict resolution.

#### Reviewer Roles

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `ReviewerRole` (3 personas: community_reviewer, domain_expert, expert_curator) |
| Backend viewset | `heritage_data/views.py` → `ReviewerRoleViewSet` (my_role, assign actions) |
| Backend serializer | `heritage_data/serializers.py` → `ReviewerRoleSerializer`, `ReviewerRoleAssignSerializer` |
| Backend permissions | `heritage_data/permissions.py` → `IsCommunityReviewer`, `IsDomainExpert`, `IsExpertCurator` |
| Backend URL | `/data/reviewer-roles/`, `/data/reviewer-roles/my_role/`, `/data/reviewer-roles/assign/` |

#### Triaged Review Queue

| Layer | Files |
|-------|-------|
| Backend viewset | `heritage_data/views.py` → `ReviewQueueViewSet` (queue types: all, new_claims, conflicts, flagged, expiring) |
| Backend serializer | `heritage_data/serializers.py` → `ContributionQueueSerializer` (flag_count, has_conflicts, days_in_review) |
| Backend URL | `/data/review-queue/`, `/data/review-queue/queue_counts/` |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/curation/review/page.tsx` |

#### Three-Panel Review Workspace

| Layer | Files |
|-------|-------|
| Backend view | `heritage_data/views.py` → `ReviewWorkspaceView` (retrieves entity + revisions + activities + flags + prior reviews) |
| Backend serializer | `heritage_data/serializers.py` → `ReviewWorkspaceSerializer` |
| Backend URL | `GET /data/review-workspace/<uuid:entity_id>/` |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/curation/review/[id]/page.tsx` |
| Panels | Left: Context (entity state, flags, history) · Middle: Submission (revision data, contributor record) · Right: Decision (verdict, conflict handling, confidence override) |

#### Review Decision Submission

| Layer | Files |
|-------|-------|
| Backend view | `heritage_data/views.py` → `SubmitReviewDecisionView` (applies verdict, logs Activity) |
| Backend model | `heritage_data/models.py` → `ReviewDecision` (verdict: accept/request_changes/reject/escalate; `accept_with_edits` is retired and kept only on old decisions) |
| Backend serializer | `heritage_data/serializers.py` → `ReviewDecisionSerializer`, `ReviewDecisionCreateSerializer` |
| Backend URL | `POST /data/review-workspace/<uuid:entity_id>/decide/` |
| Conflict handling | `supersedes`, `coexist`, `existing_stands`, `refines`, `disputed` |

#### Review Flags

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `ReviewFlag` (types: questionable_source, suspected_duplicate, sensitive_content, low_confidence, stale_review, contradiction, other) |
| Backend viewset | `heritage_data/views.py` → `ReviewFlagViewSet` (resolve action) |
| Backend serializer | `heritage_data/serializers.py` → `ReviewFlagSerializer`, `ReviewFlagCreateSerializer` |
| Backend URL | `/data/review-flags/`, `/data/review-flags/<id>/resolve/` |

#### Conflict Resolution

| Layer | Files |
|-------|-------|
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/curation/conflicts/page.tsx` |
| Backend filter | `ReviewQueueViewSet` with `queue_type=conflicts` |
| Purpose | Dedicated view for entities with competing assertions, links to review workspace |

#### Reviewer Dashboard

| Layer | Files |
|-------|-------|
| Backend view | `heritage_data/views.py` → `ReviewerDashboardView` (queue stats, weekly metrics, lifetime impact, domain activity) |
| Backend serializer | `heritage_data/serializers.py` → `ReviewerDashboardSerializer` |
| Backend URL | `GET /data/reviewer-dashboard/` |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/curation/dashboard/page.tsx` |

### Edit Suggestions — Working

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `EditSuggestion` |
| Backend viewset | `heritage_data/views.py` → `EditSuggestionViewSet` (approve/reject actions) |

### Version History — Working

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `VersionHistory` |
| Backend view | `heritage_data/views.py` → `VersionListView` |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/versionviewer/` |

### Record Photographs and Published Versions — Working

Photos of published records go through review; each accepted change becomes a numbered published version that citations name. Guide: `documentation/contribution/RECORD_PHOTOS_AND_VERSIONS.md`.

| Layer | Files |
|-------|-------|
| Backend models | `heritage_data/models.py` → `Media` (photo fields), `PublishedVersion` |
| Backend services | `heritage_data/record_photos.py`, `heritage_data/record_versions.py` |
| Backend endpoints | `cidoc_data/views.py` → `ContributionFlowMixin.photos`; `cidoc_data/public_catalog_views.py` → `public_record_versions`, `public_record_version`; `heritage_data/gallery_views.py` → `RecordPhotoWithdrawView` |
| Curator app | `src/app/(dashboard)/contribute/photos/`, `src/components/curation/proposed-photos.tsx` |
| Landing site | `src/app/heritage/[slug]/v/[version]/`, `components/imdb/RecordVersion.tsx`, `lib/cite.ts` |
| Tests | `heritage_data/test_record_photos.py`, landing `cite.test.ts` and `Poster.test.tsx`, curator `lib/__tests__/record-photos.test.ts` |

---

## Gamification & Community

### Leaderboard — Working

| Layer | Files |
|-------|-------|
| Backend view | `heritage_data/views.py` → `LeaderboardView` |
| Backend model | `heritage_data/models.py` → `UserStatistics` (auto-updated via signals) |
| Backend signal | `heritage_data/signals.py` → recalculates on Submission save |
| Frontend component | `heritage_graph_ui/src/components/dashboard/leaderboard-card.tsx` |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/leaderboard/` |

### User Statistics — Working

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `UserStatistics` (submissions, approval rate, rank, impact score) |
| Backend view | `heritage_data/views.py` → `UserStatisticsView`, `PersonalLeaderboardStatsView` |
| Frontend component | `heritage_graph_ui/src/components/dashboard/section-cards.tsx` |

### Comments — Working

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `Comment` |
| Backend viewset | `heritage_data/views.py` → `CommentListCreateView`, `CommentDetailView` |
| Frontend component | `heritage_graph_ui/src/components/comment.tsx` (threaded, Reddit-style) |

### Notifications — Partial

| Layer | Files |
|-------|-------|
| Backend model | `heritage_data/models.py` → `Notification` (model exists) |
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/notification/` |
| Status | Model defined; no backend views or serializers yet |

---

## Visualization

### Graph View — Working

| Layer | Files |
|-------|-------|
| Frontend page | `heritage_graph_ui/src/app/(dashboard)/graphview/` |
| Libraries | Cytoscape.js, cytoscape-cola, cytoscape-cose-bilkent, React Flow |
| Purpose | Visualize entity relationships as a knowledge graph |

### Data Tables — Working

| Layer | Files |
|-------|-------|
| Table | `heritage_graph_ui/src/components/generic-data-table/` (TanStack; server search, tabs, column visibility, export) |
| Pager | `heritage_graph_ui/src/components/list-pager.tsx`: the only pager of the app. Page, size and filters live in the URL through `hooks/use-list-state.ts` |
| Loading a page | `hooks/use-paged-list.ts` for lists the API pages; `components/client-paged-list.tsx` for a list inside a larger answer |
| Search, filters, states | `components/list-controls.tsx` (`ListSearch`, `ListFilter`), `components/list-states.tsx` (skeleton, empty, no matches, error) |

### Curator design language — Working

| Layer | Files |
|-------|-------|
| Tokens (light `:root`, dark `.dark`) | `heritage_graph_ui/src/app/globals.css` |
| Fonts (Inter, Newsreader, Noto Devanagari for Nepali) | `heritage_graph_ui/src/app/layout.tsx` |
| Button / link style helpers | `heritage_graph_ui/src/lib/shell-styles.ts` |
| Editorial utilities | `label-caps`, `reading-column`, `tabular-figures`, `field-scope`, `hairline-table` in `globals.css` |
| Checks | `npm run check:contrast` (`scripts/check-contrast.mjs`), `npm run check:design` (`scripts/audit-design.mjs` + `scripts/audit-design.allowlist.json`) |
| Docs | `AGENTS.md` (Design language), `heritage_graph_ui/README.md`, `heritage_graph_ui/NEW_PAGE_GUIDE.md` |

Do not edit `heritage_graph_ui/src/components/ui/`; restyle via tokens and utilities.

### Public exploration site (landing) — Working

| Layer | Files |
|-------|-------|
| App | `heritage_graph_landing/` (Next.js 15, port **3001** locally via `make landing`; standalone Docker build) |
| Pages | `src/app/page.tsx` (`/`), `src/app/explore/page.tsx`, `src/app/api/page.tsx`, `src/app/view/[resource]/[id]/page.tsx` |
| Design tokens | `heritage_graph_landing/src/app/globals.css` (DESIGN.md tokens; components use token utilities only) |
| API client | `src/lib/api.ts` (discovery, featured, record, related), `src/lib/config.ts` (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_APP_URL`, build-time) |
| Chat (API) | `src/components/chat/ChatWidget.tsx`, `src/lib/assistant-client.ts` (assistant to `POST /api/v1/assistant/chat/`) |
| Case files | `heritage_graph/apps/cases/` (content, checks, API) and `heritage_graph_ui/src/components/cases/`. How to add and publish one: `specs/012-case-files/README.md` |
| Bring your own AI key (curator app) | `heritage_graph_ui/src/lib/llm/` (vendor presets, browser-only key store, client) and `src/components/llm/ByokSettingsForm.tsx` (provider, base URL, API key, model), shown inside the assistant panel by `src/components/chat/AssistantModelSettings.tsx` and in `ByokSettingsDialog.tsx` on story pages. With a key, the chat gets its grounded prompt and allowed routes from `POST /api/v1/assistant/context/`, calls the visitor's provider from the browser and resolves the reply in `src/lib/chat/assistant-reply.ts`; stories add an optional cited retelling (`src/components/story/story-ai-retelling.tsx`, `src/lib/stories/story-prompt.ts`) |
| Public API | `apps/cidoc_data/views.py` (`public_discovery`, `public_featured`, `related_entities`), `openapi_public.py` (`/schema/`) |
| Smoke check | `tests/run_landing_smoke.py` (see `tests/README.md`) |
| Catalog categories | `apps/cidoc_data/public_catalog.py` (`KINDS`, `events_for`, `relation_page`); `GET /cidoc/public/records/`, `/<ref>/`, `/<ref>/relations/`. Places, traditions, iconography and events beside the original six; a category is offered only when it has records |
| Collection records | Objects, manuscripts and documents from datasets (`apps/dataset_submissions/catalog_sync.py`), explore filters (`apps/cidoc_data/catalog_collections.py`), deep lists and the id list (`catalog_listing.py`), `hg submit --split` (`cli/src/heritagegraph_cli/runs/convert.py`) |
| Record pages | `heritage_graph_landing`: `src/lib/lead-sentence.ts`, `neighbourhood.ts`, `page-layout.ts`; `components/imdb/sections/` (`ConnectionGroup` evidence, `NeighbourhoodGraph`, `RelatedBecause`). Backend `GET /cidoc/public/records/<ref>/related/` (`catalog_related.py`) |


---

## Infrastructure

### Docker Orchestration — Working

| Feature | Files |
|---------|-------|
| Dev compose | `docker-compose.yml` |
| Prod compose | `docker-compose.prod.yml` |
| Backend Dockerfile | `Dockerfile.backend` (multi-stage, gunicorn) |
| Frontend Dockerfile | `heritage_graph_ui/Dockerfile` (multi-stage, non-root) |
| Landing Dockerfile | `heritage_graph_landing/Dockerfile` |
| Entrypoint | `heritage_graph/entrypoint.sh` (migrate, superuser, start) |
| Make commands | `Makefile` |

### Traefik Reverse Proxy — Working

| Feature | Files |
|---------|-------|
| Static config | `infra/traefik/traefik.yml` |
| Dynamic config | `infra/traefik/traefik-dynamic.yml` (middlewares, security headers) |
| SSL/ACME | `infra/traefik/acme/` (Let's Encrypt storage) |
| Prod override | `docker-compose.prod.yml` (HTTPS redirect, cert resolver) |

### Database Init — Working

| Feature | Files |
|---------|-------|
| Init script | `infra/postgres/init-scripts/01-init-databases.sh` |
| Creates | `heritage_db` database on first boot |

### Health Checks — Working

| Endpoint | File | Used By |
|----------|------|---------|
| `GET /health/` | `heritage_graph/apps/health_check.py` | Docker HEALTHCHECK, Traefik |
| `GET /health/detailed/` | same | Monitoring |
| `GET /health/ready/` | same | K8s readiness probe |
| `GET /health/live/` | same | K8s liveness probe |

### Prometheus Monitoring — Working

| Feature | Files |
|---------|-------|
| Django middleware | `django_prometheus` in `base.py` INSTALLED_APPS + MIDDLEWARE |
| Metrics endpoint | `GET /` (via `django_prometheus.urls`) |

---

## AI assistant access

### MCP server — Working

| Layer | Files |
|-------|-------|
| Server and tools | `heritagegraph_mcp/heritagegraph_mcp/server.py` (`hg_ask`, `hg_sparql`, `hg_search`, `hg_describe`, `hg_qa_*`, `hg_status` and more) |
| Hosted app | `heritagegraph_mcp/heritagegraph_mcp/http_app.py`: `/mcp` (API keys checked before any MCP traffic), `/healthz`, `/readyz`, `/metrics` |
| Graph access | `kg.py`: queries confined to `graph/public` and sent through the CARE proxy (`/api/v1/sparql/`) with `SPARQL_SERVICE_KEY` |
| Provenance | `platform.py`: record pages and review tiers from `GET /api/v1/cidoc/kg/graph/?scope=reviewed` |
| Vocabulary | `scripts/sync_platform_vocab.py` (`make mcp-vocab`), generated from `ontology/HeritageGraph.yaml` |
| Deploy | `mcp` service in `docker-compose-dokploy.yml`; guide in `documentation/deployment/DOKPLOY.md` |
| Tests | `make mcp-test`; image smoke test in `.github/workflows/mcp-tests.yml` |

---

## Data Import

### CSV Import Command — Working

| Layer | Files |
|-------|-------|
| Management command | `heritage_data/management/commands/import_csvs.py` |
| Usage | `python manage.py import_csvs /path/to/csvs --user-id 1` |
| Maps | 70+ CSV column labels → Submission model fields |

---

## Planned / Not Yet Implemented

| Feature | Status | Notes |
|---------|--------|-------|
| CIDOC Artifact model | Planned | Commented out in `cidoc_data/models.py` |
| CIDOC revision models for all entities | Planned | Only PersonRevision is active |
| CIDOC comment models | Planned | Commented out |
| Notification backend API | Planned | Model exists, no views/serializers |
| Reviewer notifications | Planned | Review system exists, notifications not yet wired |
| Frontend route protection | Working | `middleware.ts` + `RequireAuth` on `/contribute` layout |
| CIDOC admin registrations | Planned | Entirely commented out |
| Frontend test suite | Planned | No testing framework configured |
| Backend test coverage | Partial | `make test-e2e` runs 40 tests across graph, cidoc, heritage_data |
| Redis caching | Partial | `REDIS_URL` enables Redis cache; LocMem fallback when unset (`heritage_graph/cache_utils.py`) |
| WebSocket real-time updates | Planned | ASGI configured but no consumers |
| Full-text search (Elasticsearch/Meilisearch) | Planned | Currently using Django ORM `icontains` |
| Review system admin panel | Planned | ReviewerRole assignment via API only, no admin UI yet |
- Public feeds for programs: graph snapshot, changes since a date, missing facts and batch name matching.
- The `hg` command line as a local MCP server (`hg mcp serve`).
