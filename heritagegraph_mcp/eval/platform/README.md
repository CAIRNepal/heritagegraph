# Evaluation on the platform graph

How well `hg_ask` answers plain-language questions about the HeritageGraph
platform's published graph, measured against answers computed independently.

## Method

- **Graph.** `kg-graph.json` is a snapshot of the platform's `kg/graph` API
  (`scope=reviewed`): 389 published records and 348 relations
  (`scripts/snapshot_platform_graph.py`). It was first taken on 2026-12-08
  from a copy of the platform's store (3,001 triples in `graph/public`), and
  retaken on 2026-12-20 after rebuilding `graph/public` from the current
  database with `rdf_rebuild` (2,997 triples: four stale location and
  dedication triples dropped; the records and relations are unchanged). The
  production site was not reachable either time, so the local copy stands in
  for it.
- **Gold answers.** `scripts/platform_gold.py` computes each answer with plain
  Python over the snapshot's nodes and edges. No SPARQL and none of the
  server's code is involved, and `kg/graph` is built by the platform's own
  code, so a gold answer cannot share a bug with the answer it checks. Both
  read the same data, so the evaluation measures question answering, not the
  data's accuracy.
- **Questions.** `questions.json` has 40 questions over seven kinds:
  dedications, places inside a place, records in a place, traditions, types,
  counts, and six the graph cannot answer. `questions-heldout.json` has 25
  more, written later with other phrasings, places, traditions and deities.
- **Scoring** (`scripts/eval_platform.py`). The answer to a list question is
  the set of record IRIs in the result rows, without the entities the
  question names; it is correct when it equals the gold set, with precision
  and recall reported. A count is correct when a number in the rows equals the
  gold count (a table of counts passes if it holds the right one). A question
  the graph cannot answer is correct when the server declines or returns no
  rows; any row is an invented answer.
- **Runs** go through `server.State`, the same engine, ontology, query packs,
  guard and settings the server uses, against the platform backend's CARE
  proxy.

## Results (no LLM)

| Run | Questions | Correct | Notes |
| --- | --- | --- | --- |
| `baseline-before` | main 40 | 24 | First run, before any change |
| `baseline-after` | main 40 | 35 | After fixes made against these questions: not a fair estimate |
| `heldout-no-llm` | held-out 25 | **20** | Run once, committed before it ran: the fair estimate |
| `final-no-llm` | main 40 | 35 | After the held-out fixes |
| `heldout-rerun-no-llm` | held-out 25 | 24 | Fixes were made against its failures: not a fair estimate |
| `current-no-llm` | main 40 | 35 | 2026-12-20, current graph: same answers as `final-no-llm` |
| `current-heldout-no-llm` | held-out 25 | 24 | 2026-12-20, current graph: same answers as `heldout-rerun-no-llm` |

Every run's per-question results are in `results/<run>.md` and `.jsonl`.

The fixes the evaluation led to, each with a test:

- Devanagari names split into letters and never matched (`शिव`).
- "Kali" matched inside "Bhadrakali", and the server answered for the wrong
  goddess. A partial name must now be a whole word of a label.
- Names typed without diacritics did not match (`Theravada`, `Theravāda`).
- Without an LLM, a weak word overlap answered a different question
  ("Which Guthi organises Ghode Jatra?" got every festival). Weak matches are
  now declined.
- Routing for "temples in a place", counts and lists; new queries for lists
  of festivals, deities and traditions, festival parts, place counts and the
  deities of a tradition.

## What still fails, and why

- **Shiva, Vishnu, Kali, Chamunda** (4 main questions). These deities have
  only Nepali labels in the graph (`शिव`, `विष्णु`, `काली`, `चामुण्डा`), so an
  English name finds nothing and the server declines. The cause is in the
  platform's Wikidata import: Wikidata now keeps many items' default name
  under the language code `mul` (Q11378 has `mul: "Shiva"` and no `en`
  label), and `tools/fetch_wikidata_heritage.py` asks only for `en`, `ne` and
  `new`.
- **"Which deities belong to Buddhism?"** gets the tradition's temples too.
  Word overlap cannot tell this from the general tradition question.
- **"Which places of worship are Catholic?"** "Catholic" does not match the
  label "Catholicism".

In the fair held-out run, one of the five questions the graph cannot answer
got an invented answer ("Which Guthi organises Ghode Jatra?" returned every
festival). After the fix, none of the six main or five held-out ones did, but
that later held-out run is no longer a fair measure.

## With an LLM

The same questions with an LLM routing questions and writing new queries
(`HG_NL_MODE=hybrid`). The held-out set was already used to fix the
no-LLM path, so its LLM scores are not fair held-out estimates.

| Run | Model | Held-out 25 | Main 40 | Invented answers | Notes |
| --- | --- | --- | --- | --- | --- |
| `llm-qwen3.8-27b*` | Qwen 3.8 27B on Groq | 24 | 35 | 2 of 11 | 3 prompts over Groq's 8,000 tokens-a-minute limit fell back to no LLM |
| `llm-local-qwen2.5-14b*` | Qwen 2.5 14B on Ollama, this machine | 24 | 35 | 0 of 11 | Ollama's default 4,096-token context; longer prompts are cut. About 42 s a question |

What the LLM changes, compared with no LLM:

- It helps where wording is the problem: "Catholic" found Catholicism, and
  "Which deities belong to Buddhism?" got the deity-only query.
- It can answer for the wrong entity. Both models routed "Which temples are
  dedicated to Kali?" to Bhadrakali's temples, which the no-LLM path now
  declines.
- It can invent answers. On Groq, "Who founded Boudhanath?" and "Which
  temples did Araniko design?" ran generated queries whose answer variable
  was bound only inside `OPTIONAL` blocks, so they returned unrelated
  records. The server checks that a generated query is safe and uses known
  terms, not that its answer is tied to what was asked.
- Totals do not move: the four deities with only Nepali names still fail.

Fixed after these runs: generated queries whose answer is not tied to the
question (answer variables only inside `OPTIONAL`, or a named entity used
only there) are sent back for repair, and the LLM's choice of entity must be
a name the question contains. Re-measured with the same model
(`llm-qwen3.8-27b-after-fixes*`):

- Held-out: 25 of 25, no invented answers. "Who founded Boudhanath?" is now
  declined.
- Main: 36 of 40, no invented answers, but Groq's daily allowance (200,000
  tokens) ran out after 27 questions, so the last 13 fell back to no LLM.
  "Which temples did Araniko design?" was one of them, so the fix is shown
  for it only by the check run on the earlier query.
- Still wrong: "Which temples are dedicated to Kali?". The routing check now
  refuses Bhadrakali, but the model then wrote a query matching labels that
  contain "kali", which finds Bhadrakali again. Matching names by substring
  in generated queries is the next thing to fix.

### Running it

It calls the model about twice per question:

```bash
HG_KG_BACKEND=sparql HG_SPARQL_ENDPOINT=http://127.0.0.1:8000/api/v1/sparql/ \
HG_LLM_PROVIDER=openrouter HG_LLM_API_KEY=... HG_LLM_MODEL=anthropic/claude-haiku-4.5 \
  python scripts/eval_platform.py --label llm-<model> --questions eval/platform/questions-heldout.json
```

## In the test suite

`tests/test_platform_eval_regression.py` runs the 40 main questions with no
LLM against `graph-public.nt.gz`, the published graph exported from the same
store as the snapshot (`scripts/export_public_graph.py`). It needs no
platform backend, gives the same 35 of 40 as the live run, and fails if a
change scores lower. Raise `RECORDED` in it when a change scores higher.

## Reproducing

1. Serve a copy of the platform store and run the backend against it
   (`heritagegraph_mcp/README.md`, "Reading the live platform").
2. `python scripts/snapshot_platform_graph.py http://127.0.0.1:8000 eval/platform/kg-graph.json`
   and `python scripts/export_public_graph.py http://127.0.0.1:8000/api/v1/sparql/ eval/platform/graph-public.nt.gz`,
   only if you mean to replace both; the gold answers change with them, and
   the two must come from the same store.
3. `HG_KG_BACKEND=sparql HG_SPARQL_ENDPOINT=http://127.0.0.1:8000/api/v1/sparql/ HG_LLM_PROVIDER=none python scripts/eval_platform.py --label <name>`
