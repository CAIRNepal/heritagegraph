# HeritageGraph — Contribution Form Audit

*Audited 2026-12-10 on branch `update-museum-stories-ui` against the running stack (`http://localhost:8081/contribute`).*

**How this was gathered.** Every contribute route under `heritage_graph_ui/src/app/(dashboard)/contribute/` and `app/contribute/scan/` was read in full, together with the components those pages render. 25 of the contribution types share one form engine (`components/ontology-form.tsx`). That engine builds its questions from the ontology registry. The **live** registry served by the backend (`GET /api/v1/cidoc/schema/registry/`) was fetched and compared with the committed `registry.generated.json`. Both have schema hash `9ac82322…`, so the field tables in §4 match what users see today. User-facing labels already include the plain-language overrides from `lib/ontology/contribute-plain-copy.ts`.

---

## 0. At a glance

| Count | What |
|---|---|
| **27** | Contribution types on the hub (25 use the generic form; 2 have their own pages) |
| **265** | Questions across the 26 registry classes (42 of them required), plus 1 source question on every form |
| **~150** | More inputs in the bespoke flows: evidence upload, proposals, projects, ingestion, QR scan, entity edit/revise |
| **161** | "Search & pick" (relation) questions. **67 of them have no API endpoint and can never return results** (see F1) |
| **4** | Forms that **cannot be submitted** because a required question is a broken picker (see F2) |

### Entry map

```
/contribute  (sign-in required; RequireAuth)
├── [Add something new] → type cards (27) ─────────────► generic form  §3–§4   (25 types)
│                                                      ├► /contribute/data-source        §5  (Evidence record)
│                                                      └► /contribute/entity-proposal    §6  (Same thing, two records)
├── [Update something already here] → /contribute/improve   §2
│        ├─ Update this record → /contribute/<domain>?id=<id>  (generic form, edit mode)
│        └─ Add a connection   → /contribute/relationship-proposal  §7
├── Also useful: Connect two records §7 · Same thing twice? §6 · Work as a project §8 · My submissions §12
│
├── Not linked from hub/sidebar (reachable by URL or from other pages):
│     /contribute/ingestion, /ingestion/document/[id], /ingestion/tabular  §10
│     /contribute/pipeline  §10.3   ·   /contribute/projects/[slug]/merge-request  §8.4
│     /contribute/entity/edit, /entity/revise  §9    ·   /contribute/pattern/[slug] → redirects to /contribute
└── Public (no login): /contribute/scan/[id]  (QR code on knowledge record pages)  §11
```

---

## 1. Key findings (problems a contributor will hit)

| # | Severity | Finding |
|---|---|---|
| **F1** | High | **67 of the 161 search-and-pick questions have no `relationEndpoint`** in the registry. With no endpoint, `EntitySearch` sends its request to `${API_BASE}?search=…`, which returns no list, so the picker **always shows "No matches"**. By target type: Actor 22, DocumentationActivity 11, Assertion 8, PhysicalHeritageThing 6, TimeSpan 4, Material 4, ConditionAssessment 3, ArchitecturalElement 2, DestructionEvent 2, and one each for AssertionSubject, Technique, Murti, Temple, AssertableEntity. These rows are marked `(None)` in the §4 tables. |
| **F2** | **Blocker** | Because of F1, four forms have a **required** question that cannot be answered, so they **can never be submitted**: **Making or building** (`Produced Object` → PhysicalHeritageThing), **Consecration** (`Consecrated Object` → Murti), **Enshrinement** (`Enshrined In Structure` → Temple), **Change of stewardship** (`Transferred Object` → PhysicalHeritageThing). The picker's inline "Create" option is never turned on (`allowCreate` is not passed), so there is no way around it. |
| F3 | High | **"Revise" on My contributions is broken.** It links to `/contribute/entity/revise?entity=<id>`, but that page `JSON.parse`s the parameter as a full entity object. The parse fails, the page shows "Failed to load entity data", and it falls back to **new** mode, so submitting **creates a duplicate entity** instead of a revision. |
| F4 | Medium | On `/contribute/improve`, **"Add it as new instead"** links to `/contribute#browse-types`. The hub's section id is `add-new`, so the link does not scroll to the type list. |
| F5 | Medium | The **merge-request page cannot be reached**. The "Open Merge Request" button on draft project cards goes to the project page. On that page, choosing scope "Select subset of entities" shows no entity picker, and "Justification for any conflicts" is never required, even when there are conflicts. |
| F6 | Medium | **Most questions show raw ontology labels** such as "Was Produced By Event" and "Has Current Location", and options like `PartiallyExtant`. Only 15 field keys get plain-language labels. This conflicts with the hub's promise "You don't need technical knowledge". |
| F7 | Medium | **Two different "data source" forms.** The hub card "Evidence record" opens the bespoke upload page (§5, 4 sections, file upload, CARE/TK labels). "New data source (full form)" inside the proposal pages opens the ontology `data_source` form in a dialog (§4, 13 questions). The questions differ. |
| F8 | Low | On the evidence-upload page (§5), drag-and-drop ignores the file-type filter for the chosen source type. TK labels are wiped silently when the access tier is not "Sensitive / Indigenous". Year min/max is not enforced (`noValidate`). |
| F9 | Low | The entity-proposal page says "attach at least one evidence source", but the client does not check this, and it does not check for at least one record either (the server does). |
| F10 | Low | Photo fields (`media` type) keep files only in the browser: "photos are held client-side until you wire a Media API". No registry class uses this type today. |
| F11 | Low | The "Cite dataset" link on merged projects is a placeholder (`#`). A project can be created with no languages. |
| F12 | Info | Three contribute components are unused: `AssertionWrapper` (source-type and confidence questions), `TypePicker` and `StepWizard`. The source-type and confidence questions in it appear nowhere in the live UI. |

---

## 2. The hub — `/contribute`

**Gate:** the whole `/contribute/*` tree (except `/contribute/scan/[id]`) is wrapped in `RequireAuth`: "Sign in to contribute — Contributions are tied to your account. Sign in with Google to continue."

**Heading:** "Share what you know". Subtext: "You don't need technical knowledge. Choose whether you're adding something new or improving a record that already exists. A reviewer checks every submission before it is published."

**Question 1 — the two-path choice** (two large cards):

| Card | Text | Action |
|---|---|---|
| **Add something new** | "A temple, person, festival, or document that isn't in the system yet." · "Choose a type below" | Scrolls to the type list (`#add-new`) |
| **Update something already here** | "Search first — then fix details or connect it to another record. Avoids duplicates." · "Search records" | → `/contribute/improve` (§2.1) |

**"Also useful" chips:** Connect two records → `/contribute/relationship-proposal` · Same thing twice? → `/contribute/entity-proposal` · Work as a project → `/contribute/projects` · My submissions → `/contribute/my-contributions`

**Question 2 — "What are you adding?"** "Pick the closest match. If you're unsure, choose "Something else" or search by everyday words like temple, festival, or priest."
- **Type search** (text). Placeholder: "Search types… e.g. temple, festival, person". Matches label, short description, description and key. With no match: "No type matched that search…", plus [Clear search] and [Search existing records].
- **Popular starting points** (scroller): Building or temple, Book or document, Place, Person, Something else, Same thing, two records.
- **Browse by kind** (tab chips, each with a count): **Places & things** ("Temples, art, deities, places") · **People & groups** ("Persons, Guthi, communities") · **Events & rituals** ("Festivals, rituals, history") · **Sources** ("Books, inscriptions, claims").
- **Conditional:** "advanced" types are hidden until the user clicks **"Show N less common types"**; the button then changes to "Hide less common types".
- If the registry fails to load: "We couldn't load contribution options", with a [Try again] button.

### 2.0 Every contribution type on the hub

| # | Card label (hub) | Registry key | Route | Hub tab | Level | Card subtitle |
|---|---|---|---|---|---|---|
| 1 | 🏮 Something else | `entity` | `/contribute/cultural-entity` | Places | beginner | Something that doesn’t fit a more specific type |
| 2 | 🏛️ Building or temple | `structure` | `/contribute/structure` | Places | beginner | Temples, stupas, rest houses, water spouts |
| 3 | 🎨 Painting or statue | `iconography` | `/contribute/iconography` | Places | intermediate | Paintings, statues, and sacred art |
| 4 | ⛩️ Monument | `monument` | `/contribute/monument` | Places | beginner | Stupas, chaityas, and similar monuments |
| 5 | 🔥 Ritual | `ritual` | `/contribute/ritual` | Events | intermediate | Puja, consecrations, processions |
| 6 | 🎪 Festival | `festival` | `/contribute/festival` | Events | intermediate | Jatras, chariot festivals, dances |
| 7 | 🔨 Making or building | `production` | `/contribute/production` | Events | intermediate | When something was made or built |
| 8 | ✨ Consecration | `consecration` | `/contribute/consecration` | Events | advanced (hidden until “Show less common types”) | Making an object sacred (prana pratistha) |
| 9 | 🛕 Enshrinement | `enshrinement` | `/contribute/enshrinement` | Events | advanced (hidden until “Show less common types”) | Placing a deity in a sanctum |
| 10 | ↔️ Change of stewardship | `transfer_of_custody` | `/contribute/transfer-of-custody` | Events | advanced (hidden until “Show less common types”) | Change of stewardship or Guthi care |
| 11 | 📅 Historical event | `event` | `/contribute/event` | Events | beginner | Earthquakes, fires, major changes |
| 12 | 👑 Living Goddess tenure | `kumari_tenure` | `/contribute/kumari-tenure` | Events | advanced (hidden until “Show less common types”) | A Living Goddess’s period of service |
| 13 | 🔍 Living Goddess selection | `kumari_selection` | `/contribute/kumari-selection` | Events | advanced (hidden until “Show less common types”) | How a Living Goddess was chosen |
| 14 | 🚪 Living Goddess retirement | `kumari_retirement` | `/contribute/kumari-retirement` | Events | advanced (hidden until “Show less common types”) | End of a Living Goddess tenure |
| 15 | ✨ Deity | `deity` | `/contribute/deity` | Places | beginner | Hindu, Buddhist, or shared deities |
| 16 | 🔗 Shared deity names | `syncretism` | `/contribute/syncretism` | Places | advanced (hidden until “Show less common types”) | Same deity known by different names |
| 17 | 🏘️ Guthi | `guthi` | `/contribute/guthi` | People | intermediate | Trusts that care for temples and rituals |
| 18 | 👤 Person | `person` | `/contribute/person` | People | beginner | Kings, artisans, priests, scholars |
| 19 | 👥 Community group | `caste_group` | `/contribute/caste-group` | People | intermediate | Hereditary groups with ritual roles |
| 20 | 🗺️ Place | `location` | `/contribute/location` | Places | beginner | Towns, neighbourhoods, sites |
| 21 | ⏳ Historical period | `period` | `/contribute/period` | Places | beginner | Historical eras (Lichhavi, Malla, …) |
| 22 | 📆 Calendar system | `calendar` | `/contribute/calendar` | Places | intermediate | Bikram Sambat, Nepal Sambat, and others |
| 23 | 🕯️ Tradition | `tradition` | `/contribute/tradition` | Places | beginner | Religious and cultural traditions |
| 24 | 📚 Book or document | `source` | `/contribute/source` | Sources | beginner | Books, inscriptions, oral histories |
| 25 | 🗂️ Evidence record | `data_source` | `/contribute/data-source` | Sources | beginner | Evidence used when linking records |
| 26 | 🔗 Same thing, two records | `entity_proposal` | `/contribute/entity-proposal` | People | intermediate | Mark duplicate records as the same thing |
| 27 | ✅ A claim with evidence | `assertion` | `/contribute/assertion` | Sources | advanced (hidden until “Show less common types”) | A fact with a source and how sure you are |

### 2.1 Improve something already here — `/contribute/improve`

"Improve something already here" — "Search for a temple, person, deity, or other record that already exists. Then update it, or add a connection — don't create a duplicate."

| Input | Type | Notes |
|---|---|---|
| Search existing records (aria-label only) | text, autofocus | Placeholder: "Search by name… (e.g. Kasthamandap, Annapurna, Indra Jatra)". Hint: "Tip: type at least 2 characters. Results include places, people, events, and more." The search runs 280 ms after typing stops, via `GET /api/v1/cidoc/search/?q=`, and shows up to 40 results. `?q=` in the URL prefills it. |

Each result shows "Already in the knowledge base · #id" and three buttons:
- **Update this record** → `/contribute/<domain>?id=<id>`. This opens the generic form in edit mode.
- **Add a connection** → `/contribute/relationship-proposal?subjectType=…&subjectId=…`
- **View**

With no results: "No matching records found for "q"." and **Add it as new instead** (see F4).

---

## 3. The generic contribution form (used by 25 types)

Routes: `/contribute/<type>`. Each one is a thin page that renders `ContributeOntologyForm ontologyKey="<key>"`.

### 3.1 Form chrome (the same on every type)
- **Title:** the plain type name, for example "Building or temple". A drafts indicator says "Drafts are saved in this browser. Nothing is shared until you submit." Drafts of new entries are kept in this browser (IndexedDB), one per type.
- **Card header:** "About this <type>" — "Write in everyday language. Skip anything you don't know." In edit mode: "Editing <type>" — "Change the fields you need, then save."
- **Live preview card** (on mobile it sits inside "See live preview"), a **completeness meter**, and a **form-graph preview**.
- **Steps:** every registry class currently has **one section** ("Basic Information"), so no class has a multi-step stepper today. The engine supports `?step=` for classes with several sections.
- **Duplicate check** (new records only): once the name is at least 3 characters, the server is asked for similar records 400 ms after typing stops. If it finds one: "This may already exist on HeritageGraph" or "Similar record found", "…enrich the canonical record instead of creating a duplicate submission", [Edit existing record] [View record]. Footer: "You can still submit a new contribution — it will link to the same identity and enter review for curator comparison."

### 3.2 How each question type is rendered
| Registry type | What the user sees |
|---|---|
| text | One-line text box |
| select | Dropdown. Placeholder "Select <label>" |
| relation (single) | Search box (needs at least 2 characters, up to 10 results), "Search <label>…". The chosen record shows as a chip with ✕ |
| relation (multi) | Same search box, adding several chips |
| relation with `inlineAuthoring` | Also shows: "Or add a new <X> with the full contribution form (your draft here is kept in this browser)." and **[Add new <X> (full form)]**. This opens the other type's form and returns here afterwards. When nothing matches: "+ Create new <X> →" |
| date | Quick-pick chips **This year · 20th century (1900/1999) · 19th century (1800/1899) · Approximate (year~)**, plus a text box ("e.g. 1857, 1200/1300, or 1975-05-01"). Legend: "Year: 1857 · Range or century: 1200/1300 · Approximate: 1857~ · Exact day: 1975-05-01. Leaving the month and day out is fine." The chips can be overridden with `NEXT_PUBLIC_DATE_QUICKPICKS` |
| geo_point | A map (click to set the point), **[Use my GPS]**, and **Latitude** / **Longitude** text boxes. If the map fails: "Map unavailable; use coordinates below." |
| boolean | Switch with "Yes" / "No" |
| number / float | Number box. If bounds exist: "Between X and Y" |

Each question can also show: a ✨ **AI suggest** button (signed-in users, every type), description text, "Example: …", a length/range hint, a ⓘ help tooltip, and a required ✱. Errors appear after the field is touched or after Submit is tried.

### 3.3 Question asked on every form — "What's your source for this?"
Shown next to Submit. It is not inside a section.
- Help: "How do you know this? A book, inscription, museum label, interview, a site visit, or your own community knowledge all count. This travels with the record so others can check it."
- Textarea placeholder: "e.g. Inscription on the north wall, read during a visit in March 2026 — or: told to me by the temple guthi"
- Note while empty (amber): "Optional, but records with a source are far more useful to researchers and are easier for reviewers to accept." Once answered: "Thank you — this will be published alongside the record."
- Saved as `source_citation`. Never required.

### 3.4 Conditional and URL-driven behaviour
| Trigger | Effect |
|---|---|
| `?expert=1` | Shows the hidden questions **Linked claims** (`has_assertion`) and **Expert conclusion note** (`crminf_conclusion`), and the ontology URI hints |
| `?id=<id>` | Edit mode: loads the record, the button reads "Save changes", and **Clear** is disabled |
| `?ce=<culturalEntityId>` | Adds the card **"Scan a source document (optional)"**: **File** (PDF or image) → [Upload & run OCR] → "Detected suggestions" → [Apply suggestions to empty fields]. Applied fields show an OCR confidence badge |
| `?project=<slug>` | Banner "Contributing to project: <title>" with [Back to workspace]. After submit the record is linked to the project. The questions themselves do not change |
| `?ocrDoc=<id>` | Prefills the fields accepted in the project OCR drawer |
| `?ingestionHandoff=1` | Merges hints from the document-ingestion wizard into empty fields |
| `?resume=…&pickRole=…` | Return trip from an "Add new X (full form)" detour |

### 3.5 Submit
- Buttons: **Clear** (dialog "Clear all fields? — All entered data on this form will be removed. This cannot be undone.") and **Submit contribution**. When signed out the button reads "Sign In to Submit".
- Confirm dialog: "Submit this contribution?" — "You are about to submit <a type>. Reviewers will check it before it is published…" → [Submit]
- Success toast: "<name>" submitted — "Reviewers will check it before publication. Track status and notes under My contributions." Then a redirect to `/knowledge/<type>`, or to the project or workflow.

---

## 4. Every question, per contribution type (generic form)

Legend: ✱ = required. **Input** is the control from §3.2. "→ picks X records (`endpoint`)" names the record type being searched; **`(None)` means the picker is broken (F1)**. Every form ends with the §3.3 source question.

### Something else — `entity`

- **Route:** `/contribute/cultural-entity` → redirects to `/contribute/entity`
- **Form title / card header:** “About this something else”  ·  ontology class: Cultural Entity (`heritageGraph:CulturalEntity`)
- **Hub description:** Use this when your heritage item isn’t clearly a temple, person, festival, or other listed type.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Category ✱ `category` | Dropdown | Yes | — | Domain category for a cultural entity contribution<br>**Options:** Monument; Artifact; Ritual; Festival; Tradition; Document; Other |
| 3 | Description ✱ `description` | Text | Yes | — | Long-form narrative description |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Building or temple — `structure`

- **Route:** `/contribute/structure`
- **Form title / card header:** “About this building or temple”  ·  ontology class: Architectural Structure (`heritageGraph:ArchitecturalStructure`)
- **Hub description:** Record a building or structure — where it is, its condition, and who looks after it.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Was Produced By Event `was_produced_by_event` | Search & pick | — | — | Event that created this object or structure<br>→ picks **Making or building** records (`/cidoc/productions/`) |
| 4 | Has Current Location `has_current_location` | Search & pick | — | — | Current location of object or structure<br>→ picks **Place** records (`/cidoc/locations/`) · offers “Add new … (full form)” button<br>cardinality None..1 |
| 5 | Has Condition Assessment `has_condition_assessment` | Search & pick | — | Yes | Condition assessment events for this structure<br>→ picks **ConditionAssessment** records (`None` ⚠ broken picker) |
| 6 | Has Component `has_component` | Search & pick | — | Yes | Architectural elements composing structure<br>→ picks **ArchitecturalElement** records (`None` ⚠ broken picker) |
| 7 | Has Architectural Style `has_architectural_style` | Dropdown | — | — | Architectural style classification<br>**Options:** Pagoda; Shikhara; Dome; Chaitya; Stupa |
| 8 | Existence Status `existence_status` | Dropdown | — | — | Current physical status of the structure<br>**Options:** Extant; PartiallyExtant; Destroyed; Lost; Hypothetical; Unknown |
| 9 | Last Known Existence Date `last_known_existence_date` | Date (quick-pick chips + free text) | — | — | Latest date when this structure is documented as existing (ISO 8601) |
| 10 | Destruction Event `destruction_event` | Search & pick | — | — | Event that destroyed this structure (if known)<br>→ picks **DestructionEvent** records (`None` ⚠ broken picker) |
| 11 | Hypothesized Location `hypothesized_location` | Search & pick | — | Yes | Possible locations if the structure is lost<br>→ picks **Place** records (`/cidoc/locations/`) |
| 12 | Mentioned in `documented_in_source` | Search & pick | — | Yes | Where this was written about or recorded.<br>→ picks **Evidence record** records (`/cidoc/data_sources/`) |
| 13 | Managed By Guthi `managed_by_guthi` | Search & pick | — | Yes | Guthi organization managing this structure or ritual<br>→ picks **Guthi** records (`/cidoc/guthis/`) |
| 14 | Linked claims `has_assertion` | Search & pick | — | Yes | Optional expert claims attached to this record.<br>→ picks **Assertion** records (`None` ⚠ broken picker)<br>**Hidden** unless URL has `?expert=1` |
| 15 | Place Coordinates `place_coordinates` | Map point (lat/long) | — | — | Coordinates as WKT literal |
| 16 | Participates In Ritual `participates_in_ritual` | Search & pick | — | Yes | Rituals in which this structure participates<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 17 | Has Custody Event `has_custody_event` | Search & pick | — | Yes | Custody transfer events for this structure<br>→ picks **Change of stewardship** records (`/cidoc/transfers_of_custody/`) |
| 18 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Painting or statue — `iconography`

- **Route:** `/contribute/iconography`
- **Form title / card header:** “About this painting or statue”  ·  ontology class: Iconographic Object (`heritageGraph:IconographicObject`)
- **Hub description:** Document a painting, murti, or sacred image and what (or who) it shows.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Depicts Deity `depicts_deity` | Search & pick | — | Yes | Deity depicted iconographically (not cultic presence)<br>→ picks **Deity** records (`/cidoc/deities/`) |
| 4 | Was Produced By Event `was_produced_by_event` | Search & pick | — | — | Event that created this object or structure<br>→ picks **Making or building** records (`/cidoc/productions/`) |
| 5 | Participates In Ritual `participates_in_ritual` | Search & pick | — | Yes | Rituals in which this structure participates<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 6 | Has Current Location `has_current_location` | Search & pick | — | — | Current location of object or structure<br>→ picks **Place** records (`/cidoc/locations/`) · offers “Add new … (full form)” button |
| 7 | Used By `used_by` | Search & pick | — | Yes | Actor(s) who use, handle, or are responsible for this object in ritual contexts<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 8 | Has Condition Assessment `has_condition_assessment` | Search & pick | — | Yes | Condition assessment events for this structure<br>→ picks **ConditionAssessment** records (`None` ⚠ broken picker) |
| 9 | Has Custody Event `has_custody_event` | Search & pick | — | Yes | Custody transfer events for this structure<br>→ picks **Change of stewardship** records (`/cidoc/transfers_of_custody/`) |
| 10 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Monument — `monument`

- **Route:** `/contribute/monument`
- **Form title / card header:** “About this monument”  ·  ontology class: Monument (`heritageGraph:BuddhistMonument`)
- **Hub description:** Add a monument or sacred outdoor structure and how people use it.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Was Produced By Event `was_produced_by_event` | Search & pick | — | — | Event that created this object or structure<br>→ picks **Making or building** records (`/cidoc/productions/`) |
| 4 | Has Current Location `has_current_location` | Search & pick | — | — | Current location of object or structure<br>→ picks **Place** records (`/cidoc/locations/`) · offers “Add new … (full form)” button<br>cardinality None..1 |
| 5 | Has Condition Assessment `has_condition_assessment` | Search & pick | — | Yes | Condition assessment events for this structure<br>→ picks **ConditionAssessment** records (`None` ⚠ broken picker) |
| 6 | Has Component `has_component` | Search & pick | — | Yes | Architectural elements composing structure<br>→ picks **ArchitecturalElement** records (`None` ⚠ broken picker) |
| 7 | Has Architectural Style `has_architectural_style` | Dropdown | — | — | Architectural style classification<br>**Options:** Pagoda; Shikhara; Dome; Chaitya; Stupa |
| 8 | Existence Status `existence_status` | Dropdown | — | — | Current physical status of the structure<br>**Options:** Extant; PartiallyExtant; Destroyed; Lost; Hypothetical; Unknown |
| 9 | Last Known Existence Date `last_known_existence_date` | Date (quick-pick chips + free text) | — | — | Latest date when this structure is documented as existing (ISO 8601) |
| 10 | Destruction Event `destruction_event` | Search & pick | — | — | Event that destroyed this structure (if known)<br>→ picks **DestructionEvent** records (`None` ⚠ broken picker) |
| 11 | Hypothesized Location `hypothesized_location` | Search & pick | — | Yes | Possible locations if the structure is lost<br>→ picks **Place** records (`/cidoc/locations/`) |
| 12 | Mentioned in `documented_in_source` | Search & pick | — | Yes | Where this was written about or recorded.<br>→ picks **Evidence record** records (`/cidoc/data_sources/`) |
| 13 | Managed By Guthi `managed_by_guthi` | Search & pick | — | Yes | Guthi organization managing this structure or ritual<br>→ picks **Guthi** records (`/cidoc/guthis/`) |
| 14 | Linked claims `has_assertion` | Search & pick | — | Yes | Optional expert claims attached to this record.<br>→ picks **Assertion** records (`None` ⚠ broken picker)<br>**Hidden** unless URL has `?expert=1` |
| 15 | Place Coordinates `place_coordinates` | Map point (lat/long) | — | — | Coordinates as WKT literal |
| 16 | Participates In Ritual `participates_in_ritual` | Search & pick | — | Yes | Rituals in which this structure participates<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 17 | Has Custody Event `has_custody_event` | Search & pick | — | Yes | Custody transfer events for this structure<br>→ picks **Change of stewardship** records (`/cidoc/transfers_of_custody/`) |
| 18 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Ritual — `ritual`

- **Route:** `/contribute/ritual`
- **Form title / card header:** “About this ritual”  ·  ontology class: Ritual Event (`heritageGraph:RitualEvent`)
- **Hub description:** Describe a ritual — who performs it, when, where, and for which deity or tradition.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Ritual Type `ritual_type` | Dropdown | — | — | Classification of ritual (puja, jatra, consecration)<br>**Options:** NityaPuja; NaimittikaPuja; KamyaPuja; Abhisheka; Homa; Bhajan; Yagna; Vrata; Jatra; ChariotProcession; MaskedPerformance; RitualConsecration; ProcessionRitual; InstallationRitual; DeinstallationRitual; ReturningRitual; Circumambulation; RelicTour; ProcessionalMovement |
| 4 | Ritual On Structure `ritual_on_structure` | Search & pick | — | — | Ritual occurs at specific temple or monument<br>→ picks **PhysicalHeritageThing** records (`None` ⚠ broken picker) |
| 5 | Took Place At `took_place_at` | Search & pick | — | — | Place where the event occurred<br>→ picks **Place** records (`/cidoc/locations/`) |
| 6 | Had Participant `had_participant` | Search & pick | — | Yes | Actor(s) participating in this period, situation or ritual without carrying it out (e.g. the girl holding a Kumari tenure, or the Kumari in a chariot procession).<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 7 | Lunar Date Tithi `lunar_date_tithi` | Text | — | — | Lunar day (Tithi) for ritual timing |
| 8 | Recurrence Pattern `recurrence_pattern` | Text | — | — | Frequency of recurring ritual (e.g., annual, monthly) |
| 9 | Invokes Deity `invokes_deity` | Search & pick | — | Yes | Deity invoked or made present through ritual<br>→ picks **Deity** records (`/cidoc/deities/`) |
| 10 | Carried Out By `carried_out_by` | Search & pick | — | Yes | Actor(s) who performed this event<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 11 | Performed By Group `performed_by_group` | Search & pick | — | Yes | Group (Guthi, caste) responsible for ritual<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 12 | Is Part Of Festival `is_part_of_festival` | Search & pick | — | — | Larger festival this ritual is part of<br>→ picks **Festival** records (`/cidoc/festivals/`) |
| 13 | Managed By Guthi `managed_by_guthi` | Search & pick | — | Yes | Guthi organization managing this structure or ritual<br>→ picks **Guthi** records (`/cidoc/guthis/`) |
| 14 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| 15 | Linked claims `has_assertion` | Search & pick | — | Yes | Optional expert claims attached to this record.<br>→ picks **Assertion** records (`None` ⚠ broken picker)<br>**Hidden** unless URL has `?expert=1` |
| 16 | Occurs Before `occurs_before` | Search & pick | — | — | Points to the next ritual in the canonical sequence.<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 17 | Occurs After `occurs_after` | Search & pick | — | — | Points to the prerequisite ritual.<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 18 | Materials used `used_materials` | Search & pick | — | Yes | What it was made from (wood, brick, metal, etc.).<br>→ picks **Material** records (`None` ⚠ broken picker) |
| 19 | Places on the route `route_places` | Search & pick | — | Yes | Stops or neighbourhoods along a procession or journey.<br>→ picks **Place** records (`/cidoc/locations/`) |
| 20 | Start Place `start_place` | Search & pick | — | — | Starting location of movement ritual<br>→ picks **Place** records (`/cidoc/locations/`) |
| 21 | End Place `end_place` | Search & pick | — | — | Ending location of movement ritual<br>→ picks **Place** records (`/cidoc/locations/`) |
| 22 | Route Description `route_description` | Text | — | — | Text description of the procession route |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Festival — `festival`

- **Route:** `/contribute/festival`
- **Form title / card header:** “About this festival”  ·  ontology class: Festival (`heritageGraph:Festival`)
- **Hub description:** Record a community festival or procession and the rituals that make it up.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Includes Ritual Event `includes_ritual_event` | Search & pick | — | Yes | Component rituals of festival<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 2 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 3 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 4 | Ritual Type `ritual_type` | Dropdown | — | — | Classification of ritual (puja, jatra, consecration)<br>**Options:** NityaPuja; NaimittikaPuja; KamyaPuja; Abhisheka; Homa; Bhajan; Yagna; Vrata; Jatra; ChariotProcession; MaskedPerformance; RitualConsecration; ProcessionRitual; InstallationRitual; DeinstallationRitual; ReturningRitual; Circumambulation; RelicTour; ProcessionalMovement |
| 5 | Ritual On Structure `ritual_on_structure` | Search & pick | — | — | Ritual occurs at specific temple or monument<br>→ picks **PhysicalHeritageThing** records (`None` ⚠ broken picker) |
| 6 | Took Place At `took_place_at` | Search & pick | — | — | Place where the event occurred<br>→ picks **Place** records (`/cidoc/locations/`) |
| 7 | Had Participant `had_participant` | Search & pick | — | Yes | Actor(s) participating in this period, situation or ritual without carrying it out (e.g. the girl holding a Kumari tenure, or the Kumari in a chariot procession).<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 8 | Lunar Date Tithi `lunar_date_tithi` | Text | — | — | Lunar day (Tithi) for ritual timing |
| 9 | Recurrence Pattern `recurrence_pattern` | Text | — | — | Frequency of recurring ritual (e.g., annual, monthly) |
| 10 | Invokes Deity `invokes_deity` | Search & pick | — | Yes | Deity invoked or made present through ritual<br>→ picks **Deity** records (`/cidoc/deities/`) |
| 11 | Carried Out By `carried_out_by` | Search & pick | — | Yes | Actor(s) who performed this event<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 12 | Performed By Group `performed_by_group` | Search & pick | — | Yes | Group (Guthi, caste) responsible for ritual<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 13 | Is Part Of Festival `is_part_of_festival` | Search & pick | — | — | Larger festival this ritual is part of<br>→ picks **Festival** records (`/cidoc/festivals/`) |
| 14 | Managed By Guthi `managed_by_guthi` | Search & pick | — | Yes | Guthi organization managing this structure or ritual<br>→ picks **Guthi** records (`/cidoc/guthis/`) |
| 15 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| 16 | Linked claims `has_assertion` | Search & pick | — | Yes | Optional expert claims attached to this record.<br>→ picks **Assertion** records (`None` ⚠ broken picker)<br>**Hidden** unless URL has `?expert=1` |
| 17 | Occurs Before `occurs_before` | Search & pick | — | — | Points to the next ritual in the canonical sequence.<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 18 | Occurs After `occurs_after` | Search & pick | — | — | Points to the prerequisite ritual.<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 19 | Materials used `used_materials` | Search & pick | — | Yes | What it was made from (wood, brick, metal, etc.).<br>→ picks **Material** records (`None` ⚠ broken picker) |
| 20 | Places on the route `route_places` | Search & pick | — | Yes | Stops or neighbourhoods along a procession or journey.<br>→ picks **Place** records (`/cidoc/locations/`) |
| 21 | Start Place `start_place` | Search & pick | — | — | Starting location of movement ritual<br>→ picks **Place** records (`/cidoc/locations/`) |
| 22 | End Place `end_place` | Search & pick | — | — | Ending location of movement ritual<br>→ picks **Place** records (`/cidoc/locations/`) |
| 23 | Route Description `route_description` | Text | — | — | Text description of the procession route |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Making or building — `production`

- **Route:** `/contribute/production`
- **Form title / card header:** “About this making or building”  ·  ontology class: Production Event (`crm:E12_Production`)
- **Hub description:** Document the making of a structure, murti, or artwork — who made it, where, and when.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Produced Object ✱ `produced_object` | Search & pick | Yes | — | Object produced by this production event<br>→ picks **PhysicalHeritageThing** records (`None` ⚠ broken picker) |
| 3 | Carried Out By `carried_out_by` | Search & pick | — | Yes | Actor(s) who performed this event<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 4 | Used Technique `used_technique` | Search & pick | — | Yes | Craft technique used in production<br>→ picks **Technique** records (`None` ⚠ broken picker) |
| 5 | Took Place At `took_place_at` | Search & pick | — | — | Place where the event occurred<br>→ picks **Place** records (`/cidoc/locations/`) |
| 6 | Commissioned By `commissioned_by` | Search & pick | — | Yes | Person or group who commissioned production<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 7 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| 8 | Linked claims `has_assertion` | Search & pick | — | Yes | Optional expert claims attached to this record.<br>→ picks **Assertion** records (`None` ⚠ broken picker)<br>**Hidden** unless URL has `?expert=1` |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Consecration — `consecration`

- **Route:** `/contribute/consecration`
- **Form title / card header:** “About this consecration”  ·  ontology class: Consecration (`heritageGraph:Consecration`)
- **Hub description:** Record the ritual that activates or consecrates a sacred object.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Consecrated Object ✱ `consecrated_object` | Search & pick | Yes | — | Murti employed in (and transformed by) the consecration ritual<br>→ picks **Murti** records (`None` ⚠ broken picker) |
| 3 | Carried Out By `carried_out_by` | Search & pick | — | Yes | Actor(s) who performed this event<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 4 | Took Place At `took_place_at` | Search & pick | — | — | Place where the event occurred<br>→ picks **Place** records (`/cidoc/locations/`) |
| 5 | Makes Deity Present `makes_deity_present` | Search & pick | — | — | Deity made present through consecration<br>→ picks **Deity** records (`/cidoc/deities/`) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Enshrinement — `enshrinement`

- **Route:** `/contribute/enshrinement`
- **Form title / card header:** “About this enshrinement”  ·  ontology class: Enshrinement (`heritageGraph:Enshrinement`)
- **Hub description:** Document when a murti or symbol was installed inside a temple or shrine.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Enshrined Deity ✱ `enshrined_deity` | Search & pick | Yes | Yes | Deity installed through enshrinement<br>→ picks **Deity** records (`/cidoc/deities/`) |
| 3 | Enshrined In Structure ✱ `enshrined_in_structure` | Search & pick | Yes | — | Temple where deity was enshrined<br>→ picks **Temple** records (`None` ⚠ broken picker) |
| 4 | Carried Out By `carried_out_by` | Search & pick | — | Yes | Actor(s) who performed this event<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 5 | Took Place At `took_place_at` | Search & pick | — | — | Place where the event occurred<br>→ picks **Place** records (`/cidoc/locations/`) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Change of stewardship — `transfer_of_custody`

- **Route:** `/contribute/transfer-of-custody`
- **Form title / card header:** “About this change of stewardship”  ·  ontology class: Transfer of Custody (`crm:E10_Transfer_of_Custody`)
- **Hub description:** Record when care of a temple, ritual, or object moved from one steward to another.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Transferred Object ✱ `transferred_object` | Search & pick | Yes | — | Object transferred in custody event<br>→ picks **PhysicalHeritageThing** records (`None` ⚠ broken picker) |
| 3 | Transferred From Actor `transferred_from_actor` | Search & pick | — | — | Previous custodian<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 4 | Transferred To Actor `transferred_to_actor` | Search & pick | — | — | New custodian (person or group)<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 5 | Transferred To Guthi `transferred_to_guthi` | Search & pick | — | — | New custodian (Guthi)<br>→ picks **Guthi** records (`/cidoc/guthis/`) |
| 6 | Took Place At `took_place_at` | Search & pick | — | — | Place where the event occurred<br>→ picks **Place** records (`/cidoc/locations/`) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Historical event — `event`

- **Route:** `/contribute/event`
- **Form title / card header:** “About this historical event”  ·  ontology class: Historical Event (`heritageGraph:HistoricalEvent`)
- **Hub description:** Log a historical event that affected heritage places or practices.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Took Place At `took_place_at` | Search & pick | — | — | Place where the event occurred<br>→ picks **Place** records (`/cidoc/locations/`) |
| 4 | Architectural Structures `architectural_structures` | Search & pick | — | Yes | Heritage structures affected by or present during this historical event<br>→ picks **Building or temple** records (`/cidoc/structures/`) |
| 5 | Includes Ritual Event `includes_ritual_event` | Search & pick | — | Yes | Component rituals of festival<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Living Goddess tenure — `kumari_tenure`

- **Route:** `/contribute/kumari-tenure`
- **Form title / card header:** “About this living goddess tenure”  ·  ontology class: Kumari Tenure (`crm:E4_Period`)
- **Hub description:** Document a Kumari’s tenure — the person, residence, and supporting community.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Name of this tenure period (e.g., 'Kumari Samita Bajracharya Tenure 2015-2023') |
| 2 | Had Participant ✱ `had_participant` | Search & pick | Yes | Yes | The girl serving as Living Goddess during this period<br>→ picks **Person** records (`/cidoc/persons/`)<br>cardinality 1..1 |
| 3 | Embodied Deity ✱ `embodied_deity` | Search & pick | Yes | — | Deity believed to be present in this person (e.g., Taleju, Kumari Devi)<br>→ picks **Deity** records (`/cidoc/deities/`)<br>cardinality 1..1 |
| 4 | Residence Structure ✱ `residence_structure` | Search & pick | Yes | — | God-house where Living Goddess resides (e.g., Kumari Ghar)<br>→ picks **Building or temple** records (`/cidoc/structures/`)<br>cardinality 1..1 |
| 5 | Supported By Institution `supported_by_institution` | Search & pick | — | Yes | Guthi or state body providing economic/ritual support during tenure<br>→ picks **Guthi** records (`/cidoc/guthis/`) |
| 6 | Has Retirement Event `has_retirement_event` | Search & pick | — | — | Retirement event that ended this Living Goddess tenure<br>→ picks **Living Goddess retirement** records (`/cidoc/kumari_retirements/`) |
| 7 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Living Goddess selection — `kumari_selection`

- **Route:** `/contribute/kumari-selection`
- **Form title / card header:** “About this living goddess selection”  ·  ontology class: Kumari Selection (`heritageGraph:LivingGoddessSelection`)
- **Hub description:** Document the selection process for a Living Goddess.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Name of selection event |
| 2 | Selected Person ✱ `selected_person` | Search & pick | Yes | — | Girl selected to become Living Goddess<br>→ picks **Person** records (`/cidoc/persons/`)<br>cardinality 1..1 |
| 3 | Initiated Tenure ✱ `initiated_tenure` | Search & pick | Yes | — | Living Goddess tenure that this selection event initiated<br>→ picks **Living Goddess tenure** records (`/cidoc/kumari_tenures/`)<br>cardinality 1..1 |
| 4 | Carried Out By `carried_out_by` | Search & pick | — | Yes | Actor(s) who performed this event<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 5 | Performed By Group `performed_by_group` | Search & pick | — | Yes | Group (Guthi, caste) responsible for ritual<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 6 | Took Place At `took_place_at` | Search & pick | — | — | Place where the event occurred<br>→ picks **Place** records (`/cidoc/locations/`) |
| 7 | Selection Criteria Met `selection_criteria_met` | Text | — | Yes | List of selection criteria verified |
| 8 | Has Provenance Assertion `has_provenance_assertion` | Search & pick | — | Yes | Sourced statements about this item — who claimed what, and where it is documented. Optional for most contributors.<br>ⓘ A provenance assertion is a single sourced claim about this item (for example: 'Built in 1427, according to Slusser 1982'). You can leave this empty — reviewers and curators usually add assertions during review. Add one only if you have a specific source to cite.<br>*Example:* Founded in the 17th century (source: National Archives, ref. 2014/231)<br>→ picks **A claim with evidence** records (`/cidoc/assertions/`) |
| 9 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| 10 | Is Critical For Festival `is_critical_for_festival` | Yes/No switch | — | — | Whether this ritual is essential for the festival's completion |
| 11 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 12 | Ritual Type `ritual_type` | Dropdown | — | — | Classification of ritual (puja, jatra, consecration)<br>**Options:** NityaPuja; NaimittikaPuja; KamyaPuja; Abhisheka; Homa; Bhajan; Yagna; Vrata; Jatra; ChariotProcession; MaskedPerformance; RitualConsecration; ProcessionRitual; InstallationRitual; DeinstallationRitual; ReturningRitual; Circumambulation; RelicTour; ProcessionalMovement |
| 13 | Ritual On Structure `ritual_on_structure` | Search & pick | — | — | Ritual occurs at specific temple or monument<br>→ picks **PhysicalHeritageThing** records (`None` ⚠ broken picker) |
| 14 | Had Participant `had_participant` | Search & pick | — | Yes | Actor(s) participating in this period, situation or ritual without carrying it out (e.g. the girl holding a Kumari tenure, or the Kumari in a chariot procession).<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 15 | Lunar Date Tithi `lunar_date_tithi` | Text | — | — | Lunar day (Tithi) for ritual timing |
| 16 | Recurrence Pattern `recurrence_pattern` | Text | — | — | Frequency of recurring ritual (e.g., annual, monthly) |
| 17 | Invokes Deity `invokes_deity` | Search & pick | — | Yes | Deity invoked or made present through ritual<br>→ picks **Deity** records (`/cidoc/deities/`) |
| 18 | Is Part Of Festival `is_part_of_festival` | Search & pick | — | — | Larger festival this ritual is part of<br>→ picks **Festival** records (`/cidoc/festivals/`) |
| 19 | Managed By Guthi `managed_by_guthi` | Search & pick | — | Yes | Guthi organization managing this structure or ritual<br>→ picks **Guthi** records (`/cidoc/guthis/`) |
| 20 | Linked claims `has_assertion` | Search & pick | — | Yes | Optional expert claims attached to this record.<br>→ picks **Assertion** records (`None` ⚠ broken picker)<br>**Hidden** unless URL has `?expert=1` |
| 21 | Occurs Before `occurs_before` | Search & pick | — | — | Points to the next ritual in the canonical sequence.<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 22 | Occurs After `occurs_after` | Search & pick | — | — | Points to the prerequisite ritual.<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 23 | Materials used `used_materials` | Search & pick | — | Yes | What it was made from (wood, brick, metal, etc.).<br>→ picks **Material** records (`None` ⚠ broken picker) |
| 24 | Places on the route `route_places` | Search & pick | — | Yes | Stops or neighbourhoods along a procession or journey.<br>→ picks **Place** records (`/cidoc/locations/`) |
| 25 | Start Place `start_place` | Search & pick | — | — | Starting location of movement ritual<br>→ picks **Place** records (`/cidoc/locations/`) |
| 26 | End Place `end_place` | Search & pick | — | — | Ending location of movement ritual<br>→ picks **Place** records (`/cidoc/locations/`) |
| 27 | Route Description `route_description` | Text | — | — | Text description of the procession route |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Living Goddess retirement — `kumari_retirement`

- **Route:** `/contribute/kumari-retirement`
- **Form title / card header:** “About this living goddess retirement”  ·  ontology class: Kumari Retirement (`heritageGraph:LivingGoddessRetirement`)
- **Hub description:** Record when a Living Goddess tenure formally ended.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Name of retirement event |
| 2 | Ended Tenure Of ✱ `ended_tenure_of` | Search & pick | Yes | — | The Living Goddess tenure that this event terminated<br>→ picks **Living Goddess tenure** records (`/cidoc/kumari_tenures/`)<br>cardinality 1..1 |
| 3 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 4 | Carried Out By `carried_out_by` | Search & pick | — | Yes | Priests or officials who performed the retirement ritual<br>→ picks **Person** records (`/cidoc/persons/`) |
| 5 | Performed By Group `performed_by_group` | Search & pick | — | Yes | Group (Guthi, caste) responsible for ritual<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 6 | Took Place At `took_place_at` | Search & pick | — | — | Where the retirement ceremony occurred<br>→ picks **Place** records (`/cidoc/locations/`) |
| 7 | Has Provenance Assertion `has_provenance_assertion` | Search & pick | — | Yes | Sourced statements about this item — who claimed what, and where it is documented. Optional for most contributors.<br>ⓘ A provenance assertion is a single sourced claim about this item (for example: 'Built in 1427, according to Slusser 1982'). You can leave this empty — reviewers and curators usually add assertions during review. Add one only if you have a specific source to cite.<br>*Example:* Founded in the 17th century (source: National Archives, ref. 2014/231)<br>→ picks **A claim with evidence** records (`/cidoc/assertions/`) |
| 8 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| 9 | Ritual Type `ritual_type` | Dropdown | — | — | Classification of ritual (puja, jatra, consecration)<br>**Options:** NityaPuja; NaimittikaPuja; KamyaPuja; Abhisheka; Homa; Bhajan; Yagna; Vrata; Jatra; ChariotProcession; MaskedPerformance; RitualConsecration; ProcessionRitual; InstallationRitual; DeinstallationRitual; ReturningRitual; Circumambulation; RelicTour; ProcessionalMovement |
| 10 | Ritual On Structure `ritual_on_structure` | Search & pick | — | — | Ritual occurs at specific temple or monument<br>→ picks **PhysicalHeritageThing** records (`None` ⚠ broken picker) |
| 11 | Had Participant `had_participant` | Search & pick | — | Yes | Actor(s) participating in this period, situation or ritual without carrying it out (e.g. the girl holding a Kumari tenure, or the Kumari in a chariot procession).<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 12 | Lunar Date Tithi `lunar_date_tithi` | Text | — | — | Lunar day (Tithi) for ritual timing |
| 13 | Recurrence Pattern `recurrence_pattern` | Text | — | — | Frequency of recurring ritual (e.g., annual, monthly) |
| 14 | Invokes Deity `invokes_deity` | Search & pick | — | Yes | Deity invoked or made present through ritual<br>→ picks **Deity** records (`/cidoc/deities/`) |
| 15 | Is Part Of Festival `is_part_of_festival` | Search & pick | — | — | Larger festival this ritual is part of<br>→ picks **Festival** records (`/cidoc/festivals/`) |
| 16 | Managed By Guthi `managed_by_guthi` | Search & pick | — | Yes | Guthi organization managing this structure or ritual<br>→ picks **Guthi** records (`/cidoc/guthis/`) |
| 17 | Linked claims `has_assertion` | Search & pick | — | Yes | Optional expert claims attached to this record.<br>→ picks **Assertion** records (`None` ⚠ broken picker)<br>**Hidden** unless URL has `?expert=1` |
| 18 | Occurs Before `occurs_before` | Search & pick | — | — | Points to the next ritual in the canonical sequence.<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 19 | Occurs After `occurs_after` | Search & pick | — | — | Points to the prerequisite ritual.<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 20 | Materials used `used_materials` | Search & pick | — | Yes | What it was made from (wood, brick, metal, etc.).<br>→ picks **Material** records (`None` ⚠ broken picker) |
| 21 | Places on the route `route_places` | Search & pick | — | Yes | Stops or neighbourhoods along a procession or journey.<br>→ picks **Place** records (`/cidoc/locations/`) |
| 22 | Start Place `start_place` | Search & pick | — | — | Starting location of movement ritual<br>→ picks **Place** records (`/cidoc/locations/`) |
| 23 | End Place `end_place` | Search & pick | — | — | Ending location of movement ritual<br>→ picks **Place** records (`/cidoc/locations/`) |
| 24 | Route Description `route_description` | Text | — | — | Text description of the procession route |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Deity — `deity`

- **Route:** `/contribute/deity`
- **Form title / card header:** “About this deity”  ·  ontology class: Deity (`heritageGraph:Deity`)
- **Hub description:** Add a deity with tradition, other names, and links to art or temples.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Has Religious Tradition `has_religious_tradition` | Search & pick | — | Yes | Religious tradition(s) within which this deity is venerated, or which use this religious structure<br>→ picks **Tradition** records (`/cidoc/traditions/`) |
| 4 | Is Depicted In `is_depicted_in` | Search & pick | — | Yes | Iconographic objects (murti, paubha) in which this deity is depicted.<br>→ picks **Painting or statue** records (`/cidoc/iconographic_objects/`) |
| 5 | Is Invoked In Ritual `is_invoked_in_ritual` | Search & pick | — | Yes | Rituals where this deity is invoked<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 6 | Is Enshrined Through Event `is_enshrined_through_event` | Search & pick | — | Yes | Events where this deity was enshrined<br>→ picks **Enshrinement** records (`/cidoc/enshrinements/`) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Shared deity names — `syncretism`

- **Route:** `/contribute/syncretism`
- **Form title / card header:** “About this shared deity names”  ·  ontology class: Syncretic Relationship (`heritageGraph:SyncreticRelationship`)
- **Hub description:** Link deities that communities treat as the same (for example Avalokiteshvara and Matsyendranath).
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name `name` | Text | — | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Assigned To Deity ✱ `assigned_to_deity` | Search & pick | Yes | — | The deity instance that is the subject of the syncretic claim.<br>→ picks **Deity** records (`/cidoc/deities/`) |
| 4 | Assigned Equivalent ✱ `assigned_equivalent` | Search & pick | Yes | Yes | The deity or sacred figure being identified as equivalent to the primary deity.<br>→ picks **Deity** records (`/cidoc/deities/`) |
| 5 | Syncretic Type `syncretic_type` | Dropdown | — | — | The typological nature of the syncretism (e.g., Ontological Identity, Functional Overlap, Iconographic Similarity).<br>**Options:** Equivalence; Appropriation; Fusion; Historical |
| 6 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| 7 | Mentioned in `documented_in_source` | Search & pick | — | Yes | Where this was written about or recorded.<br>→ picks **Evidence record** records (`/cidoc/data_sources/`) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Guthi — `guthi`

- **Route:** `/contribute/guthi`
- **Form title / card header:** “About this guthi”  ·  ontology class: Guthi (`heritageGraph:Guthi`)
- **Hub description:** Register a Guthi — what it manages and who belongs to it.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Guthi Type ✱ `guthi_type` | Dropdown | Yes | — | Type of Guthi (Si, Jatra, Temple)<br>**Options:** SiGuthi; JatraGuthi; PujaGuthi; TempleGuthi; NashaGuthi; SanaGuthi; SanGuthi; RajGuthi |
| 4 | Performs Ritual `performs_ritual` | Search & pick | — | Yes | Rituals performed by this Guthi<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 5 | Holds Custody Of `holds_custody_of` | Search & pick | — | Yes | Structures under Guthi custodianship<br>→ picks **Building or temple** records (`/cidoc/structures/`) |
| 6 | Has Membership `has_membership` | Search & pick | — | Yes | Members of Guthi organization<br>→ picks **Person** records (`/cidoc/persons/`) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Person — `person`

- **Route:** `/contribute/person`
- **Form title / card header:** “About this person”  ·  ontology class: Historical Person (`crm:E21_Person`)
- **Hub description:** Record a historical person and their role in heritage.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Birth Timespan `birth_timespan` | Search & pick | — | — | Person's birth timespan<br>→ picks **TimeSpan** records (`None` ⚠ broken picker) |
| 4 | Death Timespan `death_timespan` | Search & pick | — | — | Person's death timespan<br>→ picks **TimeSpan** records (`None` ⚠ broken picker) |
| 5 | Member Of Group `member_of_group` | Search & pick | — | Yes | Groups this person belongs to<br>→ picks **Guthi** records (`/cidoc/guthis/`) |
| 6 | Carried Out Activity `carried_out_activity` | Search & pick | — | Yes | Activities performed by this actor<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 7 | Institutional Affiliation `institutional_affiliation` | Text | — | — | Institutional affiliation (e.g., Tribhuvan University, Nepal Heritage Society) |
| 8 | Expertise Area `expertise_area` | Text | — | Yes | Areas of expertise (e.g., Lichhavi inscriptions, Sanskrit epigraphy, Newari archaeology) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Community group — `caste_group`

- **Route:** `/contribute/caste-group`
- **Form title / card header:** “About this community group”  ·  ontology class: Caste Group (`heritageGraph:CasteGroup`)
- **Hub description:** Document a community group known for particular ritual or craft duties.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 3 | Traditional Role `traditional_role` | Text | — | — | Hereditary occupation or ritual duty |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Place — `location`

- **Route:** `/contribute/location`
- **Form title / card header:** “About this place”  ·  ontology class: Place / Location (`crm:E53_Place`)
- **Hub description:** Add a place where heritage structures stand or events happen.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Place Coordinates `place_coordinates` | Map point (lat/long) | — | — | Coordinates as WKT literal |
| 3 | Place Type `place_type` | Text | — | — | Type of place (city, village, region), free text |
| 4 | Contains Structure `contains_structure` | Search & pick | — | Yes | Structures located in this place<br>→ picks **Building or temple** records (`/cidoc/structures/`) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Historical period — `period`

- **Route:** `/contribute/period`
- **Form title / card header:** “About this historical period”  ·  ontology class: Historical Period (`heritageGraph:HistoricalPeriod`)
- **Hub description:** Define a time period used to date heritage.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Calendar system — `calendar`

- **Route:** `/contribute/calendar`
- **Form title / card header:** “About this calendar system”  ·  ontology class: Calendar System (`heritageGraph:CalendarSystem`)
- **Hub description:** Register a calendar system used in sources or inscriptions.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Epoch Date Gregorian `epoch_date_gregorian` | Text | — | — | The start date of this calendar era in Gregorian ISO format. |
| 3 | Is Primary For Tradition `is_primary_for_tradition` | Search & pick | — | Yes | Religious tradition(s) that primarily use this calendar system (e.g., Bikram Sambat for Hindu, Nepal Sambat for Newar Buddhist)<br>→ picks **Tradition** records (`/cidoc/traditions/`) |
| 4 | Year Offset From Gregorian `year_offset_from_gregorian` | Number | — | — | Mathematical offset to convert to Common Era (e.g., +57 for BS). |
| 5 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Tradition — `tradition`

- **Route:** `/contribute/tradition`
- **Form title / card header:** “About this tradition”  ·  ontology class: Tradition (`heritageGraph:ReligiousTradition`)
- **Hub description:** Record a tradition or practice and how it connects to places or objects.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Book or document — `source`

- **Route:** `/contribute/source`
- **Form title / card header:** “About this book or document”  ·  ontology class: Source / Document (`heritageGraph:InformationObject`)
- **Hub description:** Add a book, inscription, interview, or other document you cite as evidence.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Is About `is_about` | Search & pick | — | Yes | Heritage entity or event described by this information object.<br>→ picks **AssertionSubject** records (`None` ⚠ broken picker) |
| 3 | Source or document `was_documented_by` | Search & pick | — | Yes | Book, inscription, oral history, or other evidence for this record.<br>ⓘ Pick an existing source, or leave blank if you will add one later.<br>→ picks **DocumentationActivity** records (`None` ⚠ broken picker) |
| 4 | Source Language `source_language` | Text | — | — | Language of the source material |
| 5 | Source Type `source_type` | Text | — | — | Type of source: Manuscript, Inscription, FieldSurvey, PublishedBook, Archive, MuseumCollection, OralHistoryInterview, etc. |
| 6 | Archival Location `archival_location` | Text | — | — | Where stored (e.g., National Museum Kathmandu, British Library, URL) |
| 7 | Datacite Identifier `datacite_identifier` | Text | — | — | Persistent identifier for the source (DOI, archive ID, catalog number) |
| 8 | Datacite Identifier Type `datacite_identifier_type` | Text | — | — | Type of identifier (DOI, ISBN, Handle, LocalArchiveID) |
| 9 | Datacite Creator `datacite_creator` | Search & pick | — | Yes | Person or organization primarily responsible for creating the source<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 10 | Datacite Publisher `datacite_publisher` | Search & pick | — | — | Entity responsible for making the source available<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 11 | Datacite Resource Type `datacite_resource_type` | Text | — | — | High-level DataCite resource type (Dataset, Text, Image, Audio, Interview) |
| 12 | Publication Timespan `publication_timespan` | Search & pick | — | — | When source was published<br>→ picks **TimeSpan** records (`None` ⚠ broken picker) |
| 13 | Source Citation `source_citation` | Text | — | — | Formal citation of source |
| 14 | Source Url `source_url` | Text | — | — | URL or digital identifier for source |
| 15 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### Evidence record — `data_source`

- **Route:** `/contribute/data-source`
- **Note:** the hub card for this type goes to the bespoke upload page (§5), not to this generic form. This registry form exists in the schema but has no `/contribute/...` page of its own.
- **Form title / card header:** “About this evidence record”  ·  ontology class: Data Source (`heritageGraph:DataSource`)
- **Hub description:** Register evidence you will attach when proposing links between records or making claims.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Name ✱ `name` | Text | Yes | — | Primary name or label |
| 2 | Datacite Identifier `datacite_identifier` | Text | — | — | Persistent identifier for the source (DOI, archive ID, catalog number) |
| 3 | Datacite Identifier Type `datacite_identifier_type` | Text | — | — | Type of identifier (DOI, ISBN, Handle, LocalArchiveID) |
| 4 | Datacite Creator `datacite_creator` | Search & pick | — | Yes | Person or organization primarily responsible for creating the source<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 5 | Datacite Publisher `datacite_publisher` | Search & pick | — | — | Entity responsible for making the source available<br>→ picks **Actor** records (`None` ⚠ broken picker) |
| 6 | Datacite Resource Type `datacite_resource_type` | Text | — | — | High-level DataCite resource type (Dataset, Text, Image, Audio, Interview) |
| 7 | Publication Timespan `publication_timespan` | Search & pick | — | — | When source was published<br>→ picks **TimeSpan** records (`None` ⚠ broken picker) |
| 8 | Source Citation `source_citation` | Text | — | — | Formal citation of source |
| 9 | Source Url `source_url` | Text | — | — | URL or digital identifier for source |
| 10 | Source Language `source_language` | Text | — | — | Language of the source material |
| 11 | Note `note` | Text | — | — | Free-text note (description, reason, verification notes) |
| 12 | Source Type `source_type` | Text | — | — | Type of source: Manuscript, Inscription, FieldSurvey, PublishedBook, Archive, MuseumCollection, OralHistoryInterview, etc. |
| 13 | Archival Location `archival_location` | Text | — | — | Where stored (e.g., National Museum Kathmandu, British Library, URL) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

### A claim with evidence — `assertion`

- **Route:** `/contribute/assertion`
- **Form title / card header:** “About this a claim with evidence”  ·  ontology class: Heritage Assertion (`crminf:I2_Belief`)
- **Hub description:** State a claim about heritage — what you believe, where you learned it, and how confident you are.
- **Steps:** 1 (section “Basic Information”)

| # | Question (as shown) | Input | Req. | Multi | Help text / example / options |
|---|---|---|---|---|---|
| 1 | Full statement (optional) `assertion_content` | Text | — | — | Write the claim in a full sentence if helpful. |
| 2 | About (place, person, or thing) `asserts_about_entity` | Search & pick | — | — | What heritage item is this claim about?<br>ⓘ Search for an existing record, or create one first.<br>→ picks **AssertableEntity** records (`None` ⚠ broken picker) |
| 3 | About (event or ritual) `asserts_about_event` | Search & pick | — | — | If the claim is about an event, pick it here.<br>→ picks **Ritual** records (`/cidoc/rituals/`) |
| 4 | Main source `was_derived_from_source` | Search & pick | — | Yes | The evidence that supports this claim.<br>ⓘ Every claim should point to at least one source when you can.<br>→ picks **Evidence record** records (`/cidoc/data_sources/`)<br>cardinality 1..None |
| 5 | Who said this? `was_attributed_to_agent` | Search & pick | — | Yes | Author, priest, scholar, or community member behind the claim.<br>→ picks **Person** records (`/cidoc/persons/`) |
| 6 | How sure are you? `confidence_score` | Decimal | — | — | Your confidence in this claim (0 = unsure, 1 = very sure).<br>ⓘ If you are not sure, use a lower number. Reviewers will see this.<br>range 0–1 |
| 7 | Data Quality Note `data_quality_note` | Text | — | — | Notes on data quality, completeness, or uncertainty |
| 8 | Reconciliation Status `reconciliation_status` | Text | — | — | Status of multi-source reconciliation (confirmed, conflicting, unverified) |
| 9 | Why do you believe this? `justification_note` | Text | — | — | A short note for reviewers — how you know, or who told you. |
| 10 | Expert conclusion note `crminf_conclusion` | Text | — | — | Optional technical conclusion for specialists.<br>**Hidden** unless URL has `?expert=1` |
| 11 | What are you claiming? ✱ `asserted_property` | Text | Yes | — | Short name for the fact (for example: founding year, patron deity).<br>ⓘ Use everyday words. Example: “Founded in” or “Honours the deity”. |
| 12 | Details of the claim ✱ `asserted_value` | Text | Yes | — | The value or statement you believe is true.<br>ⓘ Example: “1647 CE” or “Matsyendranath”. |
| 13 | Supersedes Assertion `supersedes_assertion` | Search & pick | — | — | Previous assertion that this one revises (version chain A1->A2->A3). Uses prov:wasRevisionOf (a derivation between entities); the latest assertion is the one with no incoming wasRevisionOf. NOTE: prov:invalidated was incorrect here (it is an Activity->Entity relation, not Entity->Entity).<br>→ picks **Assertion** records (`None` ⚠ broken picker) |
| + | What's your source for this? `source_citation` | Long text | — | — | Asked on every form, next to Submit (see §3.3) |

---

## 5. Evidence record upload — `/contribute/data-source`
Hub card "Evidence record". H1 "Upload a Data Source": "Register archival records, images, field surveys, oral histories, and other source material for the knowledge graph." One page with four sections. Validation runs in JS only (`noValidate`).

**A. Source basics**
| # | Question | Input | Req. | Placeholder / options |
|---|---|---|---|---|
| 1 | Source type ✱ | toggle grid (single choice), default Archival Record | Yes (always set) | Archival Record · Field Survey Dataset · Oral History Recording · Image Dataset · PDF Document · Published Source · Inscription · Web Resource |
| 2 | Name ✱ | text | Yes, "Name is required." | "e.g. Bhaktapur Durbar Square survey photos 2024" |
| 3 | Author / collector | text | — | "CAIR-Nepal Field Team" |
| 4 | Citation | textarea | — | "Formal citation string (e.g. APA, Chicago, …)" |
| 5 | External URL | url | — | "https://…" |
| 6 | Notes | textarea | — | "Any additional context about this source…" |

**B. File upload**: drag-and-drop or click, one file, optional. "Drag & drop a file, or click to browse", with an "Accepted: …" line.
**Conditional:** the accepted types follow the source type. Image → `image/*`; PDF → `application/pdf`; Oral history → `audio/*,video/*`; Field survey → `.csv,.xlsx,.ods,.json`; Archival → images and PDF; Published, Inscription and Web → any file.

**C. DataCite metadata** ("Optional — improves discoverability")
| Question | Input | Default / placeholder / options |
|---|---|---|
| Identifier / DOI | text | "10.5281/zenodo.123456" |
| Creator | text | "Name of creator or institution" |
| Publisher | text | default "CAIR-Nepal" |
| Publication year | number | default the current year (range 1800 to next year, not enforced) |
| Resource type | select | Dataset (default) · Image · Sound · Text · PhysicalObject · Collection · Software |

**D. CARE / TK Labels**: "Traditional Knowledge labels from Local Contexts help communicate community protocols for this source."
| Question | Input | Options / rules |
|---|---|---|
| Access tier | select | Public — no restrictions (default) · Organization only · Community only · Sensitive / Indigenous knowledge |
| TK Labels (click to toggle) | multi-toggle chips | TK Attribution · TK Clan · TK Family · TK Multiple Community · TK Community Voice · TK Creative · TK Verified · TK Non-Verified · TK Seasonal · TK Women General · TK Men General · TK Secret / Sacred |

**Conditional:** when the tier is *Sensitive / Indigenous*, a warning appears: "Sensitive indigenous sources are restricted to staff and reviewers. At least one TK Label URI must be selected below." At least one label is then **required** ("At least one TK Label is required for sensitive indigenous sources."). Any other tier **clears** the selected labels.

Buttons: Cancel · **Upload source**. On success the page goes to `/contribute/data-source/<id>`, a read-only detail view with an IIIF viewer (image and archival only), PID, metadata, DataCite and TK labels.

> The proposal pages' **"New data source (full form)"** dialog does **not** use this page. It renders the ontology `data_source` form instead (§4, *Evidence record — `data_source`*).

---

## 6. Same thing, two records — `/contribute/entity-proposal`
"Link duplicate records": "Propose that two or more existing records refer to the same real place, person, or thing…" Info box "Same real-world identity". `?id=<draft>` reopens a draft. If the proposal is no longer a draft, the form is locked: "This proposal is no longer editable."

| # | Question | Input | Req. | Details |
|---|---|---|---|---|
| 1 | Preferred name | text | (server) | "e.g. Prithvi Narayan Shah". Drives the **Duplicate hints** card, which updates 350 ms after typing stops (at least 2 characters): "Matches on cluster canonical label (not fuzzy)…" |
| 2 | What kind of thing? | select, default person | Yes | person, location, event, source, guthi, deity, monument, tradition, historicalperiod, architecturalstructure, ritualevent, festival, castegroup (raw slugs). **Changes** which records the picker below searches and which records the duplicate hints check |
| 3 | Other names (optional) | textarea | — | Split on new lines or commas |
| 4 | Records to link | multi-picker "Add <type>…" | ≥1 (server only) | "At least one anchor required to submit." |
| 5 | Supporting evidence | multi-picker "Add source" + "New data source (full form)" | recommended, not enforced | "Optional evidence rows (recommended before submit)." |
| 6 | Note for reviewers | textarea | — | |
| 7 | External identifiers (JSON object, string IRIs recommended) | textarea, default `{}` | — | Example `{"wikidata": "https://www.wikidata.org/entity/Q42"}`. JSON is checked and must be an object of non-empty strings |
| 8 | Resolution | radio | Yes | **Create new cluster** (default) · **Link anchors to existing cluster**. The second option reveals a cluster picker, "Select EntityCluster…" |

Buttons: **Save draft** · **Submit for review** ("Submitted for moderator review.") · Back.

---

## 7. Connect two records — `/contribute/relationship-proposal`
"Propose a relationship": "Connect two existing records (for example a temple and a deity) and attach the evidence that supports the link…" The page can be prefilled from the URL with `subjectType`, `subjectId`, `objectType`, `objectId`, `temporal` and `predicateCode`, or a draft can be reopened with `?id=`.

Card **"What connects to what?"**
| # | Question | Input | Req. | Details |
|---|---|---|---|---|
| 1 | How they connect | select | Yes (the first option is preselected) | Options come from `GET /api/v1/cidoc/relationship-predicates/` (server data) |
| 2 | From (type) | select, default person | Yes | The same 13 slugs as §6. **Changing it clears the chosen record** |
| 2b | (From record) | picker "Choose from (<type>)…" | Yes | "Choose the From and To records from the lists." |
| 3 | To (type) | select | Yes | Same as From |
| 3b | (To record) | picker "Choose to (<type>)…" | Yes | |
| 4 | Main evidence | single source picker + "New data source (full form)" | **Required to Submit** (not to save a draft) | "Required — the source that supports this link". Error: "Main evidence is required." |
| 5 | Extra evidence (optional) | multi source picker | — | The main evidence source is excluded |
| 6 | When (optional) | text | — | "e.g. 1647, 17th century, or a date range" |
| 7 | How sure are you? | select, default Likely | Yes | Certain · Likely · Uncertain · Speculative |
| 8 | Note for reviewers (optional) | textarea | — | |

Buttons: **Save draft** · **Submit for review** ("Submitted for review. Track it under My contributions.") · Back.

---

## 8. Work as a project — `/contribute/projects`

### 8.1 Project list
- **Scope** toggle: My projects / Public projects.
- **Search** box: "Search projects...". Filters loaded projects only.
- **State** filter: All states · Draft · In Review · Needs Revision · Approved · Merged · Withdrawn.
- [New Project]. Cards offer Continue → / Open Merge Request / View → / View archive / Cite dataset, depending on the project's state.

### 8.2 New project — `/contribute/projects/new`
The draft is auto-saved to sessionStorage.
| # | Question | Input | Req. | Details |
|---|---|---|---|---|
| 1 | Title ✱ | text | Yes | "e.g. Patan Durbar Square — iconographic survey". **Typing here overwrites the Slug** |
| 2 | Slug ✱ | text | Yes | "auto-filled from title". "Lowercase letters, digits, and hyphens only (max 80)." If the slug already exists, the page opens that existing project instead |
| 3 | Abstract | textarea | — | "Brief description of what this project documents…" (needed later for the "Describe" step to count as done) |
| 4 | Intended Subject | presets + text | — | Temple / monument in Bhaktapur · Ritual or festival · Heritage place / site · Historical person · Architectural structure. Free text: "e.g. temple, ritual, deity, person". **Decides which quick forms the workspace suggests** |
| 5 | License | select, default CC BY 4.0 | — | CC BY 4.0 · CC BY-SA 4.0 · CC BY-NC 4.0 · CC0 1.0 · ODbL 1.0. "Data license — propagates to DCAT metadata on merge." |
| 6 | Visibility | select, default Private | — | Private — only you and collaborators · Organization — visible to org members · Public — visible to everyone |
| 7 | Languages | toggle chips + text input, default ne | — (can be empty) | ne Nepali, en English, new Newari, mai Maithili, hi Hindi, sa Sanskrit. Free text: "Add BCP-47 tag (e.g. fr, zh-Hant)" + [Add] |
| 8 | Tags | text | — | "temple, patan, iconography (comma-separated)" |

### 8.3 Project workspace — `/contribute/projects/<slug>`
- **Workflow buttons** (the server decides which appear): Submit for Review · Withdraw · Approve · Request Revision · Merge · Reopen as Draft. Moderators also see Undo merge.
  - **Request revision** dialog: "Revision notes…" textarea, required.
- **Step strip:** Describe → Evidence → Entities → Review.
- **Entities tab → "Add to this project":**
  - *Quick forms*: up to 6 type buttons opening `/contribute/<type>?project=<slug>`. Which types appear depends on Intended Subject:
    - temple → structure, monument, location, ritual, deity
    - monument → monument, structure, location, event
    - ritual → ritual, festival, person, deity, location
    - festival → festival, ritual, event, location
    - place → location, structure, monument
    - bhaktapur → location, structure, monument, ritual, festival
  - *Guided workflows*: up to 4 patterns. Note that `/contribute/pattern/*` now just **redirects to `/contribute`**.
  - Generic entity form, Add entity, and Unlink (with confirm).
- **Assets tab uploader:**
  - Role: Evidence (default) · Primary · Reference.
  - Caption: "Optional description".
  - Version label: e.g. "v2", at most 120 characters.
  - [Choose files]: several files allowed, up to 50 MB each; JPEG, PNG, WebP, PDF, MP3, MP4.
  - Per asset: [Extract text] → [Review suggestions] opens a drawer. In the drawer, Accept fields, then [Apply to new entity], which opens `/contribute/entity?project=…&ocrDoc=…`.
- **Members tab:** Invite collaborator. Username ("Django username"); Role: Editor (default) · Viewer · Domain expert. [Add member].
- **Discussion tab:** "Add a comment…" + [Post Comment].
- **Read-only tabs and pages:** Activity, History (assertion history, filter "All entity types / Architectural Structure / Deity / Festival / Person"), and Graph.

### 8.4 Open Merge Request — `/contribute/projects/<slug>/merge-request` (unreachable, F5)
1. [Run validation]: LinkML, SHACL, DL, PID checks.
2. Conflict diff (only after validation passes).
3. **Scope** (radio): Whole project graph (default) · Select subset of entities. *Choosing subset shows no picker.*
4. **Summary ✱**: textarea, "Documents Bhairabnath Temple with 3 CIDOC entities…"
5. **Justification for any conflicts**: textarea. Never enforced.

Then [Open Merge Request →].

---

## 9. Entity edit / revise — `/contribute/entity/edit`, `/contribute/entity/revise`
The legacy cultural-entity form. Its mode comes from `?entity=<url-encoded JSON>&mode=new|revise|edit`. Only the My contributions "Revise" button links here, and that link is broken (F3).
| # | Question | Input | Req. | Details |
|---|---|---|---|---|
| 1 | Name ✱ | text | Yes | "E.g., Pashupatinath Temple, Dashain Festival, Malla Period Artifact" |
| 2 | Category ✱ | select, default Monument | Yes | Monument · Festival · Ritual · Tradition · Artifact · Other |
| 3 | Description ✱ | textarea | Yes | "Provide a comprehensive description of the cultural entity…" |

- Also has the optional "Scan a source document" OCR card (when an entity is loaded), an "Original Values" card (revise/edit), and a read-only profile card (edit only).
- Confirm dialog wording depends on the mode: "Submit this cultural entity?" / "Submit this revision?" / "Save changes to this entity?"
- Note that the generic **Something else** form (§4) asks a different category list: Monument · Artifact · Ritual · Festival · Tradition · Document · Other.

---

## 10. Bulk and AI ingestion (not linked from hub or sidebar)

### 10.1 Document ingestion — `/contribute/ingestion` (also `/ingestion/document/<id>`, or `?id=` to resume)
"Supervised document ingestion". Steps: 1 Upload → 2 Extract → 3 OCR preview → 4 Semantic review → 5 Preview & handoff.

1. **Upload**
   - Files ✱ (drag-and-drop, several files; PDF, PNG, JPG, JPEG, WEBP, TIF, TIFF).
   - Source institution · Collection name · Document language · Preferred OCR language hint (text, all optional).
   - Copyright / usage note: "Rights, credit line, or redistribution constraints".
   - Button [Start processing].
2. **Extract**: read-only status. Polls every 1.5 s, up to 120 times.
3. **OCR preview**
   - **Page** select (only when there are several pages).
   - Click a line box, then **Correct line text** (textarea, autosaved).
4. **Semantic review**: for each extracted field:
   - **Text** (textarea).
   - [Find KG matches] → click a match to link it.
   - [Cluster duplicate hints].
   - [Uncertain].
5. **Preview & handoff**
   - Checks list and [Mark review complete (server)].
   - **Open contribute form** select: any ontology class, default person.
   - [Merge hints into form] → that type's generic form with `?ingestionHandoff=1`.

### 10.2 Spreadsheet ingestion — `/contribute/ingestion/tabular`
Steps: 1 Upload → 2 Map columns → 3 Preview.
1. **Upload**: File ✱ (.csv, .xlsx). Source institution · Collection · Language (text, optional). Button [Parse file].
2. **Map columns**
   - One select **per spreadsheet column**: "(no mapping)" or any ontology field key (raw keys from every class). Autosaved.
   - The first 40 rows are shown, each with a [Skip row] / [Unskip] toggle.
3. **Preview**: compile-preview graph and warnings.

### 10.3 AI pipeline — `/contribute/pipeline`
No questions. Pick a completed-OCR document and press [Run Pipeline]. The pipeline runs five agents: Doc Intelligence → Extraction → SHACL Validation → Entity Resolution → Epistemic Router. Results appear in three tabs: Assertions, Graph Preview and Routing Summary.

---

## 11. Public QR contribution — `/contribute/scan/<id>` (no login)
Reached from the QR code on knowledge record pages. "Share What You Know — Help preserve our cultural heritage."
| # | Question | Input | Req. | Placeholder / options |
|---|---|---|---|---|
| 1 | What would you like to share? ✱ | select | Yes | Historical Information · Story or Legend · Cultural Practice/Tradition · Personal Memory · Photo Description · Other Information |
| 2 | Your Contribution ✱ | textarea | Yes | "Share what you know about this place... Any stories, history, traditions, or memories are valuable!" |
| 3 | How do you know this? | text | — | "e.g., Family tradition, local elder, book, etc." |
| 4 | *Contact Information (Optional)*: Your name | text | — | Defaults to "Anonymous" |
| 5 | Email address | email | — | |
| 6 | Phone number | tel | — | |

Button [Submit Contribution] → "Thank you" screen → [Share More] / [Visit HeritageGraph]. These submissions are reviewed at `/curation/qr-contributions`.

---

## 12. My submissions — `/contribute/my-contributions`
No questions. Lists your submissions with a status and its hint:
- Draft
- Pending review
- Changes requested
- Published (accepted or merged)
- Not accepted
- Superseded

Each card shows the reviewer note and a **View history** toggle. **Revise** appears only for *Not accepted* and *Changes requested*, and that link is broken (F3).

---

## 13. Built but unused
`components/contribute/assertion-wrapper.tsx` defines a "Source & Provenance" block that no page renders:
- **Source Type**: Published, Archival, Field Survey, Oral History, Inscription, Web.
- **Confidence Level**: Certain / Likely / Uncertain / Speculative, each with an explanation.
- **Citation ✱**.
- **Source URL**.
- **Notes on Data Quality**.

`TypePicker` and `StepWizard` are also unused. The inline "Create New Entry" dialog in `EntitySearch` (Name ✱, Description) can never open, because no page passes `allowCreate`.
