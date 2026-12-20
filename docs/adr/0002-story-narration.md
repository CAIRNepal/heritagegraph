# 0002. Story narration

- Status: accepted (CAIR-Nepal Discord, 2026-12-20)
- Amends: `specs/008-storytelling-assistant` D5 ("stories are curated, not generated")
- Settles: `AGENTS.md` rule 7 ("AI-derived claims stay candidates") for narration
- Spec: `specs/010-story-mode`

## Decision

1. **The graph chooses, the model words.** A story's path is built by the server from a deterministic grammar and lenses (`tools/story-grammar.yaml`, `tools/story-lenses.yaml`). A model never chooses a stop, follows an edge or names an entity that is not in the fact packet. This keeps what D5 protects.
2. **Narration is not a new claim.** A saved narration is prose about published facts. Every sentence must cite fact ids from the packet, and the server rejects any sentence that does not (spec 010 D6). Rule 7 is about claims entering the graph; narration never does.
3. **Validated narrations are published automatically**, labelled with the narrator ("Worded by <model> from N published facts"), and a curator can withdraw any story. Template tellings (no model) are published the same way.
4. **Tellings made in the visitor's own browser are never saved publicly.**
5. **The packet is built only from the anonymous, published-only catalog.** Nothing restricted enters it.

## Consequences

- Stories are cached by `(subject_ref, lens, length, facts_hash, prompt_version)`; a changed fact stales only the stories that used it.
- Withdrawing a story is a status change through `apps/stories/transitions.py`.
- The in-app chatbot and story mode read the catalog in process; neither calls the MCP server (see `guides/mcp-server-chatbot-and-story-mode.md`).
