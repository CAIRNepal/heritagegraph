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
   instructed **not** to force a match.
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
| `hg_search(text)` | Find entities by label in any language | `read` |
| `hg_describe(iri, include_incoming?)` | Everything the graph says about one entity | `read` |
| `hg_ontology(term? \| search? \| kind?)` | Definitions, hierarchy, domain/range, SHACL property usage | `read` |
| `hg_learned_queries(status?)` | Review generated queries waiting for approval | `read` |
| `hg_save_query(question, sparql, query_id?, notes?)` | **Curator:** add a query or approve a pending one (needs an admin key on remote) | `curate` |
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
  # param: limit int Max rows = 50
  PREFIX hg: <https://cair-nepal.org/heritagegraph/>
  SELECT ?structure WHERE { ?e hg:enshrinedDeity {{deity}} ; hg:enshrinedInStructure ?structure } LIMIT {{limit}}
  ```

  Files in the `# CQn: question` format of `cq-abox-32.rq` also load.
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
- **The platform query pack** (`queries/platform.rq`): queries written in the
  platform's terms, each tested on a sample of its public graph: temples
  dedicated to a deity, what is recorded in a place and the places inside it,
  traditions, Wikidata lookups, map points and dedication counts.

`HG_GRAPH_PROFILE` defaults to the platform profile when `HG_KG_BACKEND=sparql`
and to none for the bundled demo data. `hg_status` shows which ontologies and
which profile are loaded, and `hg_qa_list` marks each query `fits_served_data`.

## Rate limiting and safety

Rate limiting lives in `heritagegraph_mcp/ratelimit.py` and is applied to **every tool** by the
`guarded(bucket)` decorator in `server.py`. A refused call returns
`{"status_code": 429, "bucket": ..., "retry_after_s": ...}`. All limits are set in `.env`
(`MCP_RATELIMIT_*`, `MCP_MAX_INFLIGHT_PER_CALLER`, `MCP_LLM_DAILY_BUDGET`, `HG_LLM_CONCURRENCY`).

- **Token bucket per caller and bucket** (`read` 120, `sparql` 30, `nl` 15 per 60 s by default).
  A caller can burst, and the bucket refills smoothly, so there is no cliff at the window edge.
  Callers are identified by a hashed API key, otherwise by client IP. `X-Forwarded-For` is trusted
  only from `MCP_TRUSTED_PROXIES`, and only its rightmost entry is used. stdio counts as a single
  local user and is exempt by default.
- **In-flight cap per caller** (4) and **LLM concurrency** (4). A **global daily LLM budget**
  bounds model spend. When the budget runs out, `hg_ask` falls back to lexical routing.
- **Read-only by construction.** Only the SPARQL query grammar is parsed, so updates cannot parse.
  `SERVICE` is refused (no SSRF through federation). `LIMIT` is enforced and clamped, and endpoint
  calls have timeouts.
- **Optional bearer API keys** (`MCP_API_KEYS`), with separate curator keys (`MCP_ADMIN_KEYS`).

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

# hosted: MCP over streamable HTTP + Oxigraph
cp .env.example .env && docker compose up -d
scripts/load_oxigraph.sh data/HeritageGraph.ttl data/kathmandu-mini-abox.ttl your-data.ttl
# -> http://127.0.0.1:8080/mcp , health at /healthz
```

Client configuration: see `mcp.config.example.json`. For Claude Code:
`claude mcp add heritagegraph -- python -m heritagegraph_mcp`.

## Tests and evaluation

```bash
pytest -q          # 106 tests: guard, limiter, all 32 CQs, packs, learned store,
                   # NL pipeline with a scripted LLM (hallucinated term -> repair), MCP tools in-memory,
                   # the platform vocabulary and profile, and the platform pack on a sample of its graph
HG_LLM_PROVIDER=anthropic HG_LLM_API_KEY=... python scripts/eval_nl.py blind-cq
python scripts/eval_nl.py held-out      # uses the bundled data/held_out_cqs.csv
```

`blind-cq` removes the 32 CQ queries from the library and asks the 32 questions anyway. It scores
the generated answers against `cq_expected.json`, which measures how well the server handles
questions it has **no** predefined query for. `held-out` runs the external-expert questions
(protocol B3 in the ontology repo) and writes the answers next to the gold answers for grading.

## Layout

```text
heritagegraph_mcp/
  server.py        MCP tools, resources, auth and rate-limit gate
  nlq.py           route -> generate -> validate -> repair -> answer -> learn
  ontology.py      ontology + SHACL index, BM25 retrieval, prompt slices
  sparql_guard.py  read-only, vocabulary and deprecation checks, LIMIT enforcement
  qa_registry.py   typed, escaped query templates (after BrainKB's qa_registry)
  qa_queries.py    CQ loader, lookups, .rq pack loader
  learned.py       learned/curated query store
  kg.py            rdflib and SPARQL-endpoint backends
  llm.py           Anthropic, OpenAI-compatible, MCP sampling
  ratelimit.py     token buckets, in-flight cap, daily LLM budget, caller identity
data/              bundled ontology: HeritageGraph 1.1.0 TTL, SHACL, CQs, demonstrator ABox,
                   expected answers, held-out CQ sheet (CC BY 4.0, CAIR-Nepal)
queries/           starter query pack; platform.rq for the platform's public graph
scripts/           load_oxigraph.sh, eval_nl.py, sync_platform_vocab.py, profile_graph.py
```
