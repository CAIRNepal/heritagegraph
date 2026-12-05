# Museum demo corpus: investigation and proposal (#95, decision C)

Status: **proposal for approval; no code changed.** Claims below were checked against the repository unless marked *not verified*.

## What is bundled

| File | Size | Content | Origin |
|---|---|---|---|
| `heritage_graph_ui/src/data/heritage-demo.json` | ~122 KB | 46 hand-curated sites (story text, key facts, Wikipedia imagery with credits) | `scripts/freeze-heritage-corpus.mjs`, retrieved 2026-08-29 |
| `heritage_graph_ui/src/data/heritage-demo-kg.json` | ~469 KB | **334 record-level nodes** (178 structures, 122 places, 13 deities, 12 festivals, 9 traditions): labels (incl. Nepali), descriptions, coordinates, dates, typed links (`kgRelations`), `recordSource` | `scripts/freeze-kg-extension.ts`, frozen from `graph/public` at `scope=reviewed` |
| `entity-records.json`, `unesco-*.json` | small | Wikidata/Wikipedia/UNESCO facts about the curated sites | public external sources |

`/api/heritage-demo` serves both demo files merged, and `/heritage-museum` opens on it by default. The AGENTS.md text says "about 385" KG records; the file holds 334 (documentation is stale).

## The problem

`heritage-demo-kg.json` is a **record-level snapshot of the platform's own data** committed to git and bundled into every build. It was frozen before record-level visibility (#94). Consequences:

1. No visibility change can revoke it. A record that is unpublished, made private, or withdrawn for cultural sensitivity stays in the repository, its history and every deployed build until someone re-freezes and redeploys.
2. It is served anonymously by `/api/heritage-demo` with no policy check.
3. Whether any of the 334 records has since become non-public is *not verified* (needs the live database).

`heritage-demo.json` is different in kind: curated by hand from Wikipedia/Wikidata, not exported from the platform's records, so it contains nothing that visibility policy governs. Its image licences should still be re-verified (the file itself says "Verify before redistribution").

## Options

A. **Keep, re-freeze under the policy.** Re-run `freeze:kg` against the policy-filtered graph. Cheap, but still immutable afterwards, so it fails the revocation requirement.

B. **Serve the KG extension dynamically (recommended).** `/api/heritage-demo` returns the curated 46 from the bundle and fetches the record-level extension from the backend's public, policy-enforced API per request (uncached or very short TTL, `cache: "no-store"` as in the entity page). Delete `heritage-demo-kg.json`, `freeze:kg` and `check:kg`. The live source (`?source=live`) already loads the graph from the backend, so the frontend path exists.
   - Cost: the default museum view needs the backend up; add a graceful empty-extension fallback (curated 46 only) when it is not.
   - Revocation: immediate, via the central policy.

C. **Synthetic fixtures for tests and offline demos.** Keep a small synthetic corpus (clearly fake records) under `__tests__`/fixtures so unit tests such as `demo-kg-extension.test.ts` and offline development do not need real records.

## Recommendation

Do **B + C**, in one frontend PR after approval:
1. `/api/heritage-demo` composes curated bundle + live public extension; extension failure degrades to curated only.
2. Remove `heritage-demo-kg.json` and its freeze/check scripts; replace test inputs with synthetic fixtures.
3. Add a test that the build contains no record-level extension file, and a test that the route output contains only what the backend returned.
4. History: the file remains in git history. Purging history is a separate, owner-level decision (force-push to shared branches is out of bounds here).

## Immutable public data that remains (to document in AGENTS.md)

- 46 curated sites and their Wikipedia imagery and credits (public sources).
- `entity-records.json`, `unesco-*.json` (public external sources).
- Baked map assets under `public/atlas/` (terrain and relief; no record data) *not verified in detail*.

## Decisions needed

1. Approve option B + C?
2. Is it acceptable that the default museum view depends on the backend (with a curated-only fallback)?
3. Should git history of `heritage-demo-kg.json` be purged? (Owner decision; not attempted.)
