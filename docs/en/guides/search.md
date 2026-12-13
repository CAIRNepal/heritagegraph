# How search works

HeritageGraph has one search layer, `apps/search`. The search box, the results page, the assistant and the MCP server all call it, so a record ranks the same way everywhere and nothing unpublished can leak through any of them. This page explains how a query becomes a result. For commands and file names see [Search service](../developer/SEARCH_SERVICE.md); for the earlier suggest work see [Search suggestions](search-suggestions.md).

## The big picture

```mermaid
flowchart LR
    subgraph Source["Source of truth"]
        PG[("PostgreSQL<br/>catalog records")]
    end

    subgraph Index["Derived index (rebuildable)"]
        SUG["search_suggestion<br/>one row per name"]
        DOC["search_document<br/>title, aliases, text,<br/>place, type, years"]
        CHK["search_chunk<br/>embeddings (optional)"]
    end

    SVC["apps/search/services.py<br/>suggest / search / retrieve"]

    subgraph Consumers
        WEB["Public site<br/>search box and Explore"]
        DASH["Dashboard<br/>command menu"]
        BOT["Assistant<br/>grounding"]
        MCP["MCP server<br/>AI clients"]
    end

    PG -- "save, delete,<br/>search_reindex" --> SUG
    PG --> DOC
    PG -. "search_reindex --embeddings" .-> CHK
    SUG --> SVC
    DOC --> SVC
    CHK -. "hybrid mode only" .-> SVC
    SVC --> WEB
    SVC --> DASH
    SVC --> BOT
    SVC --> MCP
```

The index is derived data. Every row can be rebuilt from the published catalog, and PostgreSQL stays the source of truth.

## The rule that cannot be broken

Only published records are indexed, and every result is checked against the publication rule again at query time. A stale index row can therefore never expose a record.

```mermaid
flowchart TD
    Q["Query arrives"] --> M["Backend finds matches<br/>in the index"]
    M --> G{"Is the record published<br/>right now?<br/>published_metadata_q()"}
    G -- yes --> R["Returned"]
    G -- "no (draft, rejected,<br/>restricted, withdrawn)" --> D["Dropped silently"]
```

`retrieve()` has no argument that widens this. Signed-in dashboard search is the only path that sees a contributor's own pending records, and it goes through the older `universal_search` visibility rules, not through the index.

## What gets indexed

| Table | One row per | Holds |
|---|---|---|
| `search_suggestion` | name a record goes by | the name, its accent-free lowercase form, language, source (`name`, `alias`, `label`, `curated`), a boost |
| `search_document` | published record | title, aliases, description text, place, type, a year range, facet values, a full-text vector |
| `search_chunk` | passage of a record | the text and its embedding (semantic search only) |
| `search_query_log` | search | the query (80 characters), channel, result count, clicked record. No user, no IP |

A record goes by several names. `Pashupati` is also `Pashupatinath` and `Lord of Animals` (its `alternate_names`), and may have a Nepali label. Each becomes a suggestion row, so typing any of them finds the record.

### Normalisation

Names and queries pass through the same function before they are stored or compared, so they always meet.

```mermaid
flowchart LR
    A["Pāṭan  Durbar"] --> B["Unicode decompose"]
    B --> C["Remove Latin accents only"]
    C --> D["Lowercase, collapse spaces"]
    D --> E["patan durbar"]
    N["इन्द्रजात्रा"] --> K["Devanagari is left intact"]
```

Only Latin accents are removed. In Devanagari the vowel signs and the virama are combining marks too, so stripping them would destroy the word.

### Dates become year ranges

Records keep their display text ("c. 1500", "5th century", "16XX"). The index also stores integer years, BCE negative, so a period filter is a simple overlap test.

| Text | Indexed as |
|---|---|
| `1637` | 1637 to 1637 |
| `1637?` or `c. 1500` | widened by 5 years each side |
| `16XX` | 1600 to 1699 |
| `1600/1650` | 1600 to 1650 |
| `12th century` | 1101 to 1200 |
| `250 BCE` | -250 to -250 |
| a person's birth and death | birth to death |

Text that cannot be read gets no years. Such a record still appears everywhere except when a period filter is set.

## Autocomplete

Autocomplete reads only `search_suggestion`, never the full record table, so it stays fast.

```mermaid
sequenceDiagram
    actor V as Visitor
    participant UI as Search box
    participant API as /public/suggest/
    participant S as services.suggest_matches
    participant B as Backend
    participant C as Cache

    V->>UI: types "pashupathi"
    Note over UI: waits 200 ms, cancels the<br/>previous request
    UI->>API: GET ?q=pashupathi
    API->>S: suggest(q)
    S->>S: normalise, need 2+ characters
    S->>C: look up (index version + query)
    alt cached
        C-->>S: matches
    else not cached
        S->>B: names matching
        B-->>S: ranked matches
        S->>S: drop unpublished records
        S->>C: store for 5 minutes
    end
    S-->>API: matches
    API->>API: build cards, add matched_label
    API-->>UI: suggestions
    UI-->>V: "Pashupati", "Pashupatinath Temple"
```

### How matches are ranked

```mermaid
flowchart LR
    A["Exact name"] --> B["Name starts with it"] --> C["A word starts with it"] --> D["Similar spelling"]
```

Within each group, curator boost comes first, then the record's own name before its aliases. One record appears once, shown under its own name. When an alias matched, the card carries `matched_label`, and the search box shows "Also known as ...".

The cache key includes an index version. Any reindex bumps it, so a cached suggestion never outlives an edit.

## Full search

`GET /api/v1/search/` returns ranked hits, facet counts and, when nothing matches, spelling suggestions.

```mermaid
flowchart TD
    I["q, category, kind, place,<br/>type, period, from, to"] --> V{"Valid?"}
    V -- no --> E["400 with a message"]
    V -- yes --> F["Apply filters to search_document:<br/>kind, place, type, year overlap"]
    F --> Q{"Query text?"}
    Q -- no --> BR["Browse: order by title"]
    Q -- yes --> MT["Match and rank<br/>(see below)"]
    MT --> FA["Facet counts over the<br/>matching set"]
    BR --> FA
    FA --> GT["Gate: keep published records only"]
    GT --> H["Hits with snippet, URL, facets"]
    H --> Z{"Zero results?"}
    Z -- yes --> DY["Add did_you_mean<br/>from similar names"]
    Z -- no --> OUT["Response"]
    DY --> OUT
```

### Matching and ranking

The two backends follow the same contract with different tools.

```mermaid
flowchart TD
    subgraph PG["PostgreSQL (production)"]
        P1["websearch_to_tsquery over a weighted vector<br/>A: title and aliases<br/>B: place and type<br/>C: description"]
        P2["pg_trgm similarity on the title"]
        P3["score = text rank + 0.6 x similarity<br/>+ 2 exact title, + 1 title prefix"]
        P1 --> P3
        P2 --> P3
    end
    subgraph SQ["SQLite (development, default CI)"]
        S1["every term must appear in<br/>title, aliases, place or text"]
        S2["no hits: difflib closeness<br/>to titles and alias words"]
        S3["score by where the match is:<br/>exact title > prefix > in title ><br/>alias > place > text"]
        S1 --> S3
        S2 --> S3
    end
```

A name match always outranks a description-only match. Quotes and `-exclude` work in both: `"durbar square" -bhaktapur` finds Patan Durbar Square and not Bhaktapur's.

### Facets

Facet counts describe the current query and filters.

| Facet | Values |
|---|---|
| `kind` | structure, monument, festival, deity, person, guthi, ritual |
| `place` | the 20 most common places |
| `type` | the 20 most common types |
| `period` | `before-1000`, `1000-1500`, `1500-1768`, `1768-1950`, `after-1950` |

Choosing a facet adds a URL parameter (`/explore?q=temple&place=Patan&period=1500-1768`), so the page is shareable and the server renders it.

## Where search is used

| Surface | Entry point | What it gains |
|---|---|---|
| Search box suggestions | `GET /api/v1/cidoc/public/suggest/` | typos, aliases, accent folding, `matched_label` |
| Explore page | `GET /api/v1/cidoc/public/records/` with `place`, `type`, `period`, `facets=1` | typo-tolerant `q`, facet links |
| Full search API | `GET /api/v1/search/` | ranking, facets, snippets, `did_you_mean` |
| Dashboard command menu | `GET /api/v1/cidoc/search/` | aliases and typos for catalog kinds; visibility rules unchanged |
| Assistant | `build_graph_context()` | the same ranking as the website, best match first |
| AI clients | MCP tools | the same functions over the Model Context Protocol |

Existing endpoints keep their URLs and response shapes. New fields are additive.

## Keeping the index current

```mermaid
flowchart TD
    subgraph Live["Normal edits"]
        S["Record saved, deleted<br/>or status changed"] --> OC["transaction.on_commit"]
        OC --> P{"Published?"}
        P -- yes --> UP["Rewrite its suggestion<br/>and document rows"]
        P -- no --> RM["Delete its rows"]
        UP --> BV["Bump index version<br/>(clears cached suggestions)"]
        RM --> BV
    end
    subgraph Bulk["Bulk or direct edits"]
        U["queryset.update() or raw SQL<br/>(no signal fires)"] --> RI["manage.py search_reindex"]
        ST["First container start"] --> RI2["search_reindex --if-empty"]
    end
    BV -.-> OK["Index is current"]
    RI --> OK
    RI2 --> OK
```

A rolled-back save indexes nothing, because indexing waits for the commit. Curated synonyms added in Django admin are kept on every rebuild. Until the index exists, suggest, browse and the assistant fall back to plain substring matching, so a missing index lowers quality but never takes search down.

## Retrieval for AI

`retrieve(query, filters, k, mode)` is the single entry point for the assistant and the MCP server. It returns `Hit` objects: a public reference, title, snippet, site URL (the citation), facets and a score.

```mermaid
flowchart TD
    A["retrieve(query, filters, k, mode)"] --> KW["Keyword search<br/>(full search above)"]
    A --> MODE{"mode = hybrid and<br/>semantic search available?"}
    MODE -- no --> OUT["Keyword hits"]
    MODE -- yes --> EM["Embed the query"]
    EM --> VS["Nearest chunks by cosine distance<br/>(pgvector)"]
    KW --> RRF["Reciprocal rank fusion<br/>score = sum of 1 / (60 + rank)"]
    VS --> RRF
    RRF --> GATE["Gate: published only"]
    GATE --> OUT2["Fused hits"]
```

Semantic search is optional. It needs `SEARCH_SEMANTIC_ENABLED`, an `OPENROUTER_API_KEY`, PostgreSQL with the `vector` extension and `search_reindex --embeddings`. Each chunk is embedded once and re-embedded only when its text or the model changes. If any requirement is missing, `hybrid` quietly behaves as `keyword`.

### The assistant

```mermaid
sequenceDiagram
    actor V as Visitor
    participant A as Assistant
    participant R as retrieve()
    participant L as Language model

    V->>A: "Tell me about Pashupathinath"
    A->>R: retrieve(question, hybrid)
    R-->>A: ranked published hits
    A->>A: keep up to 2 per category
    A->>L: question + excerpts
    L-->>A: answer
    A-->>V: answer + source cards
```

The model sees only published excerpts. Its sources come back with the reply so the widget can show where each claim came from.

### The MCP server

`heritage_graph/mcp_server.py` is a separate, read-only process with three tools. Each is a thin call into the same service.

| Tool | Purpose |
|---|---|
| `search_catalog(query, kind, place, period, from_year, to_year, limit)` | ranked published records, `limit` capped at 25 |
| `get_record(ref)` | the full public record; an unpublished ref answers "Record not found", exactly like a missing one |
| `lookup_vocabulary(facet, prefix, limit)` | valid values for `place`, `type`, `kind`, `period`, so an agent can pick a real filter |

Each tool allows 60 calls a minute, shared through the cache.

## Measuring quality

```mermaid
flowchart LR
    G["Golden set<br/>curator-written queries<br/>and expected records"] --> E["manage.py search_eval"]
    E --> M["recall@5, MRR@10, nDCG@10"]
    E --> F["Queries below their<br/>minimum rank"]
    M --> B{"Dropped more than 0.02<br/>against the baseline?"}
    B -- yes --> X["Fail the check"]
    B -- no --> OK["Pass"]
```

`apps/search/fixtures/golden_queries.json` holds the queries for the test corpus, and the test suite fails if any falls below its minimum rank. Run `search_eval --golden` with a file of real queries against production data to compare before and after any ranking or model change. Every search is logged (query, channel, result count, clicked record) so you can find missing synonyms and tune boosts; logs older than 90 days are deleted by `search_prune_logs`.

## Limits and honest caveats

- Typo tolerance on SQLite uses `difflib` and ranks differently from PostgreSQL's trigram similarity. Production behaviour is the PostgreSQL one.
- `queryset.update()` and raw SQL skip the signals. The query-time gate still hides anything unpublished, but new or renamed records stay out of results until you run `search_reindex`.
- Snippets are plain text around the first matching word, without highlight markup.
- Records with unreadable dates are excluded only when a period filter is set.
- Nepali work is paused: existing Nepali and Newar labels remain searchable, and search adds no new Nepali interface text.
