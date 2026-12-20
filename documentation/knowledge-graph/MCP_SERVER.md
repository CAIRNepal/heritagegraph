# AI assistants (MCP server)

HeritageGraph's MCP server lets AI assistants that speak the
[Model Context Protocol](https://modelcontextprotocol.io) (Claude, and other
MCP clients) answer questions from the published knowledge graph. It reads
the same graph as the public SPARQL endpoint, and every answer carries the
SPARQL it ran, so an answer can be checked and rerun.

The code is in [`heritagegraph_mcp/`](https://github.com/CAIRNepal/heritagegraph/tree/main/heritagegraph_mcp).

## Connect

The hosted server's address is shown on the site's **Methods** page once it is
deployed. The hosted server is open to read: no key is needed unless the team
turns keys on, in which case you send one as a bearer token.

```bash
claude mcp add --transport http heritagegraph https://heritagegraph.cair-nepal.org/mcp
# if keys are required, add:  --header "Authorization: Bearer <key>"
```

For other clients, use the streamable HTTP endpoint `/mcp`, with the same
header when a key is required. To run the server on your own machine against the bundled data:

```bash
cd heritagegraph_mcp && pip install -e . && claude mcp add heritagegraph -- python -m heritagegraph_mcp
```

Open the address in a browser to see a page that explains how to connect.

## Tools

| Tool | Use |
| --- | --- |
| `hg_ask` | A question in plain language. Uses a predefined query when one fits; otherwise your client's own model writes and checks a new one (see below). |
| `hg_search` | Find records by name, in any language. |
| `hg_describe` | Everything the graph says about one record, with its source. |
| `hg_qa_list`, `hg_qa_run` | Browse and run the predefined questions. |
| `hg_sparql` | Run a read-only SPARQL query of your own. |
| `hg_ontology` | Look up a class or property. |
| `hg_status` | What the server is connected to, and its limits. |

## Which model answers

The server provides tools and data; the language model is yours. It calls no LLM of its own. When `hg_ask` needs a model, to write a
query no predefined one covers, to pick between close matches or to summarise
rows, it asks **your client's model** through MCP sampling, so the assistant you
already use does the reasoning. This needs a client that supports
sampling (Claude Code and Claude Desktop do), and you may be asked to approve
each request. Without sampling, `hg_ask` still answers from the predefined
queries and returns the rows unsummarised. Your own model can also use the
plain tools (`hg_search`, `hg_describe`, `hg_ontology`, `hg_sparql`) to
write and run its own queries; the server checks them before they run.

## What an answer contains

- `sparql`: the query that produced the rows.
- `rows`: the results, with each record's label.
- `records`: for each record, its page on the site and its review status.
  Most records were imported from Wikidata and have not been reviewed by a
  person; `provenance_note` says so when an answer relies on them.
- `withheld`: the access tiers the public endpoint hides. Records that are not
  public never enter the published graph, so the server cannot return them.
- `notes`: how the question was routed, including which record a name was
  taken to mean, so a wrong guess is visible.

## What it can answer

The published graph holds temples and other structures, places, festivals,
deities, religious traditions and a few people, mostly imported from
Wikidata, with the relations between them: where a structure is, which places
lie inside which, which deity a temple is dedicated to, which tradition a
record belongs to, and which festivals form part of another. Questions about
anything else (who built a temple, rituals, Guthi trusts) have no
answer in the graph, and the server says so instead of guessing.

## How well it answers

Measured on the published graph with no LLM (questions answered by predefined
queries, with names in the question filled in): **20 of 25 held-out questions
correct**. One of the five held-out questions the graph cannot answer got an
invented answer (a list of all festivals); that has since been fixed. Method,
every run and what still fails are in
[`heritagegraph_mcp/eval/platform/README.md`](https://github.com/CAIRNepal/heritagegraph/blob/main/heritagegraph_mcp/eval/platform/README.md).
The run with an LLM writing new queries has not been made yet.

## Running it

Deployment beside the platform: [Dokploy, MCP server](../deployment/DOKPLOY.md#mcp-server).
Settings, limits, metrics and tests: the server's
[README](https://github.com/CAIRNepal/heritagegraph/blob/main/heritagegraph_mcp/README.md).
