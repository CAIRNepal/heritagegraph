# #102 Pilot readiness: exit-criteria assessment and validation plan

Status: **assessment only; no product code changed, no tests run for this document.** Facts come from `gh` (issue and PR state on 2026-12-01) and from reading `origin/main`. Nothing here claims the pilot has succeeded. Items marked "verified" below mean *verified on an open PR branch by its own tests*, not merged and not verified on a running deployment.

Legend: **verified** (implemented and tested on a PR branch; not merged), **pending** (not started or only partly built), **blocked** (waiting on a decision or another ticket), **human** (needs people, not code).

## 1. Pilot exit criteria (#92) and current status

| # | Criterion (from #92) | Status | Evidence / gap |
|---|---|---|---|
| 1 | At least 20 monuments contributed by pilot researchers | **human / pending** | Needs real pilot data; none counted. Nothing in the repo measures it yet. |
| 2 | At least 20 people contributed by pilot researchers | **human / pending** | Same. A counting query/report should be added to the validation script (section 3). |
| 3 | All pilot records pass Collect → Review → Publish | **pending** | Visibility-gated publication exists on #104 (34 tests: `test_record_visibility`) and the review UI has Publish/Unpublish; no scripted end-to-end run exists (this ticket). #68 (single publication service) and #70 (single queue) are not started. |
| 4 | No drafts lost | **blocked** | Server-side drafts (#97) are blocked by #69 (not started). Today drafts are browser-local only. |
| 5 | Media rights and licence captured for pilot uploads | **blocked** | #100 not started; `Media` has no licence/rights fields (spec #109 is a draft awaiting 13 decisions). |
| 6 | Privacy and access control verified | **verified on PR branches, not merged** | #104 (visibility), #105, #107, #108, #111 (project access), #113 (SPARQL), #112 (unpublish), #115 (exports), #117 (attribution): leakage tests per surface; full-suite runs showed only the 4 baseline failures. Real Oxigraph server tests on #119 (13 tests, real server). **Media is not covered** (#96 blocked on spec decisions): the `/media/` serving path in staging/production is unconfirmed. |
| 7 | AI claims require human review | **verified on a PR branch, not merged** | #103: `apps/document_processing/test_ai_claims_stay_candidates` drives the real pathway; auto-accept/promotion default off in three places. |
| 8 | Pilot feedback collected after two weeks | **human** | A people activity; track outside the code. |

**Counts: 8 criteria. 2 verified on PR branches (6 with the media caveat, 7), 3 pending/human-data (1, 2, 3), 2 blocked (4, 5), 1 human (8).** None is complete in a merged, deployed sense.

Supporting #92 requirements not in the list above:

| Requirement | Status | Evidence / gap |
|---|---|---|
| Per-field Nepali/English values (#98) | pending | Not started; no language-tagged field model found on `main`. |
| Revision history and diff for monuments and people (#99) | pending | `Revision` model exists on `main` (heritage_data); #66 (append-only) is open/not started; #99 blocked by #66 and #94. |
| Dispute and supersession (#101) | pending | `disputed` already exists in the assertion status choices on `main` and `supersedes` exists, so no schema change is expected; API and read-side behaviour not built. No dependencies. |
| Dev login only for internal staging testers; Google OAuth for pilot users | decided | Committed to `main` earlier (dev-login gating by deployment mode). |

## 2. #102's blockers (real gh data)

| Blocker | Title | Issue | Code state | Notes |
|---|---|---|---|---|
| #93 | AI safety | open | **PR #103 open** | Isolated PR; independently reviewable. |
| #95 | Visibility on every public surface | open | **stack open**: #105, #107, #108, #111, #113, #112, #115, plus #117, #118, #119 | Depends on #104 (open PR); nothing merged. |
| #96 | Authorised media delivery | open | **not started; spec PR #109** | 13 questions awaiting explicit resolution; Q1 (how `/media/` is served today) is a factual unknown needing an operator. |
| #97 | Server-side drafts | open | not started | Blocked by #69. |
| #98 | Nepali/English per field | open | not started | No blockers. |
| #99 | Revision history and diff | open | not started | Blocked by #66 and #94 (#94 = PR #104 open). |
| #100 | Media rights and licence | open | not started | No blockers per the ticket, but the spec for #96 (#109) shares its model decisions (Q2, Q5, Q10). |
| #101 | Dispute and supersession | open | not started | No blockers. |
| #68 | Single publication service | open | not started | Part of #61. Publication today goes through the audited `set-visibility` action (#104). |
| #69 | One proposal lifecycle | open | not started | Blocks #97. |
| #70 | One review queue | open | not started | Part of #61. |

Related, not blockers of #102: #58 (lifecycle validation on `hg_validate`) is open; its blockers #51–#57 are closed (merged via #60), so it is unblocked. #66 (append-only revisions) and #67 (one authorization policy) are open, not started.

Other open PRs that matter for the pilot: #110 (organization 500, a separate defect), #114/#116 (museum live extension), #118 (email policy consolidation, after #107 and #110).

**Merged state:** none of #93–#95 work is merged; every item above is an open PR. #102 cannot be completed until at least #93–#95, #96–#101, #68–#70 are merged or explicitly descoped by the owner.

## 3. Proposed scripted end-to-end validation

Goal: one scripted run, for **one monument and one person**, across **contributor, reviewer and anonymous** actors. Two layers, so most of it can run before the blockers land.

### Layer A: HTTP-seam test (Django test client, no Docker)
Use the seam from #92: DRF `APIClient` with database assertions, the same as the existing suites. Reuse:
- `apps/cidoc_data/testing_helpers.py` (`set_visibility_as`, `publish_as_reviewer`) from #104;
- the patterns in `test_record_visibility.py`, `test_public_scope_leakage.py` (#105), `test_project_membership_access.py` (#111), `test_unpublish_revocation_surfaces.py` (#112), and `apps/document_processing/test_ai_claims_stay_candidates.py` (#103);
- `ReviewerRole` and `is_staff` users for reviewer/staff actors.

| Step | Actor | Action and assertion | Runnable today? |
|---|---|---|---|
| 1 | contributor | Create a monument (ArchitecturalStructure) and a person via the real create endpoints; assert both `private`, anonymous gets 404 | **Yes on #104** (not on `main`) |
| 2 | contributor | Save a draft, resume it from a second client session | **No**: needs #69, #97 |
| 3 | contributor | Save distinct Nepali and English values and read back | **No**: needs #98 |
| 4 | contributor | Attach evidence (a source/citation) to a claim | **Partly**: assertion `source`/`source_citation` exist; the form-level flow is unverified |
| 5 | contributor | Upload an image with licence and rights | **No**: needs #100 (and #96 decisions) |
| 6 | contributor | Submit for review | **Partly**: existing proposal/status paths; lifecycle states need #69 |
| 7 | reviewer | See the record in the queue, review, accept; assert accept does not publish | **Yes on #104** (queue = existing endpoints; #70 would unify) |
| 8 | reviewer | Publish via `set-visibility` (audited); assert anonymous now sees it on detail, list, search, discovery, wrapper | **Yes on #104/#105/#107/#112** |
| 9 | anonymous | Assert private/restricted records are unreachable on API, search, SPARQL, exports | **Yes on the #95 stack** (SPARQL pinned by #113; mocks except #119 real server) |
| 10 | anonymous | Assert media of private/restricted records is unreachable | **No**: needs #96 |
| 11 | pipeline | Feed a high-confidence AI extraction; assert it is a candidate and not public | **Yes on #103** |
| 12 | reviewer | Accept the AI claim by explicit action; assert machine-origin metadata preserved | **Yes on #103** (provenance preservation covered there) |
| 13 | reviewer | Mark a claim `disputed`, then `superseded`; assert nothing deleted, accepted shown first, chain traversable, non-reviewer refused | **No**: needs #101 (API and read behaviour) |
| 14 | reviewer | Unpublish; assert anonymous access gone on every surface | **Yes on #112/#115** |
| 15 | reviewer | View revision history and diff; assert private revisions not public | **No**: needs #66, #99 |
| 16 | reviewer | Assert counts toward the 20+20 target | **No**: needs a small report query to be written; data is human-supplied |

Of 16 steps: **7 runnable on PR branches** (1, 7, 8, 9, 11, 12, 14), **2 partial** (4, 6), **7 blocked** (2, 3, 5, 10, 13, 15, 16) by #69/#97, #98, #100, #96, #101, #66/#99 and a missing report query. None runs on `main` because the base visibility change (#104) is unmerged.

### Layer B: isolated-stack run (Docker, `hg_validate`)
Re-run Layer A against the `hg_validate` compose project (`scripts/validate/validate.ps1`), which gives real Postgres. This is **#58's territory** and is unblocked, but note the harness README says its bare stack was "written without Docker available; not yet run". Add a real Oxigraph (see #119: official release binary works) to cover SPARQL and exports for real; #119 shows the endpoints work with the real server, with SQLite rather than Postgres.

### What must not be claimed
- Layer A on SQLite or in-memory stores proves behaviour of the code, not of a deployment.
- Nothing about media, drafts, bilingual values or revision history can be claimed until their tickets land.

## 4. Risks and decisions needed (human)

1. **Nothing is merged.** The whole safety stack (#103–#119) is open. The review/merge order is the owner's; #102 cannot start meaningfully on `main` until #104 at least is merged.
2. **Media is the largest gap.** #96 and #100 are not started and the spec (#109) needs 13 explicit decisions. Q1 is factual: if `/media/` is served directly in staging/production, private media is publicly reachable today. This should be confirmed by an operator before any pilot upload.
3. **Drafts depend on #69**, which depends on the unstarted #61 consolidation (#66, #67, #68, #69, #70). Decide whether the pilot waits for #61 pieces or accepts browser-local drafts with an explicit "drafts can be lost" warning (which contradicts exit criterion 4).
4. **Scope of #61 children as blockers.** #102 lists #68, #69, #70 as blockers. Confirm whether all three are truly needed for the pilot or whether #102 may be descoped to run on the current queue and publication paths.
5. **Pilot data volume (20 + 20)** and the feedback session are human activities with no tooling; decide who owns counting and when.
6. **Baseline failures** (4, documented separately from regressions): the rdf-signals Windows file lock, two `cp1252` encoding tests (build-deposit, competency-parse) and one test that never authenticates (`test_contribution_queue_counts_and_list`; a fix exists as PR #83). They are unrelated to the pilot but should be cleared before relying on a green suite.
7. **Validation environment.** The `hg_validate` bare stack has not been run (per its README), and the pilot's Google OAuth path has not been exercised end to end by this work.
8. **Legacy sensitivity audit.** Backfill flags legacy records for human assessment; the audit itself is a human task that should finish before the pilot publishes anything from legacy data.

## 5. Suggested order (for the owner to decide)

1. Merge/decide #103 and the #104 stack in order, with the media question (Q1) answered first.
2. Resolve #109's questions; then #100 and #96.
3. #98 (no blockers) and #101 (no blockers) can proceed in parallel; #99 after #66.
4. Decide the #61 question (item 3 and 4 above); then #69 → #97.
5. Write Layer A as one test module as each ticket lands; run Layer B on `hg_validate` last, then produce the exit-criteria report with each line marked from real results.
