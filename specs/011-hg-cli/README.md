# hg: the HeritageGraph command line

- Status: proposal, nothing implemented
- Date: 2026-12-25
- Builds on: `CAIRNepal/hg-skill` (the existing `hg` pipeline command, and its `docs/proposals/contributor-copilot-plan.md`), `heritagegraph_mcp/`, `specs/009-search-and-retrieval`
- Needs CAIR-Nepal Discord sign-off before work starts: see [Decisions](#decisions)

## Goal

One command, `hg`, that does for HeritageGraph what `gh` does for GitHub. You sign in once in the browser. After that, everything your account can do on the website you can do from a terminal, a script or an AI agent.

It has two halves:

| Half | What it does | Needs sign-in |
|---|---|---|
| **Platform** | Search, read, contribute, upload, review and administer through the REST API | Only for private or write actions |
| **Runs** | Turn a source document into a checked dataset on your own computer | No. Files stay local until `hg submit` |

`hg submit` joins the two.

### Done means

1. Every operation in the `/api/v1/` API is reachable. A CI check proves it (see [Coverage](#coverage)).
2. A contributor goes from a PDF to a submitted dataset, and answers a reviewer's comments, without opening the website except to sign in.
3. An agent can do the same work using only `--json` output and exit codes.

## What exists today

Checked on 2026-12-25 against this repository at `a2ace258c` and `hg-skill` at `721e91c`.

| Piece | State |
|---|---|
| `hg` in `hg-skill` | Works: `sync`, `doctor`, `run`, `diff`, `bundle`, `eval`. Built with `argparse`. Only runs from an editable checkout. |
| `hgcli` folder | A Typer scaffold with placeholder commands. Nothing committed. Already lists `httpx`, `keyring`, `rich` and `pydantic`. |
| REST API | 552 distinct operations under `/api/v1/` in the generated schema, after removing the `/data/api/` duplicates. |
| Sign-in for tools | None. Production accepts Google tokens and short-lived JWTs whose issuing route is switched off. |
| Upload | `POST /api/v1/data/dataset-submissions/`: one Turtle file, validated, then decided by a moderator. |
| Hosted MCP server | Read-only, shared API keys, no user identity. |

### Problems that block the goal

These come first, because `hg submit` cannot work without them.

| # | Finding | Evidence | Consequence |
|---|---|---|---|
| B1 | **The platform rejects what the skill produces.** The skill writes ontology 2.0.0 IRIs under `https://w3id.org/heritagegraph/`. The platform requires subjects under `https://cair-nepal.org/heritagegraph/resource/<key>/<token>`, and its schema still uses the old namespace. | Both expected-output graphs in `hg-skill/tests` were run through `validate_turtle`. Both failed with namespace errors and with "no rdf:type the catalog supports". The platform's own sample passed. | Every upload fails until there is a conversion step or the platform migrates. |
| B2 | **The formats differ.** The bundle graph is N-Quads with JSON files beside it. The upload takes a single `.ttl`. | `package_bundle.py`; `dataset_submissions/views.py` | The review summary, evidence and rights files have nowhere to go. |
| B3 | **Only 7 classes become catalog records:** structure, monument, festival, deity, person, guthi, ritual. Shapes also reject a file's untyped or unsupported records. | `CLASS_KEY` in `catalog_sync.py`, `dataset-profile-shacl.ttl` | Places, events and sources from a run would be lost or refused. The CLI must say so before upload. |
| B4 | **There are three address forms for one entity:** `cair-nepal.org/heritagegraph/resource/...` (validator default), `api.heritagegraph.xyz` (Dokploy default) and `api.heritagegraph.cair-nepal.org/...` (live graph, per the skill plan). | `settings/base.py`, `docker-compose-dokploy.yml` | Reusing a live entity's IRI in an upload fails validation. |
| B5 | **A CLI token would be sent to Google and refused.** `GoogleTokenAuthentication` treats any unfamiliar bearer token as a Google one. | `_is_foreign_token("hgu_abc123")` returns `False` | The new authentication class must run first. |
| B6 | **A reviewer cannot ask for changes on a dataset.** They approve, or reject with one free-text reason. There are no comments on individual facts and no dataset notifications. | `transitions.py`, `views.py` | "Comments come back as questions" needs a small backend addition. |

### Answers to the skill's open questions

| Question | Answer from the code |
|---|---|
| Are uploads private until accepted? | **Yes.** Only the uploader and moderators can open or download one, and nothing enters the graph before approval. After approval the whole file is published, so anything a moderator misses becomes public. An upload flagged `contains_sensitive` cannot be approved at all. |
| Which format, and can it carry the review summary? | One `.ttl`, up to 20 MB and 500,000 triples by default. **No**, there is no field for a summary beyond the free-text description. |
| Will `api.heritagegraph.cair-nepal.org` stay permanent? | **Not promised anywhere**, and the settings disagree (B4). Needs a decision. |
| How is material removed when consent is withdrawn? | An operator runs `manage.py unpublish_dataset`. Contributors have no way to request it. Reviewers can withdraw photos through the API. |

## Design

### One command, two packages

```
heritagegraph-cli          installs `hg`. Small: Typer, httpx, keyring, rich
  heritagegraph-cli[runs]  adds heritagegraph-skills: ingest, resolve, SHACL, bundle, mirror
```

- The CLI gets its own repository, `CAIRNepal/hg-cli`, started from the `hgcli` scaffold.
- `hg-skill` keeps the pipeline code but stops installing its own `hg`. It registers its commands through a Python entry point (`heritagegraph_cli.commands`), so `hg run`, `hg diff` and the rest keep working under the same names.
- Someone who only searches or reviews never downloads the RDF libraries. Running `hg run` without the extra prints the install command.
- This requires `hg-skill` to work as a normal package. Today it finds `skills/` and `schemas/` relative to the checkout.
- Python 3.11 or later. Install with `uv tool install heritagegraph-cli` or `pipx`. The skill's `bootstrap.py` installs the same package instead of cloning the repository.
- **Name clash:** Mercurial also installs `hg`. The package installs `heritagegraph` as a second name, and `hg doctor` reports which program `hg` resolves to.

### Command style

- Platform: `hg <thing> <action>`, as in `gh`: `hg record view`, `hg review approve`.
- Runs: short verbs, because they are typed constantly: `hg next`, `hg decide`.
- A run argument can be left out inside a run folder.
- `--web` opens the matching page.
- Records are named by reference (`structure/72`, `hg-structure-72`), full IRI or page URL. All commands accept all forms.

### Contract for scripts and agents

This matters as much as the commands. It is versioned, tested, and in place from the first release.

| Rule | Detail |
|---|---|
| `--json` everywhere | Data on stdout as `{"schema": "hg.record.view/1", "data": ..., "next": ...}`. Fields may be added, never renamed, within a version. `--jq` filters it. |
| Messages on stderr | Progress, warnings and hints never mix with data. |
| Errors explain the fix | `{"error": {"code": "iri_outside_namespace", "message": "...", "hint": "...", "command": "hg check --fix iri"}}` |
| `--dry-run` | On every command that changes something. Shows the exact change or request. |
| `--yes` | Skips confirmations, except the ones listed under [Agents](#agents-and-human-decisions). |
| No surprise prompts | Without a terminal, a missing value is an error naming the flag. It never hangs. |
| Safe retries | Waits as told by `Retry-After`. Never repeats a write unless the server can recognise the repeat. |
| Help as data | `hg help --json` lists every command, flag, scope and exit code. |

| Exit code | Meaning | What an agent does |
|---|---|---|
| 0 | Success | Continue |
| 1 | Unexpected failure | Report it |
| 2 | Wrong usage | Fix the arguments |
| 3 | Not found | Search again |
| 4 | Not signed in, or expired | Ask the person to run `hg auth login` |
| 5 | Not allowed | Stop. Name the missing role or scope |
| 6 | Conflict or wrong state | Re-read, then decide |
| 7 | Checks failed, or questions are blocking | Run `hg next` |
| 8 | Still in progress | Wait, or use `--watch` |
| 9 | Offline, rate limited or server down | Retry later |

## Signing in

```
$ hg auth login
! First copy your one-time code: WDJB-MJHT
Press Enter to open https://<curator app>/device ...
✓ Signed in as nabin (contributor)
  Scopes: read, contribute
```

This is the OAuth device flow (RFC 8628), the one `gh` uses. The person signs in with Google on the website as usual and approves the code there. It works over SSH and in containers, and the CLI never sees a Google credential.

### Backend work

| Piece | Where | Notes |
|---|---|---|
| `ApiToken` model | `apps/users` | Stores a SHA-256 hash, never the token. Name, scopes, created, last used, expiry, revoked. Prefix `hgu_` so leaked tokens can be recognised. |
| `DeviceGrant` model | `apps/users` | Hashed device code, user code, requested scopes, 10-minute life, single use. |
| `POST /api/v1/auth/device/code/` | anonymous, throttled | Starts the flow |
| `POST /api/v1/auth/device/token/` | anonymous, throttled | Polled by the CLI |
| `POST /api/v1/auth/device/approve/` | Google session only | Called by the approval page. A CLI token cannot approve another. |
| `GET`, `DELETE /api/v1/auth/tokens/` | signed in | List and revoke |
| `ApiTokenAuthentication` | **first** in the class list | Fixes B5. Also add `hgu_` to `_is_foreign_token`. |
| `/device` page and a token list in `/account` | curator app | Existing components. Shows the requesting device and the scopes in plain words. |

Tokens last 90 days, and expire after 30 days without use. Review and administration scopes last 8 hours.

### Scopes

A scope can only narrow what the account may do. Roles still decide everything else.

| Scope | Allows | Default |
|---|---|---|
| `read` | What the account can read | Yes |
| `contribute` | Create and edit own contributions, upload, comment | Yes |
| `review` | Review queue, decisions, flags, identity candidates | On request |
| `moderate` | Dataset decisions, proposals, merge requests | On request |
| `admin` | Roles, users, partner institutions | On request |

`hg auth refresh --scopes review` adds one later.

Many views set their own permission classes, so a default permission class would be skipped. The authentication class therefore maps each route and method to a scope. An unmapped write is refused. A test fails when a new route has no mapping, in the same way `ROUTE_COVERAGE` works for visibility.

### On the user's computer

- Tokens go in the system keyring. If there is none, `hg` says so and uses a file only the user can read.
- `HG_TOKEN` and `HG_HOST` override it for CI. Several hosts and accounts are supported, for production, staging and local.
- Against a local server with dev auth on, `hg auth login --host localhost:8000 --dev-user <email>` uses the existing `X-Dev-User` header.
- A token is never printed except by `hg auth token`, never logged, and never sent to a host other than its own.

## Commands: platform

### Account and setup

| Command | Purpose |
|---|---|
| `hg auth login`, `logout`, `status`, `refresh`, `token`, `switch` | Sign-in and accounts |
| `hg auth tokens list`, `revoke` | Tokens on other devices |
| `hg status` | Your overview: contributions needing action, notifications, queue counts if you review |
| `hg profile view`, `edit`, `stats`, `progression` | Your profile, or view someone else's |
| `hg terms view`, `accept` | Contributor terms. Required before the first contribution |
| `hg config get`, `set`, `list` | Host, output format, editor, pager |
| `hg alias set`, `list`, `delete` | Your own shortcuts |
| `hg completion <shell>`, `hg version`, `hg doctor` | `doctor` extends the current one with sign-in, server version and ontology version checks |
| `hg open <ref>` | Open anything in the browser |

### Find and read

| Command | Purpose |
|---|---|
| `hg search <text>` with `--kind`, `--place`, `--period`, `--from`, `--to` | Ranked search with facets |
| `hg find "<name>"` with `--kind`, `--near`, `--file names.csv` | **Is this already in the graph?** Ranked matches across spellings and scripts, with reasons |
| `hg record list`, `view`, `related`, `versions`, `facts` | Records of any type |
| `hg record download <ref> --format ttl\|jsonld\|json` | Export |
| `hg media download <ref>` | Photos you may see |
| `hg graph view <ref> --depth 2`, `stats` | Neighbours, and graph size |
| `hg gaps` with `--kind`, `--place`, `--for <run>` | Missing facts |
| `hg connections <ref>` | What is one or two steps away |
| `hg changes --since <date>` | What changed since your last sync |
| `hg sparql "<query>"` or `-f file.rq` | Read-only SPARQL. Output as table, CSV or JSON |
| `hg ask "<question>"` | A sourced answer from the assistant |
| `hg story list`, `view`, `tell`, `plan`, `withdraw` | Story mode |
| `hg schema list`, `hg schema <class>` | Fields, allowed values and a filled example, from the live registry |
| `hg date "NS 822"` with `--to bs` | Converts between Nepal Sambat, Bikram Sambat, Shaka and CE. Shows a range when a year spans two. Works offline |

### Contribute

| Command | Purpose |
|---|---|
| `hg record create <kind>` with `--field k=v`, `--from file.json`, `--editor` | Create a record of any type |
| `hg record edit <ref>`, `revert`, `delete` | Edits go to review. Published content stays live |
| `hg record submit <ref>`, `history`, `diff` | Send for review and compare revisions |
| `hg assertion list`, `create`, `edit` | Sourced facts |
| `hg source list`, `create`, `edit`, `manifest` | Data sources |
| `hg photo add <ref> <files>` | Requires licence, credit, consent and alt text. Warns about GPS data and offers to strip it |
| `hg fork create`, `list`, `diff`, `lineage` | Alternative versions of a record |
| `hg proposal create`, `list`, `submit`, `withdraw`, `audit` with `--type entity\|relationship\|schema` | Proposals |
| `hg submit <run or file.ttl>` | Convert, check and upload a dataset |
| `hg submission list`, `view`, `watch`, `download`, `comments`, `resubmit` | Follow a dataset |
| `hg work list`, `view` | All your contributions and their stage |
| `hg import table <file.csv>` | Tabular import job |
| `hg comment add`, `list`, `edit`, `delete` | Comments |
| `hg reaction toggle`, `hg share` | Reactions and shares |
| `hg note list`, `create` | Visitor (QR) notes |

`hg record create` reads fields from `GET /api/v1/cidoc/schema/registry/`. One command covers all 23 record types, and new types work without a CLI release.

### Work together

| Command | Purpose |
|---|---|
| `hg project list`, `create`, `view`, `edit`, `delete`, `transition`, `activity`, `graph`, `download`, `history` | Projects |
| `hg project member`, `asset`, `entity`, `comment` with `list`, `add`, `edit`, `remove` | What is inside one |
| `hg mr create`, `list`, `view`, `diff`, `close` | Merge requests |
| `hg org list`, `create`, `view`, `edit`, `join`, `leave`, `members` | Organisations |
| `hg notification list`, `read`, `watch` | Notifications |
| `hg activity` with `--user`, `--type` | Activity feed |
| `hg people list`, `leaderboard` | Contributors |

### Review and administer

Commands you may not use still appear in help, marked with the role they need.

| Command | Purpose | Scope |
|---|---|---|
| `hg review list`, `next`, `view`, `stats`, `policy` | Queue and workspace, conflicts first | `review` |
| `hg review approve`, `request-changes`, `reject`, `escalate` | Decide on a contribution | `review` |
| `hg review flag`, `unflag`, `history` | Flags and past decisions | `review` |
| `hg review apply`, `application` | Apply for a reviewer role and follow it | `contribute` |
| `hg identity list`, `view`, `resolve`, `conflicts`, `suggest` | Duplicate candidates | `review` |
| `hg identity merge`, `split`, `lock`, `unlock`, `audit` | Identity clusters | `review` |
| `hg link candidates`, `add`, `stale`, `update` | DBpedia and other external links | `review` |
| `hg alert list`, `resolve`, `ignore` | Curator alerts | `review` |
| `hg note review`, `hg photo withdraw`, `hg fork merge`, `reject`, `promote` | Other review work | `review` |
| `hg submission queue`, `approve`, `reject`, `request-changes`, `retry` | Dataset moderation | `moderate` |
| `hg proposal approve`, `reject`, `publish`, `hg mr approve`, `reject`, `request-changes`, `hg project rollback` | Other moderation | `moderate` |
| `hg admin user list`, `view`, `hg admin role list`, `assign`, `edit`, `remove` | People and roles | `admin` |
| `hg admin partner list`, `create`, `edit`, `delete` | Partner institutions | `admin` |

The server already prevents people from reviewing their own work. The CLI shows that refusal clearly and does not repeat the rule.

### Everything else: `hg api`

```bash
hg api data/my-work/ --paginate
hg api -X POST data/review-flags/ -f entity=<id> -f reason="..."
```

Like `gh api`: any endpoint, already signed in. It makes the whole API reachable from the first signed-in release, before each area has its own command.

## Commands: runs

Every check produces the same kind of issue, and every answer goes in one decision log. Both formats are defined in the skill plan and are not repeated here.

### Must have

| Command | Purpose |
|---|---|
| `hg status <run>` | Where the run stands and the one best next step |
| `hg next` | One question, with evidence, options and a recommendation. Blocking ones first, similar ones grouped |
| `hg decide <issue> <option> --note "..."` | Record the answer. Overriding a warning needs a note |
| `hg undo [decision]` | Reverse it. Nothing is erased from the log |
| `hg check` | Schema, SHACL, ontology, evidence, dates, location and consent together, with a fix for each problem. **Includes the platform's upload rules**, so a file that passes here is not refused there |
| `hg edit <entity> <field> <value>` | Change one fact safely and log it |
| `hg explain <entity> [field]` | The source line, conversion, match reason and decisions behind a fact |

`hg schema`, `hg find` and `hg date` are listed under the platform but work offline too, using the synced copy.

### Next

| Command | Purpose |
|---|---|
| `hg ingest <file or folder>` | One command for PDF, tables, JSON, text and TEI. Images and scans later |
| `hg run` | Existing. Continues from wherever the run stopped |
| `hg conflicts`, `hg gaps --for <run>`, `hg links` | Contradictions, gaps this document may fill, and connections |
| `hg runs` | All runs, with status and open questions |
| `hg merge <runs>` | Combine finished runs and check them again |
| `hg diff --between <a> <b>` | What changed, by entity name |
| `hg recheck --all` | Check old runs against a new ontology |
| `hg complete` | Final checklist and sign-off. Any later change cancels the sign-off |
| `hg impact` | What the contribution adds |
| `hg log` | What happened, in plain words |
| `hg ui` | Local review page, on localhost only |
| `hg sync`, `hg bundle`, `hg eval` | Existing. `sync` can also build its mirror from the public endpoint |

### `hg submit`, step by step

1. Refuse only if the data is broken: invalid RDF, failed SHACL, or a file the platform cannot accept.
2. Show the warnings that were overridden, choices about location and consent, and facts nobody checked.
3. Convert the run to the platform's profile (B1 to B4): rewrite addresses, reuse `<key>/<number>` for entities already in the graph, and give new ones a stable temporary id. **List every fact that will not be carried over, and why.**
4. Ask for the title, institution and licence, or read them from the run.
5. Ask for confirmation, then upload once. The server already refuses identical bytes, so a retry cannot create a duplicate.
6. Save the submission id in the run. `hg submission watch` follows it.
7. When a reviewer comments, `hg status` fetches the comments and they become questions in `hg next`. `hg submit` then sends the correction as a resubmission.

The conversion starts from `tools/kg_export_to_dataset.py`, which already rewrites addresses and reports what it drops. When the platform moves to ontology 2.0.0, most of step 3 disappears.

## Agents and human decisions

The project's rule is that nothing a model produces is published without human review. A CLI makes it easy for an agent to act as a person, so:

- `hg auth login` grants only `read` and `contribute`. An agent cannot approve anything unless the person adds that scope.
- **These always need a person at a terminal,** and `--yes` does not skip them: accepting contributor terms, signing off a run, approving or publishing, merging or splitting identities, and changing roles.
- The CLI cannot fully prove who is typing. It records `terminal`, `agent` or `ui` with each decision, sends the client name with each request, and shows it to the reviewer.
- Text from sources, records and comments is data. JSON output keeps it in its own fields so an agent does not mistake it for an instruction.
- Run files, questions and logs stay on the computer. Only `hg submit` uploads run content. `hg check` never sends it. `hg find` looks in the local copy unless `--online` is given, because even names can be sensitive.
- No telemetry.

## Backend changes

All are additions to `v1`.

| # | Change | Needed for |
|---|---|---|
| P1 | Device sign-in, tokens and scopes | Every write |
| P2 | One entity address and one ontology version, with redirects or an alias table | `hg submit`, reuse of entities |
| P3 | Optional `review_summary`, `evidence` and `rights` files on a dataset submission, shown first to the moderator, never public | Reviewer sees decisions first |
| P4 | `CHANGES_REQUESTED` status and comments tied to a subject and property, plus notifications | Comments become questions |
| P5 | `POST /dataset-submissions/validate/`: check without saving | Optional server-side `--dry-run` for data that is safe to send |
| P6 | Withdrawal request for a published dataset, decided by a moderator, using the logic in `unpublish_dataset` | Consent withdrawal |
| P7 | `GET /graph/snapshot/`: link, checksum, date and ontology version of the public graph | Offline matching, `hg sync` |
| P8 | `POST /search/match/`: many names with type, place and coordinates in, ranked matches with reasons out | `hg find`, `hg_match` |
| P9 | `GET /graph/changes/?since=`, and gap queries | `hg changes`, `hg gaps` |
| P10 | Publish the platform's upload shapes and limits at a public address | `hg check` matches the server |
| P11 | Complete the OpenAPI schema | Generating it today gives 700 errors, too loose to generate a client from. The CLI uses a small hand-written client and the schema only for coverage |

## MCP server

### Fix first

| Fix | How |
|---|---|
| Remove contributor emails from `hg_describe` | Return the chosen display name only. Add a test over all tool outputs. The skill plan reports this on the live server, so also check where the value enters the public graph |
| `hg_search` handles diacritics and Devanagari | Call the platform's `/api/v1/search/`, which already folds accents and leaves Devanagari intact, instead of its own substring query. Spelling variants come with P8 |
| `hg_ask` works without help from the client | Configure a server model with the existing daily budget. Until then, return the closest predefined queries and the terms to use, not an error |
| Move to ontology 2.0.0 | Together with P2, never before it |

### New tools

| Tool | Notes |
|---|---|
| `hg_match` | Thin wrapper over P8 |
| `hg_snapshot` | P7 |
| `hg_gaps`, `hg_connections` | Predefined queries shared with the CLI |
| `hg_changes` | P9 |
| `hg_submit`, `hg_submission_status`, `hg_review_comments` | **On the local server, not the hosted one** |

**Change from the suggestion:** the hosted server identifies callers by shared API keys, so it cannot know who is submitting. `hg mcp serve` runs a local MCP server that uses the signed-in `hg` account and offers these three tools plus `hg_status`, `hg_next`, `hg_decide`, `hg_undo` and `hg_check`. `hg mcp install` registers it with Claude Code and other clients. The hosted server stays read-only until it supports sign-in per user.

Validation stays out of the hosted server, as suggested, so unpublished or restricted text is never sent there.

## How the skill uses it

1. `hg doctor --json`, and `hg auth status` if the person wants to upload.
2. `hg ingest`, then extraction by the agent, using `hg schema` for terms, `hg find` for existing entities and `hg date` for years.
3. Loop: `hg check`, `hg next`, ask the person, `hg decide`.
4. The person runs `hg complete` and `hg submit`.
5. Later, `hg status` brings back review comments, and the loop continues.

`SKILL.md` becomes shorter: rules move into the commands, where they are tested. `hg skill install`, `update` and `list` manage it.

## Coverage

"Every feature" is checked by a file, not by memory.

- `coverage.yaml` in the CLI lists each API operation with its command, or a reason it has none.
- CI compares it with the platform's schema. A new endpoint without an entry fails the check, and so does an entry whose endpoint is gone.
- Use the generated schema, not the documentation. `AGENTS.md` lists `staff-directory/`, `onboarding/` and reviewer-application approval, which are not in `main`'s URL configuration.
- A few routes are missing from the schema and need manual entries: SPARQL, linked data, health and the root-level user routes.

| API area | Command |
|---|---|
| 23 typed record endpoints, `cultural-entities`, `revisions`, `contribute/*`, `entity`, `person_revisions`, `public/records`, `discovery`, `featured`, `related` | `hg record` |
| `assertions`, `relationship-predicates`, `project-assertion-history` | `hg assertion`, `hg project history` |
| `data_sources` | `hg source` |
| `entity-clusters`, `identity-candidates`, `identity-summary` | `hg identity` |
| `search`, `public/suggest`, `vocabulary` | `hg search`, `hg find` |
| `kg/*`, `sparql`, `lod/*` | `hg graph`, `hg sparql`, `hg record download` |
| `schema/registry`, `assist/suggest-field` | `hg schema`, `hg record create --suggest` |
| `dbpedia/*`, `reconciled-links` | `hg link` |
| `dataset-submissions` | `hg submit`, `hg submission` |
| `my-work` | `hg work` |
| `review-queue`, `contribution-queue`, `review-workspace`, `review-flags`, `reviewer-dashboard`, `review-decisions-profile`, `reviewer-applications` | `hg review` |
| `reviewer-roles`, `platform-admin/users`, `partner-institutions` | `hg admin` |
| `entity-`, `relationship-` and `schema-extension-proposals` | `hg proposal` |
| `projects/*`, `merge-requests` | `hg project`, `hg mr` |
| `forks`, `entities/<id>/diff`, `comments`, `reactions`, `shares` | `hg fork`, `hg record diff`, `hg comment`, `hg reaction`, `hg share` |
| `public-contributions`, `gallery-media`, `curator-alerts` | `hg note`, `hg photo` and `hg media`, `hg alert` |
| `organizations`, `notifications`, `activities`, `activity-logs`, `contributors`, `leaderboard` | `hg org`, `hg notification`, `hg activity`, `hg people` |
| `user/*`, `personal-stats`, `user-stats`, `progression`, `contributor-consent` | `hg profile`, `hg terms` |
| `assistant/*`, `stories/*` | `hg ask`, `hg story` |
| `tabular-import-jobs`, `i18n/convert-date` | `hg import`, `hg date` |

**Left out, with reasons:**

| Not covered | Why |
|---|---|
| `ocr-documents`, `ocr-chunk-uploads` | OCR is suspended. Add `hg import document` when it returns. `hg api` still reaches them |
| `submissions`, `moderations`, `submission-suggestions`, `form-submit`, `projects/bundle-upload` | Legacy or retired. Reading old submissions works through `hg api` |
| `testme`, `testthelogin`, `search/click`, `stories/played`, CAPTCHA | Internal checks and website counters |
| Operator commands: graph rebuild, orphan purge, search reindex, assistant kill switch | They run on the server through `manage.py` and have no API. Making them remote would add risk for a job few people do |

## Build order

Tracks A and B can run at the same time. Each phase ends with something usable.

| Phase | Work | Done when |
|---|---|---|
| **0. Agree** | The [decisions](#decisions) below. Fix the email exposure | Answers are recorded in an ADR |
| **A1. Read** | Package, release pipeline, JSON contract, exit codes, `search`, `record view`, `schema`, `date`, `sparql`, `graph`, `api`, coverage check. Needs no backend change | A new user installs `hg` and finds a temple without signing in. The contract tests pass on Windows, macOS and Linux |
| **A2. Sign in** | P1, `hg auth`, `status`, `work`, `notification`, `profile`, `terms` | Login works on a laptop and over SSH. A revoked token stops working at once. A `read` token cannot write anywhere, proved by a test over all routes |
| **B0. Repair** | Skill phase 0: reuse existing entities, keep same-named temples apart, bring back the duplicate check, make the pipeline a normal package | A run with `structure/72` reuses it. Two Narayan Mandirs stay two |
| **B1. Ask and remember** | The must-have run commands | A contributor finishes a run by answering questions, and a rerun asks nothing twice |
| **C1. Submit** | P2, P3, P10, `hg submit`, `hg submission` | A real run is uploaded, passes the platform's validator and is approved on staging. Every dropped fact was listed |
| **C2. Comments return** | P4, P6, resubmission | A reviewer's comment on a fact appears in `hg next`, and the correction reaches the reviewer |
| **A3. Contribute** | `record create` and `edit`, `photo`, `source`, `assertion`, `proposal`, `project`, `mr`, `org`, `comment` | Any of the 23 record types can be created from the terminal |
| **A4. Review** | `review`, `identity`, moderation, `admin` | A reviewer clears a queue without the website, and the human-only steps hold |
| **B2. Think ahead** | P7 to P9, better matching, `conflicts`, `gaps`, `links`, `runs`, `merge`, `complete`, `impact`, MCP tools and `hg mcp` | Matching finds more true duplicates on the test set with no more wrong merges |
| **B3. See and read** | `hg ui`, images and OCR | Two or three contributors finish a real document without help |
| **A5. Finish** | Remaining commands, `v1.0` | Every operation in `coverage.yaml` has a command or a reason |

Start with **A1 and B0**. Neither depends on the backend or on the decisions about addresses.

## Testing

- **Contract:** saved `--json` output for each command. A changed or missing field fails.
- **Against the real backend:** CI starts Django in development mode with `seed_dev_users` and runs the main journeys as contributor, reviewer and moderator.
- **Permissions:** each scope against each route, including anonymous and forbidden cases.
- **Upload agreement:** the same files go through `hg check` and the platform's `validate_turtle`, and the verdicts must match. This would have caught B1.
- **Skill:** `hg eval` before and after each run-related change.
- **Platforms:** Windows, macOS and Linux, including Devanagari output in Windows terminals.

## Risks

| Risk | Response |
|---|---|
| A stolen token | Hashed on the server, narrow scopes, expiry, revocation in `/account`, short life for review scopes |
| Bulk low-quality uploads | Existing limit of 20 uploads a day, plus review. Watch the queue length after release |
| Addresses change after people have cited them | Settle P2 before C1 |
| Two repositories drift apart | Nightly coverage and upload-agreement checks against `main`. `hg` reads the server version and warns |
| Too large to finish | `hg api` covers everything early, so named commands can follow demand |
| Limits built for browsers | SPARQL allows 20 requests a minute per address. `hg` prefers search, batch matching and the local copy |

## Decisions

**Take to Discord** (these change authentication, access or the data model, which `CLAUDE.md` reserves for discussion):

1. Device sign-in and scoped tokens (P1).
2. The one permanent entity address, and when the platform moves to ontology 2.0.0 (P2). **Recommended:** `https://w3id.org/heritagegraph/resource/<key>/<id>`, redirecting to the current site, with old addresses kept as aliases. It survives a change of domain.
3. The `CHANGES_REQUESTED` status and reviewer comments for datasets (P4).
4. Withdrawal requests (P6).

**For the maintainers, with the default this plan uses:**

5. Repository: a separate `CAIRNepal/hg-cli`, with the pipeline as an add-on.
6. Command name: `hg`, with `heritagegraph` as a second name.
7. Token life: 90 days, and 8 hours for review and administration.
