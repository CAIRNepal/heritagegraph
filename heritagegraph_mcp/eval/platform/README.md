# Evaluation on the platform graph

How well `hg_ask` answers plain-language questions about the HeritageGraph
platform's published graph, measured against answers computed independently.

## Method

- **Graph.** `kg-graph.json` is a snapshot of the platform's `kg/graph` API
  (`scope=reviewed`): 389 published records and 348 relations, taken from a
  copy of the platform's store with 3,001 triples in `graph/public`
  (`scripts/snapshot_platform_graph.py`). The production site was not
  reachable when the snapshot was taken, so the copy stands in for it.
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

## Not yet measured

The runs above use no LLM: questions are answered by predefined queries,
with parameters taken from the names in the question. With an LLM the
server also writes new queries. To measure that (it calls the model about
twice per question):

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
