# ARCHITECTURE.md

How HeritageGraph's services fit together, how data moves through them, and why. Read this before changing anything that crosses a service boundary. For day-to-day rules see [`AGENTS.md`](AGENTS.md); for the guides see [`docs/en/guides/`](docs/en/guides/developers/index.md).

## The shape of the system

HeritageGraph keeps two stores on purpose. **PostgreSQL** is the system of record: users, drafts, review state, audit. **Oxigraph** holds the published knowledge graph as RDF. Contributions are written to Postgres, reviewed by people, and only then projected into the graph. The graph is a read model that can always be rebuilt from Postgres.

```
                              Internet
                                 |
                          Traefik (80/443)         Coolify and Dokploy replace it
                                 |                 with the platform's own proxy
          +----------------------+----------------------+
          |                      |                      |
   Curator app             Public site              Backend
   Next.js :3000           Next.js :3000            Django :8000
   (signed-in + (site))    (anonymous reads)        REST + SPARQL proxy
          |                      |                      |
          +---- Bearer token ----+------ public API ----+
                                                        |
              +-----------------+-----------------------+-----------------+
              |                 |                       |                 |
         PostgreSQL          Redis                   Oxigraph         OpenRouter
         system of record    cache, graph cache,     RDF + SPARQL     in-app chat
                             Celery broker           :7878
```

| Service | Role |
|---------|------|
| Curator app (`heritage_graph_ui`) | Contribution forms, review queues, knowledge pages, the Heritage Museum, graph view. Also serves the public `(site)` pages and public entity pages. |
| Public site (`heritage_graph_landing`) | Separate deployment so the curator bundle never ships publicly. Reads only the anonymous public API. Links to the curator app. |
| Backend (`heritage_graph`) | All business logic, authentication, workflow, the REST API, and the SPARQL proxy. |
| PostgreSQL | Users, contributions, revisions, review decisions, assertions, dataset submissions. |
| Oxigraph | Named graphs: `graph/public` (published), the schema TBox, inference, per-dataset graphs and provenance partitions. |
| Redis | Django cache, the `kg/graph` payload cache, optional Celery broker and result backend. |
| `kgmaintenance`, `datasetvalidator` | Backend-image worker loops, present in the Coolify and Dokploy stacks (see Background work). |

### Networks and routing

| Network | Purpose | Members |
|---------|---------|---------|
| `proxy` | Traefik-routed traffic | traefik, backend, frontend, landing |
| `backend` | Internal only | postgres, backend, redis, oxigraph |

Local hosts: `localhost` and `frontend.localhost` to the curator app, `landing.localhost` to the public site, `backend.localhost` to the API, `traefik.localhost` to the Traefik dashboard. In production the hosts are your domains. Only the proxy is exposed; Postgres, Redis and Oxigraph are never published.

## Authentication

```
Browser -> Curator app -> Google: consent and sign-in
Google -> NextAuth: ID token (stored in the NextAuth JWT)
Browser -> Backend: API call with Authorization: Bearer <Google ID token>
Backend: verify the token with google-auth, then find or create User and profile
```

1. NextAuth v4 with the Google provider. Its `jwt` callback keeps `account.id_token`; its `session` callback exposes it as `session.accessToken`.
2. The `signIn` callback calls `GET /data/api/testme/` with the token before it creates a session. A failure redirects to `/auth/login?error=<code>`.
3. `GoogleTokenAuthentication` checks signature, expiry, issuer and audience, then creates the Django `users.User` (custom model, `AUTH_USER_MODEL`) and profile from the Google claims. Non-Google tokens return `None` so the next class in the chain can try.
4. Production accepts Google tokens and SimpleJWT. Development also accepts an `X-Dev-User` header, GitHub tokens and Django sessions. `AuthEvent` records sign-in activity.
5. The public site sends no credentials. It may send `X-HeritageGraph-Server-Key` to use a trusted-server rate-limit scope.

### Permissions

| Role | Source | Can |
|------|--------|-----|
| Anonymous | none | Read published records and accepted assertions, API docs |
| Signed-in user | any Google account | Create contributions, edit own rows, comment, upload datasets |
| Community reviewer | `ReviewerRole` | Review assigned queue, flag submissions |
| Domain expert | `ReviewerRole` | Above, plus override confidence in their domain |
| Expert curator | `ReviewerRole` | Above, plus resolve conflicts, merge and split identity clusters, assign roles |
| Moderator | `Moderators` group | Dataset moderation, schema and graph proposals, project rollback |
| Staff, superuser | Django flags | Everything, including `scope=all` graph reads |

Reviewer applications (`ReviewerApplication`) let a contributor request a role; staff and expert curators grant it in `/platform-admin`.

## Data model

### Three layers

1. **Legacy `Submission`** (flat fields, comments, moderation, versions). Read-only; writes return 410 Gone. Kept so old data stays reachable.
2. **Workflow: `CulturalEntity`, `Revision`, `Activity`.** A `CulturalEntity` is the contribution's identity. Each `Revision` is a JSON snapshot of the submitted data. `Activity` is the audit trail. `ReviewDecision` and `ReviewFlag` hang off the entity. Status moves through one canonical vocabulary guarded in `cidoc_data/canonical_status.py`.
3. **CIDOC records (`cidoc_data`).** Typed models generated from the LinkML ontology, one per registry type. Wrapper entities link to their CIDOC row through `cidoc_content_type` and `cidoc_object_id`.

```
User -> CulturalEntity -> Revision (JSON), Activity, Comment, ReviewDecision, ReviewFlag
                       -> CIDOC row (Person, Structure, Festival, ...)
CIDOC row -> HeritageAssertion (property, value, source, confidence, status)
          -> EntityCluster (identity) via identity.same_referent assertions
```

Published records are never edited in place. An edit stages a new `Revision` for re-review while `accepted_revision` stays live.

### Ontology

The schema is `ontology/HeritageGraph.yaml` (version in [README.md](README.md#ontology-version)): event-centric CIDOC-CRM with PROV-O provenance. `make generate` turns it into the registry JSON the UI reads, Django serializers, minimal SHACL, the OWL TBox, a CRM bridge and SKOS vocabularies. `tools/ui-classmap.yaml` decides which classes get API endpoints and forms; some LinkML classes (Material, Technique, LinkedArt interop) exist only in the graph. Registry keys map to models in `cidoc_registry_keys.py`. The backend serves the merged registry at `GET /api/v1/cidoc/schema/registry/`, including approved schema extensions.

### Provenance and identity

- Nothing enters the graph without a source. Every assertion needs a source, a time, a property and a value.
- Assertions supersede rather than overwrite. Current truth is the assertion nothing has invalidated.
- Identity is claim-first. `EntityCluster` groups referents of one thing; membership is itself an assertion. Expert curators merge, split and lock clusters (optimistic `version`, append-only `ClusterAuditEvent`). Reviewers triage `IdentityResolutionCandidate` rows at `/curation/identity`.
- Access is gated from ingest: `access_tier` and care labels travel with a record, and one resolver (`list_visibility.py`) decides every read.

## Contribution to publication

```
Contributor form --> CulturalEntity + Revision (pending_review)
   --> triaged queue: new claims | conflicts | flagged | expiring
   --> three-panel review workspace: context | submission | decision
   --> decision: accept | accept with edits | request changes | reject | escalate
   --> conflicts, if any: supersedes | coexist | existing stands | refines | disputed
   --> accepted: CIDOC row updated, assertions accepted
   --> on commit: RDF projection into graph/public (publication_policy gate)
   --> read models: public catalog, kg/graph, museum, public site
```

Two other routes feed the same publication gate. A **dataset submission** (a Turtle file) is validated, approved by a moderator, imported into its own named graph, and synced into catalog rows. **QR and public notes** from visitors are promoted into the pipeline by a reviewer. Anything extracted by a model enters as a candidate and needs human review.

## Reads

Two contracts, by design ([`docs/adr/0001-two-read-contracts.md`](docs/adr/0001-two-read-contracts.md)):

- **Catalog** (`/cidoc/public/records/`, `discovery`, `featured`, `related`, `search`): Postgres-backed, published rows only, used by the public site and public pages.
- **Graph** (`/cidoc/kg/graph/`, `neighborhood`, `stats`, `POST /cidoc/kg/query/`): Oxigraph-backed, used by the Heritage Museum, map, stories and graph view. The museum and map share one endpoint, so pins and provenance panels agree. Server-side enrichment fills coordinates from the record, a gazetteer, or an inherited location, and each node states which (`coordinateSource`). Cluster duplicates are merged server-side.

`kg/graph` for `scope=reviewed` is cached in Redis. A version token is bumped on every store write, media save and assertion or cluster change; the cache serves stale while it revalidates. Anonymous callers see accepted assertions only. There is no demo fallback: all prose and images come from Postgres rows.

## Knowledge graph engine

`apps/graph/kg_engine/` is the single orchestration layer when `RDF_SYNC_ENABLED` is on: project registry rows into the public named graph, run optional SHACL, and retry failed writes through `RDFSyncOutbox`. Graph writes are deferred to `transaction.on_commit`. Oxigraph is queried and updated over HTTP (`RDF_ENDPOINT_URL`, `RDF_QUERY_URL`); local development without Docker uses an embedded `pyoxigraph` store.

Because the graph is derived, drift is possible. `rdf_rebuild` reprojects live rows but cannot see deleted ones, so run `kg_purge_orphans --apply` after it. Other tools: `kg_verify`, `kg_quality_report`, `kg_evaluate` (against `evaluation/gold/`), and exports (inference, nanopublications, VoID linksets, RDF-star). Full detail: [`documentation/knowledge-graph/RDF_ENGINE.md`](documentation/knowledge-graph/RDF_ENGINE.md).

## Frontend

The curator app uses the Next.js App Router with three route groups:

- `(site)`: public shell (museum, atlas map lens, stories, records, about, methods, team).
- `(entity)`: public, server-rendered entity pages at `/knowledge/<domain>/view/<id>`. The layout chooses the workspace shell for signed-in users and the public shell for anonymous ones.
- `(dashboard)`: signed-in shell with the sidebar (contribute, curation, knowledge, community, account).

```
RootLayout (fonts, next-intl, SessionProvider, ThemeProvider)
  (site) layout        -> site nav, page, footer
  (entity) layout      -> picks site or workspace shell by session
  (dashboard) layout   -> SidebarProvider, AppSidebar, SiteHeader, page
```

Data fetching: client components read `session.accessToken` and call the API with a Bearer header (`src/lib/api-client.ts`); public entity pages fetch on the server with the viewer's token and cookies and `cache: 'no-store'`. Forms are generated from the registry (`OntologyForm`) and the semantic patterns in `tools/semantic-patterns.yaml`. Design tokens live in `globals.css`; the brand is in [`DESIGN.md`](DESIGN.md). Strings are in `messages/{en,ne}.json`.

`src/middleware.ts` requires a session for `/curation`, `/platform-admin`, `/moderation`, `/account`, `/progression` and `/community/reviewer-request`; `/contribute` uses `RequireAuth`. The backend remains the authority on every request.

## Background work

| Worker | Where | What |
|--------|-------|------|
| `kgmaintenance` | Coolify, Dokploy | `kg_maintenance --loop`: drain `RDFSyncOutbox` every 5 minutes, purge orphans hourly. `/health/detailed/` degrades when outbox items are over an hour old. |
| `datasetvalidator` | Dokploy | `validate_submissions --loop`: validates uploads at or above `DATASET_BACKGROUND_VALIDATION_MIN_BYTES` from the shared `backend-bundles` volume. |
| Celery | optional | Graph cache rebuild and other tasks when async is enabled; eager in development. |
| OCR worker | suspended | `OCR_ENABLED` defaults to false and `ocr-worker` is not in the active compose files. |

## Containers and deployment

Compose files: `docker-compose.yml` (local, with Traefik), `docker-compose.prod.yml` (HTTPS), `docker-compose-coolify.yml`, `docker-compose-dokploy.yml`. Runbooks are in [`documentation/deployment/`](documentation/deployment/).

Startup order for the backend: Postgres healthy, then `entrypoint.sh`: wait for the database, migrate (optional `MIGRATION_AUTO_REPAIR`), collect static files, create the superuser if configured, rebuild the schema registry, seed relationship predicates, load the TBox and run `rdf_rebuild --if-empty` when sync is on, bootstrap identity clusters and candidates, backfill assertion provenance, then gunicorn.

Images (all multi-stage, non-root, with healthchecks):

- **Backend** (`Dockerfile.backend`, Python 3.12 slim): `runtime-lean` is the active image. `ocr-worker` is a heavier, suspended target with Tesseract and PyTorch dependencies from `requirements-ocr.txt`.
- **Curator app** (`heritage_graph_ui/Dockerfile`, Node 20 Alpine): build context is the repository root so `npm run build` can run the generators in `tools/` against `ontology/`. Output is the standalone server, user `nextjs`.
- **Public site** (`heritage_graph_landing/Dockerfile`, Node 20 Alpine): standalone server. `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL` are build arguments because they are inlined at build time.
- **MCP server** (`heritagegraph_mcp/Dockerfile`, Python 3.12 slim, Dokploy only): the Model Context Protocol server AI assistants connect to, over streamable HTTP on port 8080. It reads `graph/public` through the backend's CARE SPARQL proxy, never Oxigraph, so it sees exactly what an anonymous visitor sees, and it looks up each record's provenance in `kg/graph`. It sends `SPARQL_SERVICE_KEY` for one throttle bucket of its own. Learned queries live on the `mcp-learned` volume.

Persistent volumes: Postgres data, Oxigraph data, static files, media, private gallery media, and (Dokploy) the dataset bundle store and schema overlay. Gallery media and dataset originals must be private and survive deploys.

## Security

Defense in depth, outermost first: the proxy terminates TLS and applies security headers; only proxy-connected services are reachable; containers run as non-root; Django enforces CORS, CSRF and authentication; Google ID tokens are verified server-side; PostgreSQL access is limited per user. Anonymous traffic is rate limited (`THROTTLE_ANON`, `THROTTLE_USER`, dataset upload and assistant scopes). Private files are served only through checked endpoints, never from a public path.

## Service communication

| From | To | Protocol | Purpose |
|------|----|----------|---------|
| Browser | Proxy | HTTPS | All external traffic |
| Browser | Curator app, public site | HTTPS | Pages |
| Curator app (browser) | Backend | HTTPS | API calls with a Bearer token |
| Curator app (server) | Backend | HTTP | Public entity pages |
| Public site (server and browser) | Backend | HTTP | Anonymous public API and chat; the landing origin must be in `CORS_ALLOWED_ORIGINS` |
| Public site | Curator app | link only | "Curator access" to `NEXT_PUBLIC_APP_URL` |
| Curator app | Google | HTTPS | OAuth via NextAuth |
| Backend | Google | HTTPS | Verify ID tokens |
| Backend | PostgreSQL | TCP 5432 | Queries |
| Backend | Redis | TCP 6379 | Cache, Celery broker |
| Backend | Oxigraph | HTTP 7878 | SPARQL query and update |
| Backend | OpenRouter | HTTPS | Assistant chat |
| Backend | Anthropic | HTTPS | OCR vision (suspended) |
| AI assistant | MCP server (Dokploy) | HTTPS | MCP over streamable HTTP, bearer API key |
| MCP server | Backend | HTTP | SPARQL through the CARE proxy; record provenance from `kg/graph` |
| MCP server | OpenRouter | HTTPS | Writing SPARQL for questions no predefined query answers |
| Prometheus | MCP server | HTTP 8080 | `/metrics` (internal host only) |

## Design decisions

| Decision | Reason |
|----------|--------|
| Postgres as record, Oxigraph as read model | Relational integrity and Django workflow tooling for editing; RDF and SPARQL for publishing. The graph can be rebuilt, so it can never lose data. |
| Human review before publication | Provenance and trust are the product. No model output is published unreviewed. |
| One ontology source (LinkML) | Forms, serializers, SHACL and RDF mapping cannot disagree with each other; CI fails on drift. |
| JSON revisions for contribution data | Heritage records vary widely; a rigid column per field does not scale. |
| Claim-first identity | Duplicates are expected. Merging is an auditable, reversible claim, not a destructive edit. |
| One visibility resolver | A single allowlist for reads prevents leaks from inline filters; a meta-test enforces coverage. |
| Separate public site | The curator bundle never ships publicly, and the public site needs no credentials. |
| Google OAuth, no self-hosted auth | Fewer services to run; Google handles the login UI. |
| Django with Next.js | Django for data modelling and the API; Next.js for interactive UIs and server rendering. |
| Traefik locally, platform proxy in Coolify and Dokploy | Label-based routing and automatic TLS for the Docker stack; managed platforms bring their own proxy. |
| Multi-stage, non-root images | Smaller images, no build tools in production, limited blast radius. |
| OCR in a separate image and requirements file | PyTorch and Tesseract would bloat the API image; the pipeline is suspended, so the lean image is the default. |
