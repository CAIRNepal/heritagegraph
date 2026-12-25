# HeritageGraph MCP server

An [MCP](https://modelcontextprotocol.io) server that lets assistants answer questions over the
**HeritageGraph** knowledge graph, which covers the living heritage of the Kathmandu Valley
(`hg:` = `https://cair-nepal.org/heritagegraph/`).

**Self-contained.** The HeritageGraph ontology 1.1.0, its SHACL shapes, the 32 competency queries
and the Kathmandu demonstrator data ship in [`data/`](data/README.md). Nothing is downloaded at
build or run time; `pip install` followed by `python -m heritagegraph_mcp` gives a working server.

The design follows [BrainKB MCP](https://github.com/sensein/brainkb_mcp): a registry of
parameterised SPARQL queries behind generic tools, a per-caller rate limiter and read-only guards.
It adds one thing BrainKB does not have: **questions that no predefined query covers are answered
by generating SPARQL from the ontology with an LLM**. The generated query is validated and
repaired before its results come back.

The 32 competency questions are a **starting set, not a boundary**. Questions are never limited to
them, and the query library grows from the questions people ask.

## Architecture

![HeritageGraph MCP architecture](docs/heritagegraph_mcp_architecture.png)

```mermaid
flowchart LR
  C[MCP client<br/>Claude, IDE, agent] -->|stdio / streamable HTTP| AU
  RL -. 401 / 429 + retry_after .-> C

  subgraph S[HeritageGraph MCP server]
    AU[Auth<br/>API keys · curator keys] --> RL[Rate limiter<br/>read 120 · sparql 30 · nl 15 /min per caller<br/>≤4 in-flight · LLM 2000/day] --> T[Tools<br/>hg_ask · hg_generate_sparql · hg_qa_run<br/>hg_sparql · hg_search · hg_describe · hg_ontology]
    T --> R{Router}
    R -->|lexical score ≥ 0.72| Q[(Query library<br/>32 CQs · .rq packs<br/>lookups · learned)]
    R -->|ambiguous: LLM picks a candidate or none| Q
    R -->|no fit / mode=generate| GEN[Generator<br/>ontology slice + SHACL usage<br/>+ few-shot + linked entities]
    GEN --> V[Guard<br/>parse · read-only · no SERVICE<br/>declared non-deprecated terms · LIMIT]
    V -->|rejected / KG error / 0 rows:<br/>error + suggestions fed back| GEN
    Q --> V
    V --> K[KG backend]
    K --> A[Answer<br/>labels · LLM summary of rows only<br/>+ SPARQL + source]
    GEN -. worked .-> L[(Learned store<br/>pending → approved)]
    L -.-> Q
    O[Bundled ontology data/<br/>HeritageGraph.ttl 1.1.0 + SHACL<br/>CQs · ABox · BM25 index] --> GEN
    O --> V
  end

  K --> KG1[(rdflib in-process<br/>+ optional OWL-RL)]
  K --> KG2[(SPARQL endpoint<br/>Oxigraph · GraphDB · Fuseki)]
  GEN & R & A --> LLM[LLM<br/>Anthropic · OpenAI-compatible/Ollama<br/>or MCP sampling]
```

### How `hg_ask` answers a question

1. **Link entities.** Names in the question ("Taleju", "Indra Jatra", or Nepali "तलेजु") are matched
   against labels in the KG, in any language, to get candidate IRIs.
2. **Route.** The question is ranked lexically against every query in the library. A near-verbatim
   match runs straight away with no LLM call. Otherwise the LLM sees the top candidates and picks one
   only if its results contain everything asked. It is told the library is a starting set and is
   instructed **not** to force a match. With no LLM configured, a library query that needs an IRI
   (a place, a deity) still runs when its parameter declares a class (`# range:`) and the question
   names an entity of that class. The longest name written out in full wins ("Kathmandu District"
   over "Kathmandu"), and the answer's notes say which entity was used and what else matched.
3. **Generate** when nothing fits. The prompt is built from what the repo itself provides:
   - the slice of `HeritageGraph.ttl` relevant to the question (BM25 over labels, local names and
     definitions, expanded one hop along domain and range);
   - for each class, the properties its **SHACL shape** says instances actually carry, with value
     classes. This grounds the query better than `domainIncludes` alone;
   - the ontology's modelling patterns: event-mediated change, Tenure nodes, `SyncreticRelationship`
     instead of `owl:sameAs`, contested claims as `crminf:I2_Belief`, multi-calendar dates and
     multilingual labels;
   - the nearest library queries as few-shot examples, and the linked entities.
4. **Validate, run and repair.** The query must parse, be read-only and contain no `SERVICE` clause.
   Every `hg:` or `crm:` term must be declared in the ontology and not deprecated; the 50 deprecated
   LinkML container slots are excluded. A rejection, a store error or an empty result goes back to
   the model with the closest valid terms (`hg:enshrinedDeit` → `did you mean hg:enshrinedDeity?`).
   This repeats up to `HG_GEN_MAX_ATTEMPTS` times.
5. **Answer.** IRIs are given labels. The LLM summarises **only the returned rows**. The response
   always includes the SPARQL that ran and its source (`canned:cq7`, `canned:temples_by_deity`,
   `generated`), so every answer can be audited.
6. **Learn.** A generated query that returns rows is saved to the learned store. With
   `HG_AUTO_LEARN=true` it is reused at once. Otherwise it waits as *pending* until a curator approves
   it with `hg_save_query`. Approved queries are routed to like predefined ones and become few-shot
   examples.

`HG_NL_MODE` chooses the behaviour:

- `hybrid` (default): use a predefined query when one fits, otherwise generate.
- `generate`: always generate. The library is used only for examples.
- `predefined`: never send LLM-written SPARQL to the graph.

## Tools

| Tool | Purpose | Rate bucket |
|---|---|---|
| `hg_ask(question, limit?, allow_generation?, summarize?)` | Natural-language Q&A (the main entry point) | `nl` |
| `hg_generate_sparql(question)` | Draft a validated query without running it | `nl` |
| `hg_qa_list(category?, search?)` / `hg_qa_run(query_id, params?, limit?, offset?)` | Browse and run library queries; parameters are typed and escaped | `read` |
| `hg_sparql(query, limit?, offset?)` | Hand-written read-only SPARQL, guarded and paged | `sparql` |
| `hg_search(text)` | Find records by name; uses the platform search when `HG_PLATFORM_API_URL` is known, the graph otherwise | `read` |
| `hg_describe(iri, include_incoming?)` | Everything the graph says about one entity | `read` |
| `hg_ontology(term? \| search? \| kind?)` | Definitions, hierarchy, domain/range, SHACL property usage | `read` |
| `hg_learned_queries(status?)` | Review generated queries waiting for approval | `read` |
| `hg_save_query(question, sparql, query_id?, notes?)` | **Curator:** add a query or approve a pending one (needs an admin key on remote) | `curate` |
| `hg_match(names)` | Scored "is it already there?" for up to 100 names (platform only) | `read` |
| `hg_gaps(kind, field?)` | Records that lack a fact (platform only) | `read` |
| `hg_changes(since, kind?)` | Records created or updated since a date (platform only) | `read` |
| `hg_snapshot()` | Link and checksum of the public graph dump (platform only) | `read` |
| `hg_connections(ref, depth?)` | Neighbours of a record (platform only) | `read` |
| `hg_status()` | Backend, triple count, ontology version, LLM spend, limits | `read` |

Resources: `heritagegraph://ontology/overview` and `heritagegraph://queries/catalog`.
Prompt: `explore_heritage(topic)`.

## Growing the query library

There are three ways to add queries; none of them needs code changes:

- **Query packs.** Put `.rq` files in `queries/` (or list them in `HG_QUERY_PACKS`). Each file
  becomes a category. Block format:

  ```sparql
  # id: temples_by_deity
  # question: Which temples or structures enshrine a given deity?
  # keywords: shrine, enshrined, god, goddess
  # param: deity iri Deity IRI
  # range: deity hg:Deity
  # param: limit int Max rows = 50
  PREFIX hg: <https://cair-nepal.org/heritagegraph/>
  SELECT ?structure WHERE { ?e hg:enshrinedDeity {{deity}} ; hg:enshrinedInStructure ?structure } LIMIT {{limit}}
  ```

  A `# range:` line names the classes an `iri` parameter takes; `hg_ask` uses it to fill the
  parameter from the question when there is no LLM. Files in the `# CQn: question` format of
  `cq-abox-32.rq` also load.
- **Learned queries.** These come from `hg_ask` (see step 6 above).
- **Ontology updates.** The ontology is part of the codebase. To ship a new version, replace the
  files in `data/` and release. On restart, the new terms are available to the generator and the
  guard, and `hg_status` reports the version.

## Serving the HeritageGraph platform's graph

The bundled ontology (1.1.0) and its 32 competency questions describe a rich
event-based model: enshrinement events, tenures, custody transfers. The
platform's public graph is simpler. Temples are `hg:ArchitecturalStructure`,
placed with `crm:P55_has_current_location`, nested with `hg:located_in`, and
linked to deities with `hg:dedicated_to`. Three things keep the server honest
about that difference:

- **The platform vocabulary** (`data/platform/HeritageGraph-platform.ttl`). It
  is generated from the platform's LinkML schema with
  `scripts/sync_platform_vocab.py` (`make mcp-vocab`), and loaded alongside the
  release, so the guard accepts the live graph's own predicates.
- **A graph profile** (`data/platform/graph-profile.json`, made with
  `scripts/profile_graph.py`). It records which classes and predicates the
  data uses and what each class's instances carry. With a profile, prompt lines
  say how much data each term has, terms with data come first, the prompt gets
  short notes on how the served data is modelled, and library queries the data
  cannot answer are skipped. Against the platform only 6 of the 39 bundled
  queries can return anything.
- **The platform query pack** (`queries/platform.rq`, 15 queries): written in
  the platform's terms, each tested on a sample of its public graph: temples
  dedicated to a deity, what is recorded in a place and the places inside it,
  the records and the deities of a tradition, lists of festivals, deities and
  traditions, the parts of a festival, Wikidata lookups, map points, and counts
  (by type, per deity, in a place). A `# range:` line on a parameter lets
  `hg_ask` fill it from a name in the question when there is no LLM.

`HG_GRAPH_PROFILE` defaults to the platform profile when `HG_KG_BACKEND=sparql`
and to none for the bundled demo data. `hg_status` shows which ontologies and
which profile are loaded, and `hg_qa_list` marks each query `fits_served_data`.

## Reading the live platform

Point the server at the platform's CARE SPARQL proxy, never at Oxigraph
directly:

```bash
HG_KG_BACKEND=sparql HG_SPARQL_ENDPOINT=https://<api-host>/api/v1/sparql/ python -m heritagegraph_mcp
```

- **One graph.** The platform publishes into the named graph
  `https://cair-nepal.org/heritagegraph/graph/public`; its default graph is
  empty. The server adds `FROM <graph/public>` to every query
  (`HG_DEFAULT_GRAPH`, set by default with `HG_KG_BACKEND=sparql`), which also
  hides every other graph, `GRAPH ?g` included. A query that brings its own
  `FROM` or `FROM NAMED` is refused.
- **Restricted records.** A record whose access tier is not `public` never
  enters `graph/public` (`is_published_for_rdf` in
  `heritage_graph/apps/cidoc_data/publication_policy.py`), so the server cannot
  return it. The proxy reports the tiers it hides in `X-CARE-Tiers-Hidden`;
  answers carry that as `withheld`, with a note.
- **Record links and provenance.** Each record IRI in an answer gets its page on
  the site (`HG_SITE_URL`, default `https://heritagegraph.xyz`) and a
  provenance tier read from the platform's graph API
  (`/api/v1/cidoc/kg/graph/?scope=reviewed`, cached for
  `HG_RECORD_SOURCES_TTL_S` seconds). The tiers follow the site's own rule
  (`provenance-tier.ts`): a Wikidata or DANAM import stays "Imported from
  Wikidata, not yet reviewed" whatever its status, and answers that rely on
  such records say so in `provenance_note`. `HG_PLATFORM_API_URL` defaults to
  the origin of `HG_SPARQL_ENDPOINT`.
- **Status.** `hg_status` reports the API, site, graph and how many records have
  a known source, with the last error if the API could not be reached.

To test the whole chain on a laptop, serve a copy of an Oxigraph store, run the
platform against it, and run the end-to-end tests:

```bash
python scripts/serve_store.py --store /path/to/oxigraph_db-copy --port 7879
cd ../heritage_graph && RDF_QUERY_URL=http://127.0.0.1:7879 python manage.py runserver 127.0.0.1:8000
HG_E2E_ENDPOINT=http://127.0.0.1:8000/api/v1/sparql/ pytest tests/test_live_platform.py
```

`RDF_QUERY_URL` is the store's base URL; the proxy adds `/query` itself.

## Rate limiting and safety

Rate limiting lives in `heritagegraph_mcp/ratelimit.py` and is applied to **every tool** by the
`guarded(bucket)` decorator in `server.py`. A refused call returns
`{"status_code": 429, "bucket": ..., "retry_after_s": ...}`. All limits are set in `.env`
(`MCP_RATELIMIT_*`, `MCP_MAX_INFLIGHT_PER_CALLER`, `MCP_LLM_DAILY_BUDGET`, `HG_LLM_CONCURRENCY`).

- **Token bucket per caller and bucket** (`read` 120, `sparql` 30, `nl` 15 per 60 s by default).
  A caller can burst, and the bucket refills smoothly, so there is no cliff at the window edge.
  Callers are identified by a hashed API key when the token is one of the configured keys,
  otherwise by client IP: a made-up bearer token does not get a bucket of its own.
  `X-Forwarded-For` is trusted only from `MCP_TRUSTED_PROXIES`, and only its rightmost entry is
  used. stdio counts as a single local user and is exempt by default.
- **In-flight cap per caller** (4) and **LLM concurrency** (4). A **global daily LLM budget**
  bounds model spend. When the budget runs out, `hg_ask` falls back to lexical routing.
- **Read-only by construction.** Only the SPARQL query grammar is parsed, so updates cannot parse.
  `SERVICE` is refused (no SSRF through federation). `LIMIT` is enforced and clamped, and endpoint
  calls have timeouts.
- **Optional bearer API keys** (`MCP_API_KEYS`), with separate curator keys (`MCP_ADMIN_KEYS`).
  When keys are set, `/mcp` answers 401 before any MCP traffic (`http_app.py`); the tools check
  again, and only an admin key may call `hg_save_query`.
- **Host and Origin allow-lists** (`MCP_ALLOWED_HOSTS`, `MCP_ALLOWED_ORIGINS`). In a container
  the server binds to 0.0.0.0, where the SDK checks neither; with the list set, another Host gets
  421 and an unlisted browser Origin gets 403.

As in BrainKB, the limiter is per process. It is a first line of defence, not a replacement for a
WAF or gateway on a public deployment.

## Run

```bash
pip install -r requirements.txt

# local, stdio, bundled ontology + Kathmandu demonstrator ABox, no LLM (predefined + lexical routing)
python -m heritagegraph_mcp

# with generation
HG_LLM_PROVIDER=anthropic HG_LLM_API_KEY=sk-ant-... python -m heritagegraph_mcp
HG_LLM_PROVIDER=openai HG_LLM_BASE_URL=http://localhost:11434/v1 HG_LLM_MODEL=qwen2.5:14b python -m heritagegraph_mcp   # Ollama
HG_LLM_PROVIDER=sampling python -m heritagegraph_mcp   # use the connected client's own model

# answer CRM/PROV-only phrasings too (cq-inference.rq style): OWL 2 RL closure on load
HG_REASONING=owlrl python -m heritagegraph_mcp

# generation through OpenRouter (the key the platform's assistant uses)
HG_LLM_PROVIDER=openrouter HG_LLM_API_KEY=sk-or-... HG_LLM_MODEL=anthropic/claude-haiku-4.5 python -m heritagegraph_mcp

# local HTTP with its own Oxigraph and the demo data (development only)
docker compose up -d
scripts/load_oxigraph.sh data/HeritageGraph.ttl data/kathmandu-mini-abox.ttl your-data.ttl
# -> http://127.0.0.1:8080/mcp , health at /healthz
```

## Hosting beside the platform

Production runs as the `mcp` service in `docker-compose-dokploy.yml` at the
repository root (deploy steps: `documentation/deployment/DOKPLOY.md`). It reads
`graph/public` through the backend's CARE proxy at
`http://backend:8000/api/v1/sparql/`, never Oxigraph, and sends
`HG_PLATFORM_SERVICE_KEY` (the platform's `SPARQL_SERVICE_KEY`) so its queries
share one platform throttle bucket instead of the per-IP limit of 20 a minute.

Publicly it is reached at `https://heritagegraph.cair-nepal.org/mcp`: a path route on the
site's host, so `/mcp` is the only path exposed there and `MCP_ALLOWED_HOSTS` is that host.
The paths below other than `/mcp` are for the internal network.

| Path | What it answers |
| --- | --- |
| `/mcp` | The MCP endpoint (streamable HTTP). 401 without a valid key when `MCP_API_KEYS` is set. A browser (`GET` asking for `text/html`) gets a static connect page instead, shown before the key check; `MCP_PUBLIC_URL` sets the address it displays (`connect_page.py`). |
| `/healthz` | 200 while the process runs. The container health check. |
| `/readyz` | 200 when one `ASK` against the graph works, else 503 with the reason. |
| `/metrics` | Prometheus counters: calls per tool and outcome, time per tool, LLM use and budget, whether the platform API answered. Only with `MCP_METRICS_TOKEN` as a bearer token, or for a Host in `MCP_METRICS_HOSTS` (the internal `mcp:8080` Prometheus scrapes). Otherwise 404. |

Each tool call is logged as one line: tool, outcome, time and a short hash of
the caller (`MCP_LOG_JSON=true` for JSON lines). Questions, queries, keys and
results are not logged.

The hosted deployment uses `HG_LLM_PROVIDER=sampling`: the server holds no LLM key,
and questions needing a model go to the connected client's own model. Set
`MCP_LLM_DAILY_BUDGET=0` with it, since the budget also counts sampling calls.
Without any LLM the server still starts and answers with predefined
queries; `hg_status` shows why the LLM is off (`nl.llm_error`).

To check a deployment: `python scripts/smoke_http.py https://heritagegraph.cair-nepal.org --mcp-only --key <key>`
(`--mcp-only` because only `/mcp` is routed publicly on that host; omit it on a server whose
`/healthz` and `/readyz` you can reach)
(or `make mcp-smoke`, or the manual **MCP smoke test** workflow).

Client configuration: see `mcp.config.example.json`. For Claude Code, locally:
`claude mcp add heritagegraph -- python -m heritagegraph_mcp`; the hosted server:
`claude mcp add --transport http heritagegraph https://heritagegraph.cair-nepal.org/mcp --header "Authorization: Bearer <key>"`.

## Tests and evaluation

```bash
pytest -q          # 229 tests: guard, limiter, all 32 CQs, packs, learned store,
                   # NL pipeline with a scripted LLM (hallucinated term -> repair), MCP tools in-memory,
                   # the platform vocabulary and profile, the platform pack on a sample of its graph,
                   # graph scoping, record links and tiers, withheld notes, parameter filling,
                   # the hosted app (keys, hosts, readiness, metrics, rate limits over HTTP), LLM providers
HG_E2E_ENDPOINT=http://127.0.0.1:8000/api/v1/sparql/ pytest tests/test_live_platform.py   # a running platform
HG_LLM_PROVIDER=anthropic HG_LLM_API_KEY=... python scripts/eval_nl.py blind-cq
python scripts/eval_nl.py held-out      # uses the bundled data/held_out_cqs.csv
```

On the platform graph, `scripts/eval_platform.py` asks 40 questions (and 25 held-out ones) through
the server's own engine and scores them against gold answers computed from a snapshot of the
platform's `kg/graph` API (`make mcp-eval`). Without an LLM it answers 20 of the 25 held-out
questions correctly; one of the five it should have declined got an invented answer, since
fixed. Method, every
run and what still fails: `eval/platform/README.md`.

`blind-cq` removes the 32 CQ queries from the library and asks the 32 questions anyway. It scores
the generated answers against `cq_expected.json`, which measures how well the server handles
questions it has **no** predefined query for. `held-out` runs the external-expert questions
(protocol B3 in the ontology repo) and writes the answers next to the gold answers for grading.

## Layout

```text
heritagegraph_mcp/
  server.py        MCP tools, resources, auth and rate-limit gate, /readyz and /metrics
  http_app.py      hosted app: API key check before /mcp, uvicorn start-up
  platform.py      record pages and provenance tiers from the platform's graph API
  metrics.py       Prometheus counters (no query text or caller identity)
  logs.py          one log line per tool call, JSON logs
  nlq.py           route -> generate -> validate -> repair -> answer -> learn
  ontology.py      ontology + SHACL index, BM25 retrieval, prompt slices
  sparql_guard.py  read-only, vocabulary and deprecation checks, LIMIT enforcement
  qa_registry.py   typed, escaped query templates (after BrainKB's qa_registry)
  qa_queries.py    CQ loader, lookups, .rq pack loader
  learned.py       learned/curated query store
  kg.py            rdflib and SPARQL-endpoint backends
  llm.py           Anthropic, OpenAI-compatible, OpenRouter, MCP sampling
  ratelimit.py     token buckets, in-flight cap, daily LLM budget, caller identity
data/              bundled ontology: HeritageGraph 1.1.0 TTL, SHACL, CQs, demonstrator ABox,
                   expected answers, held-out CQ sheet (CC BY 4.0, CAIR-Nepal)
queries/           starter query pack; platform.rq for the platform's public graph
scripts/           load_oxigraph.sh, eval_nl.py, sync_platform_vocab.py, profile_graph.py,
                   serve_store.py (local SPARQL endpoint), smoke_http.py (deployment check),
                   eval_platform.py, platform_gold.py, snapshot_platform_graph.py (evaluation)
eval/platform/     graph snapshot, questions, gold method and every evaluation run
```
