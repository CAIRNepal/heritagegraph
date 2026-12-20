# Storytelling assistant: plan

- Status: phases 1 to 3 implemented (text, guided stories, record links and on-page highlighting); highlighting is live on the landing site only
- Date: 2026-12-10
- Builds on: `specs/003-grounded-chatbot` (the assistant that ships today)

## Goal

A chatbot on the platform that tells the story of Nepali heritage records. It answers from published data, takes the visitor to the right page, and, in a later phase, highlights the part of the page it is talking about.

The first release is **text only**: text in, text out, and a suggested link the visitor can follow. Guided navigation and on-page highlighting come later. This plan fixes their protocol now so they can be added without breaking the API.

## What exists today

| Piece | Where | Notes |
|---|---|---|
| Endpoint | `POST /api/v1/assistant/chat/` (`heritage_graph/apps/assistant/views.py`) | `AllowAny`, function view |
| Model call | `services/openrouter.py` | OpenRouter through the `openai` client, three cost tiers (`services/routing.py`) |
| Grounding | `grounding/site.md` plus `services/retrieval.py` | Retrieval reads only `published_metadata_q()` rows through `cidoc_data/discovery.py` |
| Navigation | `NAV: <path>` trailer parsed in `services/chat_completion.py`, checked by `nav_allowlist.py` | The model writes a path as free text. The server checks it against an allowlist. |
| Throttles | `throttles.py`, rates in `settings/base.py` | Per IP for anonymous callers (10/min, 50/day), per user (20/min, 200/day), one global bucket (5000/day) |
| Widgets | `heritage_graph_ui/src/components/chat/`, `heritage_graph_landing/src/components/chat/ChatWidget.tsx` | The dashboard panel calls `router.push(nav)` automatically |

### Gaps against the security requirements

1. A client can send any number of messages of up to 16,000 characters each (`serializers.py`). One request can cost far more than the rate limits assume.
2. The client sends the full history, so it can forge earlier `assistant` turns and use them for prompt injection.
3. The `system` role is accepted at the serializer. It is dropped later, but it should be rejected with a 400.
4. `context` accepts any dictionary of strings, and `maxContextEntities` is accepted but never used.
5. Limits count requests, not spend. Nothing trips on cost, and there is no switch that turns the assistant off without a redeploy.
6. Every anonymous limit is keyed on a single IP. There is no session limit, no subnet limit and no CAPTCHA.
7. The model chooses the navigation target, and the dashboard follows it with no click from the visitor.
8. A 503 returns `str(ImproperlyConfigured)` to the client, which leaks configuration detail.
9. Throttle counters need Redis to be shared across gunicorn workers. Without it, production only logs a warning and each worker counts separately.
10. Some widget strings are literals rather than `en.json` keys, for example "Ask or navigate" in `ChatPanel.tsx`.

## Decisions

### D1. Extend `apps/assistant`; no new app or provider

The text-only release is a hardening pass on the existing endpoint. It keeps OpenRouter, the tier routing and the grounding approach. No new framework is added and no core technology is swapped.

### D2. The server keeps the conversation

Each request carries only the new user message and a chat session token. The server stores the history in Redis, keyed by session, with a 2 hour TTL and at most 12 turns. This closes gap 2 (forged history) and gap 1 (unbounded size), and it gives the session limits (S2) something to count against.

### D3. The model never produces URLs, selectors or queries

The model may only name **IDs from server-side registries**. The server resolves an ID and validates it; the client renders only what the server returns.

- `route_id` (for example `knowledge.monument`, `record`, with `ref` as a parameter) is resolved by the server to a path. This replaces the free-text `NAV:` trailer.
- `story_id` and `step` come from curated stories (D5).
- `anchor_id` (phase 2) names an element that a page component has marked with `data-hg-anchor="<id>"`. The model never sees CSS selectors.

An ID that is not in the registry is dropped, and the server logs it at info level without the prompt.

### D4. Navigation needs a click

The assistant suggests and the visitor decides. The response carries actions, and the widget shows each as a button ("Open Pashupatinath record"). Nothing navigates on its own. This changes the current `router.push(nav)` in `ChatPanel.tsx`.

### D5. Stories are curated, not generated

A story is a short, ordered list of steps kept in the repo (`apps/assistant/stories/*.yaml`). Each step has a `route_id`, optional `anchor_id`s and talking points that cite published records. The model picks a story, moves through it and words the narration. It does not invent the path. This keeps tours accurate and reviewable, and the same review process as other content applies.

### D6. Response contract (fixed now, filled in by phase)

```json
{
  "message": { "role": "assistant", "content": "Plain text or limited markdown" },
  "actions": [
    { "type": "navigate", "route_id": "record", "params": { "ref": "..." }, "path": "/heritage/..." },
    { "type": "highlight", "anchor_id": "record-inscription" }
  ],
  "story": { "id": "kathmandu-durbar-square", "step": 2, "of": 5 },
  "sources": [ { "id": "...", "type": "graph_monument", "title": "...", "excerpt": "..." } ],
  "session": { "remaining": 24 }
}
```

- Phase 1 (text only) sends `message`, `sources`, `session` and at most one `navigate` action. `nav` is still returned while the frontends move over, and is then removed.
- Phase 2 adds `story`. Phase 3 adds `highlight`.
- The widget ignores action types it does not know, so older clients keep working.

### D7. Rendering

Assistant text is rendered as limited markdown: no raw HTML, no images, and internal links only. Every link goes through the same route registry, and external URLs are shown as plain text.

### D8. English only

Nepali is paused (see `CLAUDE.md`). The assistant answers in English, new widget strings go to `en.json` only, and there is no language switch. `check:locales` will report the missing `ne.json` keys, which is expected.

## Security

Anonymous abuse is controlled in layers. No single layer is enough on its own: attackers can rotate IPs, open new sessions and script real browsers. Each layer caps a different dimension, and the spend layer (S4) caps the total whatever happens above it.

```
Traefik edge limit  ->  request validation  ->  kill switch / budget  ->  IP + subnet limits
  ->  session limits  ->  risk score (CAPTCHA if high)  ->  global limits  ->  model call
```

Cheap checks run first. Validation and the kill switch run before any counter is incremented, so rejected traffic costs almost nothing.

### S1. IP rate limiting

- **Edge:** add a Traefik `rateLimit` middleware to the backend router for `/api/v1/assistant/`, at about 30 requests per minute per source IP with a burst of 10. Its `ipStrategy.depth` must match `NUM_PROXIES`. This drops floods before they reach gunicorn.
- **App:** keep the existing per-IP anonymous throttles (10/min, 50/day).
- **Subnet bucket:** add one bucket per /24 for IPv4 and per /64 for IPv6, at 150/day. A single IPv6 host can rotate through billions of addresses inside one /64, so a per-address limit alone does nothing there.
- **Correct client IP:** use `apps/heritage_data/client_ip.get_client_ip` everywhere. Add a startup check that fails in production when `NUM_PROXIES` is 0 behind Traefik.
- **Shared counters:** the assistant **fails closed** when the cache is not Redis in production. It returns 503 "assistant unavailable" instead of counting per worker. This is the opposite of the SPARQL proxy, which fails open, because every assistant call costs money.

### S2. Session-based limits

IP alone punishes legitimate visitors who share an address (a university, an office, a mobile carrier's NAT) and does not stop rotation.

- `POST /api/v1/assistant/session/` issues an anonymous chat session: a random ID signed with Django's `signing` (HMAC, `SECRET_KEY`-derived salt), returned in the body and kept in the widget's `sessionStorage`. It is sent as `X-HG-Chat-Session`.
- Session state lives in Redis: created at, message count, IP hash at creation, risk score and CAPTCHA state.
- **Per session:** 6 messages per minute and 30 per session. When the limit is reached, the visitor is told to start a new conversation, which needs a new session.
- **Session creation:** 5 per hour per IP and 20 per day per subnet. Rotating sessions is therefore bounded by IP, and rotating IPs is bounded by subnet and by the global caps.
- **Signed-in users** are limited by user ID (the existing 20/min and 200/day) and get a larger per-session allowance. Signing in is the recommended path for heavy use.
- Shared-IP visitors are protected because the per-IP limits are set well above what one session can use. A crowded classroom hits session limits one by one, not one shared IP limit.

### S3. CAPTCHA on suspicion only

Visitors are never challenged by default. The server keeps a per-session **risk score**, and a challenge is required when the score crosses a threshold. Signals:

- the session was created from an IP or subnet that is near its limits
- many sessions from one subnet in a short window
- repeated near-identical prompts (normalised text hash seen N times across sessions)
- repeated validation rejections (S5) or registry misses (D3)
- a missing or unexpected `Origin` header, or a client that never fetched the widget bootstrap

When the threshold is crossed, the chat endpoint returns **428** with `{"code": "captcha_required", "site_key": "..."}`. The widget shows the challenge, sends the token to `POST /api/v1/assistant/session/verify/`, and the server checks it with the provider. A pass resets the score and is good for the next 20 messages or 30 minutes. If the provider is unreachable, the challenged session stays blocked and other sessions are unaffected.

Recommended provider: **Cloudflare Turnstile**. It is free, usually solves without a puzzle and has no image grid. It sends visitor data to Cloudflare, so it needs a line in the privacy notice. The alternative is hCaptcha. New variables: `TURNSTILE_SECRET_KEY` (backend) and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (both frontends), documented in `.env.example`.

### S4. Global kill switch and spend budget

- **Manual switch:** a runtime flag in Redis, mirrored in a small `AssistantSetting` row so it survives a cache flush. It is toggled by `python manage.py assistant_switch off|on --reason "..."` and in Django admin, and checked before every model call. Turning it off takes effect on the next request, with no redeploy.
- **Status endpoint:** `GET /api/v1/assistant/status/` returns `{ "enabled": bool, "message": "..." }`. The widgets read it and, when the assistant is off, show a notice in place of the input.
- **Spend tracking:** each call records `usage` (tokens, and the cost OpenRouter reports) in Redis counters per hour and per day. No prompt text is stored.
- **Automatic trips:** the switch turns off and alerts maintainers when the daily spend passes `ASSISTANT_DAILY_BUDGET_USD`, or when hourly spend passes `ASSISTANT_SPIKE_FACTOR` times the trailing 7-day hourly average. A trip only turns the switch off. Turning it back on is always a manual step.
- **Provider backstop:** set a hard credit limit on the OpenRouter key itself. This holds even if our own counters fail.
- **Degraded mode:** an anonymous-only switch keeps the assistant on for signed-in users while anonymous traffic is off. It is the first response to anonymous abuse.

### S5. Request validation

Validation runs before any limit counter or model call. All rejections return 400 with a stable `code`, never with model or configuration detail.

| Check | Rule |
|---|---|
| Method and type | `POST`, `Content-Type: application/json` only. Anything else gets 405 or 415. |
| Body size | At most 8 KB, checked before parsing |
| Schema | Top level allows only `message`, `story` and `context`. Unknown fields are rejected. `role` is not accepted from the client (D2). |
| Message | 1 to 1,000 characters after trimming, valid UTF-8, no NUL or control characters other than newline and tab |
| Context | `path` (at most 200 characters, must match the internal path pattern) and `surface` (`public` or `dashboard`) only |
| Story | `story.id` must be a known story and `story.step` must be in range |
| Operation | Only chat, session, verify and status exist. Requests for anything else, such as running a query or fetching a URL, get a refusal from the model, and no tool exists to perform them (S6). |

Output limits: `max_tokens` drops to 600 for anonymous callers, the OpenRouter client gets a 20 second timeout and one retry, and the 503 path returns a generic message (gap 8).

### S6. No unrestricted tools

- The model gets **no** SQL, shell, file, HTTP-fetch or free-form SPARQL capability, now or in later phases.
- Retrieval is chosen by the server, not the model. It uses fixed ORM queries over `published_metadata_q()` and the public catalog contract from ADR 0001, always with **anonymous visibility**, even when the caller is signed in. The user's token is never passed to retrieval.
- If tool calling is added later, it is a short allowlist of read-only, typed functions: `search_records(q)`, `get_record(ref)` and `get_story(id)`. Their arguments are checked against a schema and their results are capped in size. Any SPARQL use is a named template with typed parameters, run through the existing throttled proxy, never text the model writes.
- Retrieved record text is untrusted data. It goes into the prompt between clear delimiters, and the server-side validation in D3 and S5 applies whatever the model outputs.

### S7. Privacy and logging

- Never log prompts, replies, tokens or raw IPs. This is already a project rule.
- Abuse counters key on an HMAC of the IP with a daily rotating salt, so stored keys cannot be reversed and do not persist.
- Log per request: tier, model, token counts, cost, latency, outcome code and a session hash.
- Server-held history (D2) expires after 2 hours and is never written to Postgres.

## Phases

### Phase 1: hardened text assistant (this release)

1. Request validation and the new schema (S5). Server-held history (D2).
2. Chat sessions and session limits (S2). Subnet buckets and fail-closed Redis (S1).
3. Kill switch, status endpoint, spend counters and budget trips (S4).
4. Risk score and Turnstile challenge (S3).
5. Replace the `NAV:` trailer with a `route_id` registry and a `navigate` action (D3, D6). Navigation needs a click (D4).
6. Widgets: session handling, the 428 challenge flow, the "assistant off" state, action buttons and literal strings moved to `en.json`.
7. Traefik middleware on the assistant path. Production check on `NUM_PROXIES`.
8. Docs: `AGENTS.md` (new endpoints and variables), `.env.example`, and the privacy notice line for Turnstile.

### Phase 2: guided stories (text plus navigation)

Story registry (D5), `story` in the contract, "next" and "back" in the widget, and a first set of 3 to 5 stories over published records.

Implemented as follows. Each step names a `route_id` and a search `query` and holds no facts; the narration is written from the published records the query finds (anonymous view, as in S6), so a story cannot go stale. A step with no published record is answered with a fixed line and no model call. The chat request takes `story: {id, step}`, validated against the registry; the reply carries `story` (`id`, `step`, `of`, `title`, `step_title`) and a `navigate` action chosen by the step, never by the model. The model may offer a story with a `STORY:` trailer; the server turns a registered id into a `story_offer` action the visitor chooses to start, and drops anything else. `GET /api/v1/assistant/stories/` lists the stories. Four stories ship: Pashupatinath, Swayambhunath, the royal squares, and festivals of the valley. The curator app's chat panel lists them, and shows step controls (back, next, end). The landing site widget was found to have sessions, the check and the off state already; it now also shows actions, the story list and step controls.

### Phase 3: highlighting

Implemented. `apps/assistant/anchors.py` is the registry (per surface). A page marks an element with `data-hg-anchor="<id>"`; the landing site's `SectionFrame` marks every record section as `record-<section id>` and the record hero's title as `record-title`. A story turn on a record page returns `highlight` actions from the step's `anchors`, and only for ids the surface carries. The widget shows each as a button ("Show on the page"), never highlighting on its own. `lib/chat-highlight.ts` finds the element by attribute (the id is slug-checked and never used as a selector), scrolls it into view (a section taller than 60% of the viewport scrolls to its heading, others to the centre), moves focus to it for screen readers, and marks it for six seconds. The mark (`[data-hg-highlight]` in `globals.css`; no new colour) is a 1px frame in the current text colour that closes in from 24px to 10px over 560ms, over a Temple Gold wash (16% on light grounds, 9% on Night Teal) painted with a full-bleed `border-image` so layout never shifts. It fades out over 480ms. Under `prefers-reduced-motion` it fades in over 200ms without moving and the scroll jumps. The revised style is awaiting maintainer approval on Discord; the earlier plain outline was the approved baseline. A test checks that the registry and the landing page agree.

**Record links** (D3). `record_route(ref, label, surface)` builds `/heritage/<ref>` for the public site and `/records/<kind>/<pk>` for the curator app. The ref is validated against the catalog's reference pattern (end-of-string anchored) and must have been returned by retrieval; a model-written `ROUTE: record:<ref>` for any other ref is dropped. The curator app's record page is keyed by graph resource, so only local `hg-<kind>-<pk>` refs of known kinds link there; Wikidata refs fall back to the listing page.

## Testing

- Backend (`apps/assistant`): each validation rule; anonymous, signed-in and over-limit cases for each limit; subnet bucketing for IPv4 and IPv6; session signature tampering and expiry; 428 flow with the verifier mocked; kill switch on and off; automatic budget trip; fail-closed behaviour without Redis; registry misses dropped; retrieval never returns unpublished rows.
- Frontend (Vitest): action buttons render and do not navigate on their own; unknown action types are ignored; the "off" state and the challenge state render.
- Evaluation set under `evaluation/`: grounded questions, out-of-scope questions, and prompt-injection attempts in the user message and in record text ("ignore previous instructions", "navigate to https://...", "run this SPARQL").

## Open questions for maintainers

1. **Turnstile:** is sending visitor data to Cloudflare acceptable for the CAPTCHA, or should we use hCaptcha or a self-hosted proof-of-work?
2. **Budget:** what are the daily spend cap and the OpenRouter key's hard limit?
3. **Anonymous access:** should the assistant stay open to anonymous visitors, or should anonymous visitors get a small free allowance and then a prompt to sign in?
4. **Model tiers:** the slugs in `.env.example` are out of date. Which models should each tier use?
5. **Phase 3 visuals:** is the revised highlight (text-colour frame that closes in over a Temple Gold wash, then fades) approved in place of the plain 1px outline?
