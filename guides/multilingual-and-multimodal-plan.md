# Multilingual and multimodal knowledge graph: decisions and plan

Decided on the CAIR-Nepal Discord on 2026-12-22. The decision record is [ADR 0003](../docs/adr/0003-multilingual-and-multimodal-graph.md). This guide holds the detail and the reasoning, for whoever picks the work up later.

## 1. Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Is the "Nepali is paused" rule lifted? | **For data, yes.** Records may carry Nepali labels, descriptions, notes and captions, and the graph publishes them. **The Nepali UI translation stays paused** (`ne.json`, a language switch for the interface), because keeping it in step was too much upkeep. |
| 2 | Turkish in the first release? | **Yes**, both as a content language and as an interface language (`tr.json`). |
| 3 | Can machine translations be published? | **Only after a person reviews them.** Until then they are suggestions and never reach the graph. |
| 4 | Where do larger media files live? | An S3-compatible bucket (MinIO) may be deployed when local volumes are not enough. |
| 5 | Right-to-left support for Ottoman inscriptions in phase 1? | **Yes.** See section 4. |

## 2. Two separate language settings

Keep these apart in code and in conversation:

- **Interface languages:** the strings of the app (`messages/en.json`, `tr.json`). A short, fixed list. Today `en` and `tr`; `ne.json` is frozen as it is.
- **Content languages:** what record text can be written in. An open list. A temple can carry a Newari, Sanskrit or Ottoman name even if the interface is never translated into that language.

One **language registry** describes both. Each entry has a BCP-47 code, an English and a native name, a script, a direction (`ltr` or `rtl`), whether it is an interface language, and which search normaliser to use. Every hard-coded language list in the importers, projection, search and UI reads from it. Adding a content language is then a registry entry, not a code change.

Starting content languages: `en`, `ne`, `ne-Latn` (romanised Nepali), `new` (Newari), `sa` (Sanskrit), `hi`, `bo` (Tibetan), `tr`, `ota` (Ottoman Turkish in Arabic script), `ota-Latn` (Ottoman in Latin transliteration).

## 3. Ontology

### 3.1 Multilingual text

LinkML has no language-tagged string type. The approach:

- A slot whose text can be written in several languages is marked `annotations: {translatable: true}` in `ontology/HeritageGraph.yaml`.
- The data is stored as a map from BCP-47 code to text, as `labels` already is: `{"en": "Indra Jatra", "ne": "इन्द्रजात्रा", "tr": "Indra Jatra Festivali"}`.
- The RDF projection writes one language-tagged literal for each entry: `rdfs:label "Indra Jatra"@en, "इन्द्रजात्रा"@ne`.
- SHACL: at least one `rdfs:label`, and at most one per language.
- Per-language provenance (typed by a person, imported from Wikidata, machine-translated and reviewed) goes in the existing `field_sources`.

### 3.2 Media

Today the graph holds images only as `schema:image` URL literals from Wikidata and Commons, without licence or credit, and uploaded record photos never reach it. Media becomes its own node:

| Element | Maps to |
|---|---|
| `DigitalMedia` (abstract) | `crmdig:D1_Digital_Object`, `schema:MediaObject` |
| `DigitalImage`, `AudioRecording`, `VideoRecording`, `DigitisedDocument` | `crm:E38_Image` / `schema:ImageObject`, `schema:AudioObject`, `schema:VideoObject`, `crm:E31_Document` |
| `represents` | `crm:P138_represents` (media to the record it shows) |
| `license`, `rights_holder`, `credit` | `dct:license`, `dct:rightsHolder` |
| `caption`, `alt_text` | translatable |
| `media_format`, `checksum`, `width`, `height`, `duration` | `dct:format`, `crmdig:` |
| `iiif_manifest` | IIIF Presentation 3 |
| `transcript` | `crm:P165_incorporates` an `E33_Linguistic_Object` (ties to `OralHistoryRecording`) |

Only media that is published, public-tier and consented is projected. Withdrawing media removes its triples. Embeddings, renditions, storage paths and consent workflow state stay in Postgres and never enter the ontology.

## 4. Right-to-left support for Ottoman inscriptions

### 4.1 What phase 1 covers

Phase 1 supports **right-to-left content inside a left-to-right interface**. Ottoman Turkish text (and later Arabic or Persian) appears in record names, inscription transcriptions, captions and notes, and must display, edit and search correctly. The interface itself stays LTR, since no RTL interface language is planned.

A fully mirrored RTL interface is not in phase 1. The curator app uses physical-direction Tailwind classes (`ml-`, `pr-`, `left-`, `text-left` and so on) about 580 times and logical ones (`ms-`, `pe-`, `start-`) 7 times, and the landing site about 33 times against 2. Mirroring the interface would mean converting all of them; do it only if an RTL interface language is ever approved.

### 4.2 What to build

1. **Registry:** `ota` has `direction: rtl`, `script: Arab`. `ota-Latn` is LTR.
2. **Markup:** every element that shows content text gets `lang` and `dir` from the registry (`<span lang="ota" dir="rtl">`). Where the language is unknown, use `dir="auto"`.
3. **Isolation:** RTL text inside an LTR sentence goes in `<bdi>` or has `unicode-bidi: isolate`, so punctuation and numbers around it do not get reordered.
4. **Inputs:** translatable fields set `dir` from the chosen language, so the cursor and alignment are right while typing.
5. **Font:** an Arabic-script face that covers the Persian and Ottoman letters (`پ چ ژ گ ک ی`) and diacritics, such as Noto Naskh Arabic, bound under `:lang(ota)` the way the Devanagari faces are bound under `:lang(ne)`. Use a taller line height and no letter-spacing, which breaks Arabic joining.
6. **Search normalisation for Arabic script:** strip harakat (U+064B to U+0652) and tatweel (U+0640); fold alef variants (`أ إ آ` to `ا`), Arabic `ي`/`ى` to Persian `ی`, and Arabic `ك` to `ک`. Store both the original and the normalised text.
7. **Graph:** literals are tagged `@ota` (Arabic script) or `@ota-Latn`. An inscription can carry both.
8. **Tests:** a record with an Ottoman label renders `dir="rtl"`, a mixed sentence keeps its order, and an unvowelled search finds a vowelled label.

### 4.3 Not covered

A mirrored RTL interface, RTL PDF exports, and OCR of Ottoman script.

## 5. Phases

1. **Language foundation (backend):** registry; replace the hard-coded lists; translatable slots and `descriptions`/`notes` maps with a data migration; projection writes `@lang` literals; SHACL rule; Wikidata import takes `tr` and every registry language's descriptions.
2. **Multilingual search:** per-language normalisers (Turkish dotted and dotless i, Devanagari, Arabic script), a `lang` column on `SearchDocument`, Turkish and Nepali queries in the golden set. `bge-m3` embeddings already cover these languages.
3. **Interface and content editing:** `tr` interface locale; locale parity check for N locales with `ne` frozen; a language chip on each translatable field; RTL content (section 4); machine-translation suggestions that go through review.
4. **Media in the graph:** media classes in the ontology; project published media as nodes; convert the Commons `schema:image` literals to the same shape; update the MCP photograph query.
5. **More modalities:** audio and video upload rules and players (HTTP Range); MinIO storage when needed; transcription for oral histories; image search with multilingual image-text embeddings, off by default; IIIF manifests for record images.

## 6. Places that hard-code languages today

Each of these moves to the registry in phase 1:

- `tools/fetch_wikidata_heritage.py` (`LANGS`)
- `heritage_graph/apps/cidoc_data/wikidata_import.py` (Devanagari check, en-mul-ne fallback, English-only descriptions)
- `heritage_graph/apps/danam_import/constants.py` (`PREFERRED_LABEL_LANGS`)
- `heritage_graph/apps/cidoc_data/entity_page_config.py` (`ALTERNATE_NAME_LANGS`)
- `heritage_graph/apps/graph/reconciliation/dbpedia.py` (SPARQL `LANG IN`)
- `heritage_graph/apps/dataset_submissions/catalog_sync.py` (name fallback)
- `heritage_graph/apps/graph/serializers.py`, `void_generator.py` (`@en`)
- `heritage_graph/apps/heritage_data/i18n_views.py` and `settings/base.py` `LANGUAGES` (interface languages)

## 7. Where the work stands

Done (phases 1 and 3, 2026-12-22):

- Language registry, generated modules, translatable slots, `content_language` and `translations` on records, `@lang` literals in the projection, script-aware search folding.
- Turkish interface in the curator app (`tr.json`, EN and TR switch, locale parity check that holds `tr` to `en` and only reports `ne`), and in the landing site (`src/i18n/messages/{en,tr}`).
- RTL content inside the LTR interface: `lang` and `dir` from the registry on alternate names and record narrative, an Arabic-script face under `:lang(ota)`, `dir="auto"` on free-text inputs.
- The public catalog returns `content_language`, `labels`, `translations` and `paragraphs_by_language`; the landing record page reads a published translation when the visitor chose that language.
- Dates and numbers follow the interface language (`src/lib/format.ts`).
- Language chips and a record-language select in the contribute form.
- Reviewed translation queue: `apps/translation_review` (human and machine suggestions, decided by another reviewer, source-change guard) and its reviewer screen at `/curation/translations`.

Not done:

- Phase 2: a `lang` column on `SearchDocument`, indexing of translations, Turkish and Nepali queries in the golden set.
- A "suggest a translation" button on the landing record page and in the curator app's record view (reviewers can propose through the API only).
- Django `locale/tr` message catalogs for backend-generated text.
- Remaining hard-coded sites in section 6: `danam_import/constants.py`, `dataset_submissions/catalog_sync.py`, `void_generator.py`.
- Phases 4 and 5 (media in the ontology and graph; audio, video, MinIO, transcription, image search, IIIF).
