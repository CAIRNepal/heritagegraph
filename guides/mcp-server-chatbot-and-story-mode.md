# The MCP server, the chatbot and story mode

This guide says where the HeritageGraph MCP server is used, and where it is not.

## Short answer

| Feature | Calls the MCP server? | What it reads instead |
|---|---|---|
| In-app chatbot (`apps/assistant`) | No | The published catalog, in process, through `apps/assistant/services/retrieval.py` (which uses `apps/search`) |
| Story mode (`apps/stories`) | No | The published catalog, in process, through `apps/cidoc_data/public_catalog.py` |
| External agents and apps (Claude Desktop, Cursor, scripts) | Yes | The MCP server at `https://heritagegraph.cair-nepal.org/mcp`, against the knowledge graph (Oxigraph) |

The chatbot and story mode run inside the Django backend. Putting a network hop to a second service in front of data the backend already holds would add a failure point and a second place where "published only" has to be enforced. So both features read the same published rows that the public site shows, and the access rules live in one place (`list_visibility.py`, `public_catalog.published`).

The MCP server serves a different audience: people who bring their own assistant and want to query the graph from it.

## Where each one lives

- **Chatbot.** `heritage_graph/apps/assistant/`. Endpoint `POST /api/v1/assistant/chat/`. Retrieval is `services/retrieval.py`. The model is OpenRouter, chosen by tier in `services/routing.py`. Spec: `specs/008-storytelling-assistant`.
- **Story mode.** `heritage_graph/apps/stories/`. Endpoints under `/api/v1/stories/`. The fact packet is `packet.py`, the plan is `plan.py`, the template telling is `template.py`. Spec: `specs/010-story-mode`.
- **MCP server.** `heritagegraph_mcp/`. Tools: `hg_ask`, `hg_search`, `hg_describe`, `hg_ontology`, `hg_sparql`, `hg_qa_list`, `hg_qa_run`, `hg_generate_sparql`, `hg_status`. Setup: `docs/en/guides/mcp-server.md`.

## How an MCP user can get what the chatbot and story mode give

An agent connected to the MCP server can do the same work with its own model:

- **Chat-style answers.** Call `hg_search` to find records, `hg_describe` to read one with its relations, and `hg_ask` for a question the query catalog covers. The agent words the answer. With `HG_LLM_PROVIDER=sampling` the server asks the client's own model for any step that needs one, so the HeritageGraph team does not pay for it.
- **A story about a record.** Call `hg_describe` on the record, then `hg_describe` on its relations to follow threads. Tell the agent to say only what the results say, to name gaps plainly, and to hedge when a record is uncertain. These are the same rules story mode follows (`specs/010-story-mode`, D5).

## Keeping them aligned

The graph the MCP server queries and the catalog the chatbot and story mode read are fed from the same published records. If a record is withdrawn, it leaves both. Story mode additionally records the fact ids each telling used, so a changed record marks only its own stories stale.

## If this should change

Calling the MCP server from the chatbot or story mode is possible but not done. It would need a decision on three things first: which service owns the "published only" rule, how a failure in the MCP service degrades the chatbot, and whether story packets can still be hashed from a stable source. Raise it on the CAIR-Nepal Discord before building it.
