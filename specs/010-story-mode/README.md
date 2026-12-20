# Story mode: plan

- Status: backend (`apps/stories`) implemented: plan, packet with tradition, attribution and disagreement flags, validator, template and model tellings, two provider adapters, house and BYOK budgets with a server-checked visitor ceiling, in-flight dedupe, scheduled maintenance and pre-telling, throttled play counts. Player, library and the items listed under "Not built" in "Implementation notes" are separate; decisions approved on Discord 2026-12-20, recorded in `docs/adr/0002-story-narration.md`
- Date: 2026-12-20
- Builds on: `specs/008-storytelling-assistant` (response contract D6, route registry D3, click-to-navigate D4), `specs/003-grounded-chatbot`
- Conflicts with: `specs/008` D5 ("stories are curated, not generated"). See [Before we start](#before-we-start).

## Goal

A visitor opens a record, or the `/stories` library, and listens. A narrator tells the record's story aloud, chapter by chapter. The page moves with it: the image, the map and the story graph follow the narration. Every person, place and deity the narrator mentions becomes a thread the visitor can pull ("Tell me about Bhupatindra Malla"), which starts a new story linked to the first.

Every telling is saved. The next visitor who asks for the same story, signed in or anonymous, hears the saved one, and that costs nothing. A model is called only when a story has never been told, or when the facts behind it have changed.

A visitor can use the platform's own narrator, which runs on a small daily budget, or connect their own model (BYOK). BYOK is an option inside the narrator settings. It is never the first thing a visitor sees.

## Before we start

Three points need a decision from the maintainers before any code is written:

1. **Spec 008 D5 says stories are curated, not generated.** This plan keeps what D5 protects: the model never chooses the path or the facts. The path comes from the graph through a deterministic grammar, and the model only words it (see D2). Saving model-worded prose and showing it to anonymous visitors is still new. D5 needs an amendment, recorded as `docs/adr/0002-story-narration.md`.
2. **AGENTS.md rule 7 ("AI-derived claims stay candidates").** A saved narration is prose about published facts, not a new claim. The validator (D6) rejects any sentence that is not bound to a published fact. We still need agreement that a validated narration can be listed publicly without review. The fallback is a review queue (see D9).
3. **Scope.** This adds a Django app, public endpoints and a public player page. Under `CLAUDE.md` it should be raised on the CAIR-Nepal Discord before work starts, with this document as the proposal. It does not change the theme, fonts or route structure: `/stories` already exists as a placeholder.

## What exists today

| Piece | Where | Use for story mode |
|---|---|---|
| Story grammar (predicate to question, theme kind, order) | `heritage_graph_ui/src/lib/stories/grammar.ts` | The narrative skeleton. It moves to a shared YAML (D3). |
| Deterministic story builder, no prose | `heritage_graph_ui/src/lib/stories/build-story.ts` | The zero-cost "template telling" floor (D7) |
| Unlinked reader | `heritage_graph_ui/src/app/(site)/stories/` (`stories-client.tsx`, `[segment]/[pk]`) | Replaced by the player (D10) |
| Story chrome, figure, map | `heritage_graph_ui/src/components/story/` | Reused in the player stage |
| Web Speech playback | `heritage_graph_ui/src/app/(site)/heritage-museum/utils/useStoryPlayback.ts` | Starting point for the speech engine (D11) |
| Assistant, abuse controls, spend guard | `heritage_graph/apps/assistant/` (`guard.py`, `throttles.py`, `sessions.py`, `permissions.py`) | Reused for the house narrator budget and limits |
| OpenRouter client, three model tiers | `apps/assistant/services/openrouter.py`, `routing.py` | Pattern for the narrator adapter |
| Multi-provider LLM layer | `heritagegraph_mcp/heritagegraph_mcp/llm.py` | Reference for provider adapters |
| Public record, relations, sources | `apps/cidoc_data/public_catalog.py` (`relations_for`, `sources_for`, `field_provenance`) | Fact source for the packet (D4). Anonymous, published-only. |
| Graph with edge provenance | `apps/graph/views.py` `kg/graph/`, `kg/neighborhood/` | Confidence, temporal scope and citation for each edge |
| Celery, Redis | `heritage_graph/celery_app.py`, `settings/caching.py` | Pre-telling jobs, locks, budget counters |

The example prototypes in `C:\Users\nabin\Desktop\delme\` contain no LLM, BYOK, persistence or caching. They are hand-written HTML. They are useful for three ideas, which this plan adopts:

- The predicate is shown between chapters ("Jatra · honours · Bungadyah").
- Confidence is visible, and gaps are stated openly.
- A "How this story was made" panel.

They also show what to avoid:

- Text-to-speech with no highlighting, no pause and Chrome's 15-second cutoff.
- No deep links or saved progress.
- Unescaped HTML built from template strings.
- No transitions, and focus is not moved when the page changes.

## Decisions

### D1. Three narrators, one player

| Narrator | Who pays | When it is used |
|---|---|---|
| **Library** | nobody | The story already exists and its facts have not changed. This is most plays. |
| **House narrator** | platform, under a hard daily budget | A story nobody has told yet, while budget remains |
| **Your narrator (BYOK)** | the visitor | The house budget is spent, or the visitor wants a specific model, length or lens |
| **Template telling** | nobody | No budget and no key. `build-story.ts` output read aloud. Plain, but never broken. |

The visitor always gets a story. The key is never a gate in front of the content. Most of the "cheap" impression BYOK sites give comes from the key being the first screen. Here the first screen is a story that is already playing.

### D2. The graph chooses, the model words

The story follows the "narration rules" from the example prototype:

1. The server builds a **story plan** deterministically: a subject, a lens, and an ordered list of beats. Each beat is a set of facts.
2. The model receives the plan and a compact **fact packet**, and returns sentences. Each sentence names the fact IDs it rests on.
3. The server validates the result (D6) and saves it.

The model cannot add a stop, follow an edge or name an entity that is not in the packet. The path is reviewable and reproducible. Only the wording varies from one model to another.

### D3. Ontology as narrative structure

The ontology gives the story its shape in three ways:

- **Lenses by class.** `tools/story-lenses.yaml` maps an ontology class to an arc. A beat is a theme kind from the grammar, with the predicates that fill it. Lookup walks up the LinkML class hierarchy, so a `Pati` with no lens of its own uses `ArchitecturalStructure`, and if that is missing too, `Entity`.

  ```yaml
  ArchitecturalStructure:
    arcs:
      default:  [identity, belief, making, place, parts, life_today]
      history:  [identity, making, time, people, place]
  Festival:
    arcs:
      default:  [identity, belief, place, time, people, ritual_steps]
  Person:
    arcs:
      default:  [identity, time, making, place, people]
  beats:
    making: { predicates: [commissioned_by, P14_carried_out_by, P108i_was_produced_by], kind: people }
    belief: { predicates: [dedicated_to, honors, invokesDeity], kind: belief }
  ```

- **Grammar.** `grammar.ts` moves into `tools/story-grammar.yaml`. `make generate` emits `grammar.generated.ts` for the UI and `grammar_generated.py` for the server, so the player and the narrator share one table. Each predicate's question ("Who is it for?", "Where does it happen?") becomes the transition into the next chapter and the label of the thread chip that leads to it.
- **CIDOC events order the telling.** Production, Consecration, Enshrinement and TransferOfCustody carry a time span. Beats about events are sorted by EDTF date, so "making" is told in order. Undated events go last, under "the records do not say when".

Branching follows edges. A thread from story A to entity X starts story X, with `via_predicate` set to the edge between them. Its first chapter opens from that edge ("You heard that he commissioned Nyatapola. This is his story.") instead of starting cold.

### D4. Fact packet

The packet is built from the anonymous, published-only catalog view (`public_catalog.py`) and the edge provenance in `kg/graph`. Nothing restricted enters it:

- `access_tier` above public is excluded, the same as the catalog.
- `care_labels` marked sensitive (secret rites, restricted images) are excluded, and the beat says less instead.
- Only accepted `HeritageAssertion` rows are used.

```json
{
  "subject": {"ref": "hg-monument-42", "label": "Nyatapola Temple", "class": "Temple"},
  "facts": [
    {"id": "f3", "s": "hg-monument-42", "p": "commissioned_by", "o": "hg-person-12",
     "o_label": "Bhupatindra Malla", "confidence": "certain", "when": "1702",
     "sources": ["s1"], "tradition": false}
  ],
  "sources": [{"id": "s1", "title": "...", "removed": false}],
  "gaps": [{"beat": "making", "missing": "architect"}]
}
```

The packet is compact: short IDs, labels only, no paragraphs over 400 characters. A five-chapter story should fit in about 1,500 input tokens. `facts_hash` is the SHA-256 of the canonical packet, and it is the basis of the cache key (D8).

### D5. Voice and tone

The narrator is a careful local guide who has read the records: warm, concrete and unhurried. It never sounds like a brochure.

**Confidence comes through the grammar, not footnotes.** This matters most, because a listener cannot see a confidence badge.

| Fact state | How it is said | Example |
|---|---|---|
| `certain`, documented | Plain statement, past tense | "Bhupatindra Malla commissioned the temple in 1702." |
| `likely` | "Records suggest", "probably" | "Records suggest the work took five years." |
| `uncertain` | "Some accounts say" | "Some accounts say the stone came from..." |
| `speculative` | "One suggestion is" | Used sparingly; never as a chapter opener |
| tradition (living belief or practice) | Present tense, attributed to the community | "Devotees honour Siddhi Lakshmi here." Never "it is believed that". |
| sources disagree | Give both | "Two sources disagree: one says 1702, another 1708." |
| gap | Say it once, plainly | "No record we hold names the carpenters." |

Other rules:

- **No exoticising.** Banned: "mystical", "exotic", "timeless", "hidden gem", "nestled", "ancient" (unless a dated fact supports it), and any superlative ("oldest", "tallest", "most famous") that is not itself a fact in the packet.
- **Living practice is not folklore.** Festivals and worship that continue today are told in the present tense, from the practitioners' point of view.
- **Names as recorded.** Use the record's label and spelling, with no anglicised paraphrase.
- **Sources are shown, not read aloud.** Each sentence has citation marks in the transcript. The audio says only "This telling draws on six sources" at the end. Reading citations aloud would ruin the listening.
- **Chapter endings are the next question.** Each chapter ends on the grammar question that leads into the next beat or thread. The hook is the navigation.

The system prompt is versioned (`prompt_version`) and kept in `apps/stories/prompts/narrator_v2.md`. Changing it changes the cache key.

### D6. Validator: no ungrounded sentence is saved

The model returns structured output:

- OpenAI-compatible providers use `json_schema`.
- Anthropic uses tool use.
- Gemini uses `responseSchema`.

The shape is:

```json
{"chapters": [{"title": "...", "sentences": [
  {"text": "{{hg-person-12|Bhupatindra Malla}} commissioned the temple in 1702.", "facts": ["f3"]}
]}]}
```

The server checks each sentence:

1. It cites at least one fact ID, and every cited ID exists in the packet.
2. Every `{{ref|text}}` mention is an entity in the packet. These become the thread chips.
3. Every number and year in the text appears in a cited fact.
4. Every proper noun matches a label in the packet, by normalised fuzzy match.
5. A sentence that cites a non-certain fact contains a hedge from the allowed list for that level. A sentence that cites a tradition fact uses tradition wording.
6. It contains no banned words, and it is within the length caps.

If a check fails, the model gets one repair call with the failures listed. If the repair fails too, that chapter falls back to the template telling, and the failure is logged without the prompt. A story is saved only after it passes. Mentions are rendered from IDs, so the model never produces HTML or URLs (spec 008 D3, D7).

### D7. Template telling (zero-cost floor)

`build-story.ts` already turns a walk into structured stops. A server-side port, from the same YAML, produces plain sentences from fact templates ("{subject} {phrase} {object}, in {when}."). These are always available. They also serve as the fallback for a failed chapter, and as the transcript while a model chapter is being generated.

### D8. Cost control and caching

The target cost is under $0.002 for a new five-chapter story on a small model, and $0 for repeat plays. The following measures get there, roughly in order of how much they save:

1. **Library first.** The cache key is `(subject_ref, lens, length, facts_hash, prompt_version)`, without the model. One good telling serves everyone. A hit costs one database read.
2. **Pre-telling.** A nightly Celery task tells featured, most-viewed and newly published records with the house narrator, under its own monthly cap. Most visitors never trigger a generation.
3. **Lazy chapters.** Only chapter 1 is generated when a story starts. Chapter N+1 is prefetched while N plays. A visitor who leaves after one chapter costs one chapter.
4. **A short first chapter.** The first chapter is about three sentences, so audio starts in 1 to 2 seconds without streaming infrastructure. Gunicorn sync workers stay as they are, and no SSE is added.
5. **Small packets, small outputs.** IDs instead of prose and a capped packet size keep input low. `max_tokens` is set per chapter (about 350) on the server and cannot be raised by the client.
6. **Prompt caching.** The system prompt and lens instructions are a fixed prefix, sent first:
   - Anthropic: `cache_control` breakpoint.
   - OpenAI, DeepSeek, Gemini: implicit prefix caching. Keep the prefix above their minimum length.
   - The packet always comes after the prefix.
7. **Small models by default.** The house narrator uses the cheap tier from `routing.py`. A repair call uses the same model, never a bigger one.
8. **In-flight dedupe.** A Redis lock on the cache key makes concurrent requests for the same untold story wait for one generation instead of starting their own.
9. **Branch reuse.** Pulling a thread checks the library for that entity before generating anything.
10. **Targeted invalidation.** Each story stores the fact IDs it used. When the graph changes (`RDFSyncOutbox`), only stories whose facts changed are marked `stale`. A stale story keeps playing, labelled "facts updated since this telling", until someone requests it again. Only then is it retold.

**Hard budgets.** These reuse `guard.py` spend tracking, extended with a `story` scope:

| Budget | Default | On exhaustion |
|---|---|---|
| Per chapter | 350 output tokens, 1 repair | Template telling for that chapter |
| Per story (house) | 6 chapters | Ends with a "Where next" card |
| House narrator, per day | `STORY_HOUSE_DAILY_USD` (for example $0.50) | New tellings offer BYOK or template; the library keeps working |
| House pre-telling, per month | `STORY_PRETELL_MONTHLY_USD` | Job stops |
| BYOK, per visitor session | Visitor-set ceiling, default $0.05 | Player pauses and asks before continuing |
| BYOK request rate | Existing session and IP throttles | 429 with friendly copy |

Costs are computed from `apps/stories/pricing.yaml` (per-model input, output and cached-input rates) and recorded on each story. The player shows an estimate before a BYOK telling starts: "About $0.001 with Gemini 2.5 Flash".

### D9. Saving and publishing

A new app, `apps/stories`. It is separate from `assistant`, which stays the chat.

```python
class Story(models.Model):
    id = UUIDField(primary_key=True)
    slug = SlugField(unique=True)                   # nyatapola-temple-default-5min
    subject_ref = CharField()                       # hg-monument-42
    subject_class = CharField()                     # Temple
    lens = CharField(); length = CharField()        # default | history ... ; short | standard | long
    plan = JSONField()                              # ordered beats with fact ids
    packet = JSONField()                            # facts snapshot, for provenance and replay
    facts_hash = CharField(db_index=True)
    fact_ids = JSONField()                          # for targeted invalidation
    prompt_version = CharField()
    narrator = CharField()                          # template | house | byok
    provider = CharField(blank=True); model = CharField(blank=True)
    parent = ForeignKey("self", null=True)          # branch
    via_predicate = CharField(blank=True)
    status = CharField()                            # draft | published | stale | withdrawn
    tokens_in = IntegerField(); tokens_out = IntegerField(); cost_usd = DecimalField()
    play_count = IntegerField(default=0)
    created_by = ForeignKey(User, null=True)        # anonymous BYOK tellings allowed
    created_at, updated_at
    class Meta:
        db_table = "story"
        # one live telling per cache key; stale and withdrawn rows are kept for history
        constraints = [UniqueConstraint(fields=["subject_ref", "lens", "length", "facts_hash", "prompt_version"],
                                        condition=Q(status__in=["draft", "published"]), name="story_cache_key")]

class StoryChapter(models.Model):
    id, story FK, order, title,
    segments = JSONField()   # [{text, facts[], mentions[{ref, start, end}], tone}]
    spoken_text = TextField()  # mention markup stripped, numbers expanded for TTS
    narrator = CharField()     # a template fallback is visible per chapter
    created_at, updated_at
    class Meta: db_table = "story_chapter"
```

Status changes go through `apps/stories/transitions.py`, following the existing guard pattern.

**Publishing.** The recommendation is that a story that passes the validator is published automatically, labelled "Worded by <model> from N published facts", and that curators can withdraw it from the moderation area. If the maintainers read rule 7 as covering narration, a validated story is saved as `draft`, plays for the visitor who made it, and appears in the public library after a curator approves it. The data model is the same either way.

**BYOK tellings are trusted** because the model call goes through our server (D12), so the server sees the real output. Tellings made in the browser (D12, local models) are never saved publicly.

### D10. The listening experience (`/stories`)

The pages live in `heritage_graph_ui` `(site)`, where the route, grammar, builder and story components already are. The landing site already links to `${APP_URL}/stories`. A landing record page gets a "Listen to its story" action that deep-links to the player.

**Library: `/stories`**

- A hero row with stories that are ready to play: a cover image, title, "5 min · 4 chapters · 7 sources", the lens, and a play button that starts audio in place.
- Filters by category (monuments, festivals, deities, persons, guthis, rituals) and length. Search uses `/api/v1/search/`.
- "Continue listening" (progress kept in `localStorage`, no account needed) and "Threads you followed".
- "Tell a new story": pick any published record. This is the one place that leads to narrator setup.

**Player: `/stories/[slug]`**

```
+---------------------------------------------------------------+
| Nyatapola Temple  ›  commissioned by  ›  Bhupatindra Malla     |  trail (branches)
+-----------------------------------+---------------------------+
|                                   |  Transcript               |
|   STAGE                           |  Ch 2  Who built it?      |
|   image (slow pan) / map /        |  Bhupatindra Malla¹ ...   |  current sentence
|   story graph lighting the edge   |  [Bhupatindra Malla]      |  mention = chip
|   being told                      |  Records suggest² ...     |
|                                   |                           |
|   "commissioned by"  (predicate)  |  Threads                  |
|                                   |  > Tell me about          |
|                                   |    Bhupatindra Malla      |
|                                   |  > Where is Taumadhi?     |
+-----------------------------------+---------------------------+
| <<  play/pause  >>   ch1 | ch2 |~~~~~| ch3 | ch4    1.0x  voice  CC |
+---------------------------------------------------------------+
```

- **Stage.** It shows the record image with a slow pan (still under `prefers-reduced-motion`), the map when a place beat plays, and the story graph from the example prototype with the current edge lit. It changes at beat boundaries, so the page moves with the narration.
- **Transcript.**
  - The current sentence is highlighted using speech boundary events, and the view scrolls to keep it in sight.
  - Citation marks open the source in a side drawer.
  - Gaps are set apart and carry an "Add a source" link to the contribute flow.
  - Each chapter shows its narrator: template, house or model name.
- **Threads.** Each mention becomes a chip worded by the grammar ("Tell me about Bhupatindra Malla", "Where is Taumadhi Square?").
  - Chips collect in a rail as they are spoken.
  - Choosing one finishes the current sentence, saves the position, starts the branch story and adds a step to the trail. The back control returns to the saved position.
  - Opening a full record page is a separate, explicit link (spec 008 D4). The player moves only itself.
- **Transport.**
  - Play/pause, previous/next sentence, a chapter scrubber with ticks, speed (0.8x to 1.5x), voice and captions.
  - Keyboard: space, arrows, `[`/`]` for chapters, `t` for threads.
  - The Media Session API provides lock-screen and headset controls.
- **End card.** "Where next" offers three edges the grammar ranks highest, with any saved stories shown first. "How this story was told" opens a panel with the plan, facts used, the SPARQL equivalent, the model, `prompt_version` and the date.
- **Deep links.** `/stories/[slug]?ch=2&s=4` opens at a sentence, and a share button copies that link.
- **Accessibility.** The transcript is the canonical content, and audio is an enhancement. Focus moves to the chapter heading on change. A live region announces chapter changes. All copy is in `en.json` with no literals, and icons come from `HgIcon` only.

Design stays inside the existing tokens. The dark Graph Teal band carries the stage, Ivory carries the transcript, Temple Gold is used for the lit edge only, and corners stay square. This needs no theme change.

**Entry from chat.** When a chat visitor asks "tell me the story of X", the assistant returns the D6 `story` field. The widget shows a "Listen to the story of X" button, and nothing navigates on its own.

### D11. Speech

- **Default: browser speech** (`speechSynthesis`). It is free and works offline.
  - The engine queues one sentence per utterance, which avoids Chrome's cutoff on long utterances and gives exact sentence highlighting.
  - It pauses and resumes between sentences, and lets the visitor pick an English voice with a sensible preference order.
  - It reads `spoken_text`, which has mention markup removed and years expanded ("1702" read as "seventeen oh two").
  - It extends `useStoryPlayback.ts` into `src/hooks/use-narration.ts`.
- **Optional provider voices with BYOK:** OpenAI TTS, ElevenLabs, Google. The audio is generated per chapter with the visitor's key. It is cached in the browser (Cache API) for that visitor only, and is not stored on the server in v1 because of storage cost.
- **Voice input**, as a later phase: "tell me about him" through `SpeechRecognition` where the browser supports it. The phrase is matched against the current thread chips first, and sent to the narrator only if nothing matches.

### D12. BYOK: providers, keys and trust

**Server pass-through for known providers.** The browser sends the key with each narration request in `X-HG-Narrator-Key`, over TLS. The server uses it for that one provider call and then drops it:

- It is never written to the database, Redis, logs or Sentry. Scrubbers cover the header and the exception text.
- It is never returned to the client.

Pass-through is what lets a BYOK telling be validated and saved for everyone (D9). Server-side validation and saving are possible only because the output passes through the server.

Base URLs are fixed per provider in `apps/stories/providers.yaml`, and no user-supplied URL reaches the server, which prevents SSRF. Two adapters cover almost every provider:

| Adapter | Providers |
|---|---|
| OpenAI-compatible (`openai` SDK, already a dependency) | OpenAI, Google Gemini (OpenAI-compatible endpoint), OpenRouter (which gives access to most other models), Mistral, Groq, DeepSeek, xAI, Together, Fireworks, Cerebras |
| Anthropic (`anthropic` SDK, already used in `cidoc_data`) | Anthropic |

Structured output is chosen per provider capability in `providers.yaml`, with JSON mode and repair where a provider lacks a schema mode.

**Browser-direct for local and custom endpoints.** Ollama, LM Studio and any custom OpenAI-compatible URL are called from the browser. Our server cannot reach the visitor's localhost, and it should not reach arbitrary URLs. The server still builds and serves the plan and packet. The browser validates the output with a TypeScript port of the validator and plays it. These tellings are labelled "told on your device" and are never saved publicly.

**Key storage.** By default the key is held in memory for the tab only. "Remember on this device" is opt-in and stores it in `localStorage`, with a plain note about what that means. A "Forget key" control is always visible in narrator settings.

**Check.** `POST /api/v1/stories/narrator/check/` makes the cheapest call the provider offers (a model list), and returns the models available with our price estimate. Provider errors are translated:

| Provider error | Copy |
|---|---|
| 401 | "That key was not accepted" |
| Insufficient quota | "The provider says this key has no credit" |
| 429 | "The provider is busy; trying again in a few seconds" |

**Setup UX: "Set up your narrator".** This is one sheet inside the player's settings, reached when the visitor wants a new telling and the house budget is spent, or when they open settings themselves:

1. **Listening.** Voice (with a preview sample), pace, length (2, 5 or 10 minutes) and lens. Every visitor sees this step, even in library mode, so the sheet reads as audio setup and not as a payment wall.
2. **Narrator.**
   - "House narrator": available, or "resting until tomorrow" when the budget is spent.
   - "Template": plain, always available.
   - "Your own model": choose a provider by name, paste a key, and see "Connected · Gemini 2.5 Flash · about $0.001 a story".
   - A short note says where the key goes. There are no provider logo walls, no emoji, and no "Unlock" language.
3. **Ceiling.** The visitor sets a spending ceiling, for example "Pause and ask me after $0.05".

## API

All endpoints are under `/api/v1/stories/`. Reads are `AllowAny` and published-only. Writes use the assistant throttles, sessions and Turnstile.

| Method and path | Purpose |
|---|---|
| `GET /` | Library list with filters (category, length, lens, q) |
| `GET /<slug>/` | Story with chapters generated so far, plan, sources and narrator labels |
| `POST /tell/` `{subject_ref, lens, length, parent?, via_predicate?}` | Returns a library story if the key matches. Otherwise builds the plan, generates chapter 1 (house, BYOK or template) and saves. |
| `POST /<slug>/chapters/<n>/` | Generates chapter n if missing. Idempotent, takes a lock. |
| `GET /plan/?subject_ref=&lens=&length=` | Plan and packet only, for browser-direct tellings |
| `POST /narrator/check/` | Validates a BYOK key and lists models with prices |
| `GET /providers/` | Provider registry: names, capabilities, default models, prices |
| `POST /<slug>/withdraw/` | Curator only, through a permission class |

Each new route needs an anonymous case and a forbidden case in tests, and a `test_access_layer.py` entry or a `ROUTE_COVERAGE` listing.

## Phases

1. **Decisions.** ADR 0002 (amends spec 008 D5 and settles rule 7), the Discord proposal, and the YAML grammar and lenses with `make generate`. No behaviour change.
2. **Engine and library, no LLM.** `apps/stories` models, plan builder, packet builder, template telling and read endpoints. The `/stories` library and player run on template tellings with browser speech. This phase is useful even if nothing after it ships.
3. **House narrator.** Narrator prompt v1, structured output, validator, repair, cache key, lock, lazy chapters, spend guard scope and pricing table. Stories are saved and published (or drafted, depending on the ADR).
4. **Threads and branching.** Mention chips, trail, branch reuse, `via_predicate` openings and the "Where next" card. The chat widget hands off to the player.
5. **BYOK.** Providers registry, two adapters, key check, narrator setup sheet, visitor ceiling, browser-direct mode with the TypeScript validator, and BYOK provider voices.
6. **Scale and polish.** Nightly pre-telling, targeted invalidation from `RDFSyncOutbox`, a curator withdraw view, play counts, Media Session, and voice input.

## Testing

- **Validator.** A table of good and bad sentences covers each rule: unknown fact ID, invented year, unhedged uncertain fact, banned word, unknown mention.
- **Plan builder.** Fixtures for Temple, Festival, Person and a class with no lens (hierarchy fallback). Restricted and care-labelled facts never enter a packet.
- **Cache.** Same inputs return a hit. A changed fact returns a stale story and then a retold one. Two concurrent tells produce one generation.
- **Budgets.** The house budget trips over to template. The BYOK ceiling pauses. `max_tokens` cannot be raised by the client.
- **Keys.** The key header never appears in logs, the database, cache dumps or error responses. A test captures log output and searches it.
- **Providers.** Adapter contract tests with recorded responses. No live calls in CI.
- **Frontend.**
  - Vitest for the narration queue, sentence highlighting state and the TypeScript validator.
  - A Playwright smoke test plays a template story, pulls a thread and goes back.

## Open questions

1. Should anonymous BYOK tellings be saved publicly, or only tellings by signed-in users, so there is someone to contact about a bad one?
2. What is the house daily budget? The plan assumes $0.50/day for new tellings plus a separate monthly pre-telling cap.
3. Should the landing site (heritagegraph.xyz) get its own `/stories` page that reads from the same API, instead of linking to the app? This plan keeps the player in `heritage_graph_ui` to reuse what exists, which is the smaller change.
4. Should saved stories be pinned to a published version of each record (`/heritage/[slug]/v/[version]`), so an old telling can show exactly what it was built from?

## Implementation notes

What is built: `apps/stories` (models, transitions, plan, packet, template telling, validator, narrator adapters, budget, lazy chapters with a lock, maintenance), the endpoints in the API table, the library at `/stories` and the player at `/stories/<slug>` in `heritage_graph_ui`, browser speech one sentence at a time, mention chips as threads with a trail and back, the end card, the narrator setup sheet, bring-your-own-key through the server, a model on the visitor's own device validated in the browser (`src/lib/stories/validator.ts`), the Media Session controls, nightly maintenance and pre-telling, and a "Listen to its story" link on landing record pages.

Choices the spec left open:

- **Publishing.** Validated stories are published automatically with a narrator label; curators withdraw (ADR 0002).
- **Confidence.** Each relation carries the confidence stored on its accepted assertion. Descriptive attributes are treated as certain, because the catalog stores no confidence for them.
- **Care labels.** A record with `care_labels` is not narrated, and a related record with care labels is left out of the packet.
- **Invalidation.** `RDFSyncOutbox` holds failed or deferred graph writes, not a change feed, so `stories_maintain` recomputes each story's facts hash instead. It also withdraws a story whose record is no longer published.
- **Routes.** The player is `/stories/[segment]` (the segment is the story slug), beside the existing `/stories/[segment]/[pk]` record reader, which is unchanged.
- **Output cap.** 350 tokens per chapter, set on the server. House narration stops at 6 chapters.

Not built:

- Provider voices (OpenAI, ElevenLabs, Google text to speech) with a visitor's key, and voice input (`SpeechRecognition`).
- The SPARQL equivalent in "How this story was told", and a map on the stage for place beats.
- The chat widget handing a "tell me the story of X" request to the player.
- A Playwright smoke test.
- A curator withdraw screen; withdrawal is the API and Django admin only.
- Live provider calls have not been run: adapters are tested with stubbed responses.
