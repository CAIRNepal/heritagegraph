# Chatbot: what exists and what is left to build

A low-cost, trustworthy chatbot for visitors is yours to implement. This page records the current state so you can start from facts.

## Summary

There is a **working-in-design** chatbot: a Django endpoint that does retrieval plus a call to OpenRouter, a chat widget in the curator app, and a chat component in the landing site. It is retrieval-by-keyword and prompt-stuffing, with no embeddings, no streaming, no stored conversations, no evaluation. One known bug currently breaks the endpoint (see below).

## What exists

### Backend (`heritage_graph/apps/assistant/`)

`POST /api/v1/assistant/chat/` (`views.py::chat_completion`, open to anonymous callers)

1. **Validate** (`serializers.py`): list of `{role, content}` messages, content up to 16,000 chars.
2. **Retrieve** (`services/retrieval.py`): takes the last user message and runs the public discovery search (`cidoc_data/discovery.py`, plain text matching) for each record type, 2 per type, up to 24 sources and about 12,000 characters.
3. **Ground** (`services/chat_completion.py`): builds a system prompt from `grounding/site.md` (hand-written product description, 35 lines) plus the retrieved excerpts, with instructions to use only that context and not invent facts.
4. **Route** (`services/routing.py`): picks a model tier from the message length, thread depth and source count. Env vars `OPENROUTER_MODEL_FAST / STANDARD / PREMIUM`; FAST and PREMIUM fall back to STANDARD. This is the cost control.
5. **Call** (`services/openrouter.py`): OpenAI-compatible client to OpenRouter, `max_tokens` 1200, temperature 0.25.
6. **Post-process**: the model ends its reply with `NAV: /path`; the path is checked against an allow-list (`nav_allowlist.py`) and returned as `nav`.
7. Response: `{message: {role, content}, nav, sources: [{id, type, title, excerpt}]}`. Errors map to 503 (not configured), 429 (provider busy), 502 (provider failure).

**Rate limits** (`throttles.py`, see [rate-limiting](rate-limiting.md)): anonymous 10/min and 50/day, signed-in 20/min and 200/day, plus a global 5000/day cap.

Config (`.env.example`): `OPENROUTER_API_KEY`, `OPENROUTER_MODEL_*`, `ASSISTANT_TIER_*`, `ASSISTANT_MAX_OUTPUT_TOKENS`, `ASSISTANT_TEMPERATURE`.

### Frontends

- **Curator app** (`heritage_graph_ui/src/components/chat/`): `ChatWidget`, `ChatPanel`, `ChatMessage`, `SuggestionChips`; state in `lib/chat/useChatStore.ts` (zustand, in memory only); API client `lib/chat/assistantClient.ts`. `lib/chat/dummyResponses.ts` holds canned keyword answers, which are a leftover from before the backend existed. Mounted via `providers/ChatContextWrapper.tsx` in the dashboard and site layouts.
- **Landing site** (`heritage_graph_landing/src/lib/assistant-client.ts`): calls the same endpoint straight from the browser (`NEXT_PUBLIC_API_URL`).

## Known problems

1. **The endpoint errors on every valid request.** `ChatCompletionRequestSerializer.maxContextEntities` declares `source="maxContextEntities"`, the same as the field name, and DRF raises an `AssertionError` ("redundant source"). Remove the `source=` argument. There is no test that exercises the endpoint end to end, which is how this went unnoticed.
2. **Retrieval is substring matching** over descriptions. It misses synonyms, Nepali/Newar spellings and paraphrases, and returns noisy hits for common words.
3. **Conversation context is ignored for retrieval.** Only the last user message is searched, so "when was it built?" retrieves nothing about the thing discussed before.
4. **No answer-quality checks.** Nothing verifies that claims are supported by the sources, and sources are returned whether or not the answer used them.
5. **`grounding/site.md` is static** and can drift from the real product; the `NAV` allow-list likewise.
6. **No tests** for the assistant app apart from the throttles.
7. **The browser calls the API directly** from both frontends, so there is no server-side place to add abuse checks beyond Django's.
8. **Prompt injection** from retrieved record text is not handled (a record's description could contain instructions).

## What needs to be implemented

Ordered by value. "Low cost" is the constraint, so cost levers are called out.

1. **Fix the serializer bug** and add an end-to-end test with the model call mocked.
2. **Better retrieval.**
   - Use the new ranked name search (`public_catalog.suggest`) first for entity questions.
   - Add semantic search: embed each public record once (name, type, location, summary), store vectors in Postgres with `pgvector` (the stack already runs Postgres), and take the top 5 by cosine similarity. Embeddings are a one-time cost per record; use a small open model such as `bge-m3` or `multilingual-e5` (multilingual, runs on CPU) so Nepali queries work and there is no per-query API fee.
   - Build the retrieval query from the **last few turns**, not only the last message.
3. **Cost controls**
   - Keep the three-tier routing; make FAST a cheap or free model and tune thresholds from real traffic.
   - **Cache** answers for repeated first-turn questions (key: normalised question + retrieved record ids).
   - Cap context (retrieve fewer, shorter excerpts) and keep `max_tokens` low.
   - Keep the throttles in [rate-limiting](rate-limiting.md); add a monthly spend alert at OpenRouter.
4. **Answer quality and safety**
   - Return only the sources the answer actually cites (ask for `[1]`-style citations and map them back).
   - Refuse or hedge when retrieval finds nothing (the prompt asks for this; add a code-level check on empty or low-score retrieval before spending tokens on the model).
   - Delimit retrieved text in the prompt as untrusted data and tell the model not to follow instructions inside it.
   - Respect access tiers: retrieval must only use public records (it does today via the discovery filter; keep a test for it).
5. **Streaming** (SSE) so answers appear while generating; this matters more for perceived speed than any model choice.
6. **Conversations**: decide whether to store them (privacy and consent needed) or keep them in the browser only (current behaviour). Add a "was this helpful" signal if you want an evaluation set.
7. **Evaluation**: a small file of 30-50 real questions with expected records, run in CI, checking that the right sources are retrieved and unsupported questions are declined.
8. **Frontends**: delete `dummyResponses.ts`, show sources and citations in `ChatMessage`, unify the two clients, and route landing-site calls through a Next.js route handler like the search does.

## Python or JavaScript?

Keep it in **Python/Django**. Retrieval needs the database and the catalog code, embeddings and `pgvector` are first-class in Python, and the rate limiting, access tiers and logging are already there. The frontends stay thin. A separate JavaScript service would duplicate data access for no gain.

## Rough low-cost shape

Visitor message -> throttle -> retrieve (name search + vector search, public records only) -> cache check -> cheap model via OpenRouter with a small grounded prompt -> cited answer streamed back. Typical cost is dominated by the model call, so caching and the FAST tier matter most.
