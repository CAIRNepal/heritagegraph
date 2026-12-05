# 0001 — Two public read contracts over one source of truth

- Status: accepted
- Date: 2026-12-04

## Context

Three public surfaces read heritage data: the Heritage Museum and the graph view in `heritage_graph_ui`, and the landing site in `heritage_graph_landing`. An audit found that they read it in three inconsistent ways:

- The museum defaulted to a hand-written demo corpus (46 records plus a frozen snapshot). The backend also label-matched that demo prose onto live nodes, so uncited text could appear on a real record.
- The graph view built edges heuristically on the client and fell back silently when loading failed.
- The landing site and the dashboard's landing panels called different endpoints (`discovery`, `featured`, `search` and `{resource}/{id}`), and both shared one anonymous per-IP throttle with every crawler.
- The public read of assertions returned pending and rejected claims.
- `kg/graph` was rebuilt on every request and had N+1 queries.

## Decision

1. **Postgres is the source of truth.** Oxigraph holds the public named graph, which is a projection of Postgres. It is kept in sync by signals and `RDFSyncOutbox`, drained by the `kg_maintenance` loop, which also purges orphan triples on a schedule.
2. **There are two public read contracts:**
   - **Catalog:** `GET /api/v1/cidoc/public/records/` and `GET /api/v1/cidoc/public/records/{ref}/`. These return cards and records for pages: the landing site, and the dashboard's "recently published" and featured panels.
   - **Graph:** `GET /api/v1/cidoc/kg/graph/` and `GET /api/v1/cidoc/kg/neighborhood/`. These return nodes and edges for the museum and the graph view.

   No other public read path is documented, and new surfaces pick one of these two.
3. **Anonymous visitors see accepted assertions only.** Contributors also see their own claims; staff and active reviewers see everything. This is enforced in `list_visibility.apply_assertion_read_visibility`.
4. **Production has no silent demo fallback.** The museum loads live data by default. The frozen 334-record snapshot remains as a labelled "Sample collection" (`?source=demo`). The backend never backfills prose or images by label. Nodes the client cannot map are counted and reported, not dropped silently. Records that `EntityCluster` marks as the same subject are merged into one node on the server.
5. **`kg/graph` is cached** in the shared Django cache (Redis in production). A version token is bumped on every write to the store, and a stale payload is served while one worker rebuilds it.
6. **The landing server authenticates its catalog reads** with the server-only `LANDING_SERVER_KEY`. These reads get their own `trusted_server` throttle bucket.

## Consequences

- Production requires Redis, Oxigraph and the `kgmaintenance` service. `/health/detailed/` reports degraded when the outbox backs up (pending items older than one hour).
- The 46 hand-written demo records are no longer served. Getting them back means re-entering them, with citations, through the contribution pipeline.
- Re-running `npm run freeze:kg` regenerates the sample snapshot from live data. Subjects that were previously folded into the curated set return.
- The type-to-node-kind mapping stays on the client because it is generated from the ontology registry. Gaps in the mapping now show up as an "unmapped" count instead of being lost.
- A shared types package for the two Next.js apps is deferred.
