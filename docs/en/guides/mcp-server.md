# MCP server: a working guide

The HeritageGraph MCP server lets an AI assistant answer questions from the published knowledge graph. It speaks the [Model Context Protocol](https://modelcontextprotocol.io), so Claude and other MCP clients can call it as a set of tools. This guide covers connecting, asking good questions, reading an answer, and running or extending the server. The short reference is [AI assistants (MCP server)](../knowledge-graph/MCP_SERVER.md); the full engineering README is [`heritagegraph_mcp/README.md`](https://github.com/CAIRNepal/heritagegraph/blob/main/heritagegraph_mcp/README.md).

## What it is for

- Answering factual questions over the public graph: which temples enshrine a deity, what is recorded inside a place, which festivals belong to a tradition.
- Looking up one record and seeing everything the graph says about it, with its source.
- Running a read-only SPARQL query of your own, with limits that keep the graph safe.

It never writes to the graph. It reads only what the platform has published: a record that is not public never reaches the graph the server reads, so it cannot be returned.

## Connect

You need an API key from the HeritageGraph team for the hosted server.

```bash
claude mcp add --transport http heritagegraph https://heritagegraph.cair-nepal.org/mcp \
  --header "Authorization: Bearer <key>"
```

Other clients use the streamable HTTP endpoint `/mcp` with the same `Authorization` header. A sample client configuration is in `heritagegraph_mcp/mcp.config.example.json`.

To run it on your own machine against the bundled ontology and demonstration data, with no key and no network:

```bash
cd heritagegraph_mcp
pip install -e .
claude mcp add heritagegraph -- python -m heritagegraph_mcp
```

## The tools

| Tool | Use it to |
| --- | --- |
| `hg_ask` | Ask a question in plain language. The main entry point. |
| `hg_search` | Find records by name, in any language. |
| `hg_describe` | Read everything the graph says about one record. |
| `hg_qa_list`, `hg_qa_run` | Browse and run the predefined questions with typed parameters. |
| `hg_sparql` | Run your own read-only SPARQL. |
| `hg_generate_sparql` | Draft a checked query without running it. |
| `hg_ontology` | Look up a class or property, its domain, range and usage. |
| `hg_status` | See what the server is connected to, which ontology and profile are loaded, and its limits. |
| `hg_learned_queries`, `hg_save_query` | Curators only: review and approve queries the server generated. |

## Asking good questions

- **Name the record.** "Which structures are dedicated to Taleju?" works better than "tell me about the goddess". Names are matched in any language, including Nepali.
- **Ask one thing at a time.** A question that needs a count, a list and a comparison is better split.
- **Start with `hg_search`** when you do not know the exact name, then pass the result to `hg_describe` or `hg_qa_run`.
- **Check `hg_status` first** if answers look empty. It shows how much data each part of the graph holds, and which predefined questions can return anything on the data being served.

## Reading an answer

Every answer carries enough to check it:

- **The SPARQL that ran** and its **source**: `canned:<id>` for a predefined query, `generated` for one written for your question. Copy the query into `hg_sparql` to rerun it.
- **Record links.** Each record IRI points to its page on the site.
- **Provenance.** Records imported from Wikidata or DANAM and not yet reviewed are labelled as such, and an answer that relies on them says so in `provenance_note`.
- **`withheld`.** When records were hidden because of their access tier, the answer reports that some were withheld. An empty answer with this note means "not publicly available", not "does not exist".

Treat generated answers as drafts: the text summarises only the returned rows, but a generated query can still misread the question. The attached SPARQL is how you tell.

## Limits

Limits are per caller and apply to every tool. A refused call returns status 429 with `retry_after_s`; wait that long and retry.

| Bucket | Default | Tools |
| --- | --- | --- |
| `read` | 120 per minute | search, describe, ontology, qa_list, qa_run, status |
| `sparql` | 30 per minute | `hg_sparql` |
| `nl` | 15 per minute | `hg_ask`, `hg_generate_sparql` |

At most four calls run at once per caller, and a daily budget caps model spend. When the budget is spent, `hg_ask` still answers from predefined queries.

## Run and configure it

Behaviour is set by environment variables. The ones you will use most:

| Variable | Effect |
| --- | --- |
| `HG_KG_BACKEND` | `local` (bundled data, default) or `sparql` (a live endpoint). |
| `HG_SPARQL_ENDPOINT` | The platform's CARE SPARQL proxy, never Oxigraph directly. |
| `HG_NL_MODE` | `hybrid` (default), `generate` or `predefined`. |
| `HG_LLM_PROVIDER` | `anthropic`, `openai`, `openrouter` or `sampling`. Unset runs without an LLM. |
| `MCP_API_KEYS`, `MCP_ADMIN_KEYS` | Bearer keys for callers and for curators. |

Read the platform's live graph:

```bash
HG_KG_BACKEND=sparql HG_SPARQL_ENDPOINT=https://<api-host>/api/v1/sparql/ python -m heritagegraph_mcp
```

In production the server runs as the `mcp` service beside the backend; see [Dokploy deployment](../deployment/DOKPLOY.md). It is routed at `https://heritagegraph.cair-nepal.org/mcp`; `/healthz`, `/readyz` and the protected `/metrics` stay on the internal network. Check a deployment with `python scripts/smoke_http.py https://heritagegraph.cair-nepal.org --mcp-only --key <key>`.

## Extending the query library

Adding a question never needs a new tool. Put a block in a `.rq` file under `heritagegraph_mcp/queries/`:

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

Parameters are typed and escaped; `# range:` lets `hg_ask` fill an IRI parameter from a name in the question. A query can use a property path such as `crm:P168_place_is_defined_by|geo:asWKT`; the data-fit check treats the query as answerable when either branch is in the data.

## Keeping it in step with the ontology

The server bundles the ontology and a vocabulary generated from the platform's schema. After an ontology change, regenerate both:

```bash
make generate          # includes the MCP platform vocabulary
make check             # fails if anything is out of date
```

The version in use is shown in the README's [Ontology version](https://github.com/CAIRNepal/heritagegraph#ontology-version) table and by `hg_status`.

## Tests

```bash
cd heritagegraph_mcp
pip install -r requirements.txt
pytest -q
```

Some tests need the `mcp` and `starlette` packages and skip or fail without them. `scripts/eval_platform.py` (`make mcp-eval`) scores the server against gold answers from a snapshot of the platform graph.

## Troubleshooting

- **401 on `/mcp`.** The key is missing or wrong. Check the `Authorization: Bearer` header.
- **429.** A rate bucket is empty. Wait `retry_after_s`.
- **Empty answers.** Run `hg_status` to see what is served, and look for a `withheld` note.
- **"Term not declared".** A generated query used a term the ontology does not define. The server repairs these itself; if it keeps happening, use `hg_ontology` to find the right term.
- **Server starts but `hg_ask` only runs predefined queries.** No LLM is configured. `hg_status` shows why under `nl.llm_error`.
