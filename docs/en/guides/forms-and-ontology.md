# How the form system works, from ontology to UI

A contributor fills in a form, a reviewer approves it, and it appears in the public graph. This page follows one record along that whole path and shows where each piece lives. It covers the ontology file, the generators, the schema registry, the Next.js form, the Django write path, review, publication and the knowledge graph.

For the generator commands and troubleshooting in more depth, see [YAML schema workflow](developers/yaml-schema-workflow.md). For how published records are found afterwards, see [How search works](search.md).

## The idea in one paragraph

The ontology file `ontology/HeritageGraph.yaml` is the single source of truth for what a record is: its classes, fields and controlled vocabularies. Generators turn it into a registry that the form reads, so the form is drawn from data rather than hand-written per type. The Django models and viewsets stay hand-written and remain the system of record, and a drift check fails the build when the generated files fall behind the YAML.

## The whole path

```mermaid
flowchart LR
    subgraph Author["Edited by people"]
        Y["ontology/HeritageGraph.yaml<br/>classes, slots, enums"]
        CM["tools/ui-classmap.yaml<br/>key, endpoint, labels"]
        HUB["tools/contribute-hub.yaml<br/>hub copy and routes"]
        PRES["tools/ui-presentation.yaml<br/>hide, order, widget"]
    end

    subgraph Gen["make generate"]
        G1["linkml_generate_registry.py"]
        G2["emit_* and generate_serializers.py"]
    end

    subgraph Out["Generated, committed"]
        R["registry.generated.json / .ts"]
        SH["SHACL, OWL, CRM bridge, SKOS"]
        SZ["serializers.generated.py"]
    end

    subgraph Run["Runtime"]
        API["GET /api/v1/cidoc/schema/registry/"]
        UI["Next.js OntologyProvider<br/>and OntologyForm"]
        DJ["Django viewsets<br/>ContributionFlowMixin"]
        REV["Review queue"]
        KG[("Oxigraph<br/>public graph")]
    end

    Y --> G1
    CM --> G1
    HUB --> G1
    PRES --> G1
    Y --> G2
    G1 --> R
    G2 --> SH
    G2 --> SZ
    Y --> API
    CM --> API
    R -. "fallback snapshot" .-> UI
    API --> UI
    UI -- "POST / PATCH" --> DJ
    DJ --> REV
    REV -- "accepted" --> KG
```

## 1. The source files

| File | Defines | Read by |
|---|---|---|
| `ontology/HeritageGraph.yaml` | LinkML classes, slots (fields), enums, `class_uri`, `slot_uri`, `ui_*` annotations | every generator, and the backend at runtime |
| `tools/ui-classmap.yaml` | per class: registry `key`, `apiEndpoint`, icon, category, labels, `navigable`; also the `steps:` map used by entity pages | registry builder, generators, pagemap compiler |
| `tools/contribute-hub.yaml` | the contribute landing page: categories, intents (`registryKey` must match a classmap `key`) and quick-start entries | registry builder; `verify_contribute_intent_routes.py` checks it against real pages |
| `tools/ui-presentation.yaml` | per slot overrides: `ui_hidden`, `ui_section`, `ui_order`, `ui_widget`, `ui_inline_authoring` | registry builder |
| `tools/ui-pagemap.yaml` | how entity pages walk relations (CRM paths) | `pagemap_compiler.py` |
| `tools/ui-vizmap.yaml` | graph colours, categories and predicate labels | the viz generator and the predicate seed command |
| `tools/semantic-patterns.yaml` | multi-step workflow shells at `/contribute/pattern/<key>` | registry builder |
| `tools/ui-mapping.yaml` | empty (`overrides: {}`); the type mapping lives in `ontology_builder._range_to_field_type` | nothing |

Rule: change the YAML, run `make generate`, commit the generated files. Never hand-edit a `*.generated.*` file or anything under `__generated__/`.

## 2. Generation

`make generate` runs the whole pipeline. `make check` runs the same steps in memory and fails if any committed file differs.

```mermaid
flowchart TD
    GEN["make generate"] --> O["ontology<br/>linkml_generate_registry.py<br/>then gen_heritage_viz_config.py"]
    GEN --> SHACL["shacl<br/>emit_minimal_shacl.py"]
    GEN --> OWL["owl-ttl<br/>emit_owl_ttl.py"]
    GEN --> CRM["crm-bridge<br/>emit_crm_bridge.py"]
    GEN --> SKOS["skos-vocab<br/>emit_skos_vocabularies.py"]
    GEN --> SER["serializers<br/>generate_serializers.py"]
    GEN --> ER["entityrefs<br/>manage.py rebuild_entityrefs"]
    GEN --> SR["schema-rebuild<br/>manage.py rebuild_schema_registry"]
    GEN --> AL["registry-alignment<br/>manage.py report_registry_alignment"]

    O --> F1["heritage_graph_ui/src/lib/ontology/<br/>registry.generated.json and .ts"]
    O --> F2["__generated__/heritage-viz-config.ts,<br/>enums.ts, ontology-graph.ts"]
    O --> F3["heritage_graph/apps/graph/ontology_config.py"]
    SHACL --> F4["ontology/shapes/<br/>generated-heritagegraph-minimal-shacl.ttl"]
    OWL --> F5["ontology/HeritageGraph.ttl"]
    CRM --> F6["ontology/heritagegraph-crm-bridge.ttl"]
    SKOS --> F7["ontology/lod/skos-vocabularies.ttl"]
    SER --> F8["cidoc_data/serializers.generated.py"]
    ER --> D1[("EntityRef rows")]
    SR --> D2[("SchemaRegistry row")]
    AL --> F9["documentation/ontology/<br/>REGISTRY_MODEL_ALIGNMENT.md"]
```

### Drift protection

```mermaid
flowchart LR
    PR["Pull request touching<br/>ontology, tools, builder"] --> CI[".github/workflows/<br/>ontology-registry.yml"]
    CI --> MC["make check"]
    MC --> D{"Any generated file<br/>differs from a fresh build?"}
    D -- yes --> FAIL["CI fails:<br/>run make generate and commit"]
    D -- no --> OK["Pass"]
```

The OWL check compares graph isomorphism, not text, because blank-node ids vary. The alignment check only fails when the report is stale. One gap to know about: the workflow's path filters do not list `ui-vizmap.yaml`, `ui-pagemap.yaml` or `semantic-patterns.yaml`, so a change to only those files does not trigger it.

## 3. The schema registry

The registry is the contract between the backend and the form.

```mermaid
sequenceDiagram
    participant UI as OntologyProvider
    participant API as GET /api/v1/cidoc/schema/registry/
    participant V as OntologySchemaRegistryView
    participant DB as SchemaRegistry table
    participant LM as linkml_loader and ontology_builder

    UI->>API: request (Bearer token if signed in)
    API->>V: AllowAny, read only
    alt fresh build wanted
        Note over V: ?fresh=1, DEBUG, or the<br/>PREFER_FRESH setting
        V->>LM: build from YAML
        LM-->>V: payload with schema_version
    else normal
        V->>DB: newest row
        DB-->>V: stored payload
        Note over V: no row: build from YAML
    end
    V-->>UI: JSON, ETag = schema_version,<br/>X-HG-Schema-Source: cache or yaml
```

Behaviour worth knowing:

- Responses carry `ETag` and answer `304` to `If-None-Match`. `Cache-Control` is `private, max-age` of `HERITAGEGRAPH_SCHEMA_CACHE_TTL` (default 60 seconds).
- If YAML cannot be read, the view falls back to the newest stored row marked `degraded: true`. If both fail it returns 503.
- `schema_version` is a hash over the schema, class map, hub, presentation and generator version, so any source change changes it.
- `manage.py rebuild_schema_registry` stores a new row only when the version or core hash changed. The container entrypoint runs it on boot.
- The runtime payload has `schema_version, core_hash, extension_hash, generated_at, tenant_id, degraded, classes, enums, contribute_hub, semantic_patterns, registry_jsonschema`. It has no `pagemap`; only the offline `registry.generated.json` carries that.

### What a class and a field look like

A class entry has `key, label, labelPlural, description, classUri, icon, apiEndpoint, category, navigable, sections, fields, columns`. A field has `key, label, type, section, order, required, multivalued`, and optionally `description, help, example, placeholder, slot_uri, options, relationTo, relationEndpoint, relationRegistryKey, inlineAuthoring, minimumCardinality, maximumCardinality, pattern, minLength, maxLength, minimum, maximum, ui_weight, jsonSchemaExtras`.

Field types: `text, textarea, number, float, date, edtf_date, geo_point, coordinates, select, multiselect, boolean, url, relation, media`.

Enums are inlined into each select field's `options`, and `enum_range` names the enum. A field with `ui_hidden` in the presentation file is left out. A `ui_widget` overrides the inferred type.

The registry also carries `registry_jsonschema.byClassKey`: one JSON Schema per class, used on both sides to validate a submission.

## 4. The frontend

### Loading the registry

The form never waits for the network. The provider starts from the bundled snapshot and replaces it when the live registry arrives.

```mermaid
flowchart TD
    START["OntologyProvider mounts"] --> BASE["State = bundled snapshot<br/>(registry.generated.ts)"]
    BASE --> C1{"API URL configured?"}
    C1 -- no --> B1["Stay on snapshot<br/>reason: unconfigured_api"]
    C1 -- yes --> C2{"Signed in?"}
    C2 -- no --> B2["Stay on snapshot<br/>reason: unauthenticated<br/>(not shown as an outage)"]
    C2 -- yes --> F["loadOntologyRegistry()<br/>cached in memory by schema_version"]
    F --> OK{"Fetch ok?"}
    OK -- yes --> N["normalizeRegistry<br/>empty hub or patterns:<br/>keep bundled ones"]
    N --> D{"Payload degraded?"}
    D -- yes --> BAN["Use it, show fallback banner"]
    D -- no --> READY["Use it, ready"]
    OK -- no --> BAN2["Use snapshot,<br/>degraded = true, banner"]
```

The provider is mounted in the dashboard layout, and `DegradedSchemaBanner` appears only when `degraded` is true and the API URL is set. Components read it through `useOntology()`: `registry`, `ready`, `degraded`, `getOntologyClass(key)`, `getNavigableClasses()` and `reload()`.

### Routes

```mermaid
flowchart TD
    L["contribute/layout.tsx<br/>RequireAuth (client side)"] --> HUB["contribute/page.tsx<br/>hub: journeys from contribute_hub.intents"]
    L --> DOM["contribute/&lt;domain&gt;/page.tsx<br/>25 thin pages:<br/>person, structure, festival, ..."]
    L --> OTHER["Bespoke pages"]
    DOM --> COF["ContributeOntologyForm<br/>ontologyKey='person'"]
    COF --> OF["OntologyForm<br/>(components/ontology-form.tsx)"]
    OTHER --> IMP["improve: search, then<br/>domain page with ?id="]
    OTHER --> EP["entity/edit, entity/revise,<br/>entity-proposal,<br/>relationship-proposal"]
    OTHER --> DS["dataset, ingestion,<br/>data-source, projects,<br/>my-contributions, pattern/&lt;slug&gt;"]
```

Each domain page is five lines: it renders `ContributeOntologyForm` with a registry key. That component looks the class up in the registry and shows `OntologyUnavailablePanel` if it is missing. It also reads URL parameters: `ce` (an OCR entity), `resume` (where to return), `pickRole`, semantic-workflow parameters and the project context.

The sign-in gate is client side by design, to avoid Edge cookie redirect loops. The API remains the real authority.

### Inside the form

```mermaid
flowchart TD
    OF["OntologyForm"] --> PB["ProgressBar and CompletenessMeter"]
    OF --> SN["StepNav<br/>(sections become steps when there are 2 or more)"]
    OF --> FR["FieldRenderer<br/>switch on field.type"]
    OF --> DUP["DuplicateContributionAlert<br/>(create only)"]
    OF --> INT["ContributeIntentNote"]
    OF --> SP["SourcePrompt<br/>(where did this come from)"]
    OF --> PV["Preview card and<br/>graph preview (expert mode)"]
    OF --> TERMS["ContributorTermsDialog"]
    OF --> CD["ConfirmActionDialog"]

    FR --> T1["text, textarea, number, url, boolean"]
    FR --> T2["select, multiselect<br/>from field.options"]
    FR --> T3["date, edtf_date<br/>quick picks and format legend"]
    FR --> T4["geo_point<br/>Leaflet map picker"]
    FR --> T5["relation<br/>EntitySearch typeahead"]
    FR --> T6["media<br/>upload, EXIF GPS"]
    FR --> HINT["FieldHelpHint on every field"]
```

Points that are easy to miss:

- **The widget comes from `field.type`.** There is no per-field widget property in the registry payload.
- **Plain-language copy is an overlay.** `contribute-plain-copy.ts` renames classes ("Building or temple") and rewrites field labels and help, and can hide expert fields by default. It is hard-coded English, applied before rendering through `withContributePlainCopy`.
- **Expert mode.** `?expert=1` shows hidden expert fields and the graph preview.
- **Steps.** `?step=` selects a section by key or index.
- **Relations.** A relation field with a `relationEndpoint` becomes `EntitySearch` (minimum two characters, exact match first, then prefix). With `inlineAuthoring` it can start a nested create.
- **Dates are free-text EDTF** (`1857`, `1200/1300`, `1857~`). There is no Bikram Sambat conversion in the form.
- **Unused pieces.** `StepWizard`, `StepIndicator`, `TypePicker` and `AssertionWrapper` are exported from `contribute/index.ts` but nothing imports them, and `form-ir.ts` types are exported but unused.

### Form state, drafts and validation

| Concern | Where | Behaviour |
|---|---|---|
| Draft autosave | `form-drafts.ts` | IndexedDB first, `localStorage` fallback. Saved 700 ms after a change, new records only. Key: `heritagegraph:ontologyFormDraft:v1:{user}:{class}:{new or edit:id}`. Restored on mount, cleared after a successful submit |
| Required, cardinality, format | `useValidation.ts` | three passes: required, min and max cardinality, then number range, string length and `pattern` |
| Schema validation | `validate-registry-payload.ts` | Ajv 2020 against `registry_jsonschema.byClassKey[classKey]`, first error per property |
| Submit order | `ontology-form.tsx` `validate()` | required fields first; only if those pass, the JSON Schema check |
| Prefill for edit | `ontology-edit-helpers.ts` | `mapCidocRecordToFormData` flattens an API record into form state |
| Payload building | `ontology-edit-helpers.ts` | `buildOntologyFormPayload` drops empty values, turns geo into `latitude` and `longitude`, relations into ids, multiselect into a comma list |
| Live graph preview | `form-graph.ts` | `deriveFormGraph` and `formGraphToJsonLd` show the triples the record would produce |

### Submitting

```mermaid
flowchart TD
    CLICK["Submit pressed"] --> V1{"validate()<br/>required then JSON Schema"}
    V1 -- errors --> E1["Field errors, toast,<br/>focus first error"]
    V1 -- ok --> V2{"Source answered?<br/>(not for the entity form)"}
    V2 -- no --> E2["Toast: say where this came from"]
    V2 -- yes --> V3{"Signed in?"}
    V3 -- no --> E3["Sign-in prompt"]
    V3 -- yes --> V4{"Contributor terms accepted?<br/>GET /data/api/contributor-consent/"}
    V4 -- no --> TERMS["ContributorTermsDialog,<br/>POST accept"]
    V4 -- yes --> CF["Confirm dialog"]
    TERMS --> CF
    CF --> M{"?id= in the URL?"}
    M -- no --> POST["POST {apiEndpoint}"]
    M -- yes --> PATCH["PATCH {apiEndpoint}{id}/"]
    POST --> R["Response"]
    PATCH --> R
```

The request is `Authorization: Bearer <Google ID token>` with a JSON body. CIDOC endpoints get the payload flat; the generic `entity` endpoint (`/data/api/cultural-entities/`) gets `{...payload, form_data: payload}`. The source answer adds `source_citation`, `source`, `source_kind` and `confidence`.

After a create the form clears the draft and shows "submitted" with a "Track it" link to `/contribute/my-contributions`, then goes to the page named by `redirectTo`, the `resume` target, or `/knowledge/<key>`. An edit of a published record tells the contributor it was submitted for review and that the live record stays unchanged until a reviewer accepts it.

Errors: a DRF 400 body is mapped onto the matching field inputs, and a toast always carries the message. `apiFetch` fires `hg:auth-unauthenticated` and `hg:auth-unavailable` window events for session problems.

## 5. The backend write path

Each class has a hand-written model, serializer and viewset. A viewset mixes in `ContributionFlowMixin`, which owns what happens on create, edit and read.

```mermaid
sequenceDiagram
    actor C as Contributor
    participant V as ViewSet (ContributionFlowMixin)
    participant T as Contributor terms
    participant S as Registry JSON Schema
    participant DB as Database
    participant R as Reviewers

    C->>V: POST /api/v1/cidoc/persons/
    V->>V: Google token verified, IsAuthenticated
    V->>T: require_accepted(user)
    V->>V: drop client-sent status and contributor
    V->>S: validate payload (strict, 400 on error)
    V->>DB: begin transaction
    V->>DB: save row: status pending_review, contributor=username
    V->>DB: create CulturalEntity wrapper (pending_review)
    V->>DB: create Revision 1 and Activity "submitted"
    V->>DB: commit
    V-->>C: 201
    V->>R: notify active reviewers
    V->>V: on_commit: resolve_contribution_identity
```

### The three records behind one submission

| Record | Role |
|---|---|
| The CIDOC row (`Person`, `Monument`, ...) | the actual data; carries `status`, `access_tier`, `contributor`, source fields, `labels` |
| `CulturalEntity` | the review wrapper: `status`, `current_revision`, `accepted_revision`, link to the CIDOC row, fork fields |
| `Revision` | a numbered snapshot of the submitted data; every edit appends one |
| `Activity` | the audit trail: submitted, accepted, rejected, revised, commented, escalated, changes_requested, flagged |

### Editing a published record never overwrites it

```mermaid
flowchart TD
    E["PATCH on a record"] --> P{"Published?<br/>is_published_for_rdf()"}
    P -- no --> IN["Save in place,<br/>append a Revision"]
    P -- yes --> ST["_stage_published_edit"]
    ST --> L["CIDOC row left untouched<br/>(live data unchanged)"]
    ST --> W["Wrapper becomes pending_review<br/>current_revision = the edit"]
    W --> N["Activity logged,<br/>reviewers notified"]
    N --> D{"Reviewer decision"}
    D -- accept --> AP["Revision applied to the row"]
    D -- reject --> RB["Wrapper back to accepted,<br/>row untouched"]
```

### Who can see and change what

- **Reads** go through `list_visibility.py` and never filter inline. A list shows published rows by default; `?mine=1` shows the caller's own; staff can pass `?all=1`. Retrieve and custom actions use "published, or own, or staff", so an unrecognised action fails closed.
- **Writes**: `create` needs sign-in. `update`, `partial_update` and `destroy` need sign-in plus `CidocObjectEditPermission` (the owner, staff, or any active reviewer for `qr:` records). A published record can be deleted by staff only.
- A client cannot set `status` or `contributor`, and a non-reviewer cannot lower `access_tier` or remove `care_labels`.

### Authentication

`GoogleTokenAuthentication` reads the Bearer token. It tries Google's userinfo endpoint first (an access token), and for a JWT it verifies the ID token's signature and audience against `GOOGLE_CLIENT_ID`. A verified email is required, the user is created on first sight, and claims are cached for about 60 seconds. Provider outages return 503 with `Retry-After`, never 401. Development adds header, GitHub and session authenticators. The registry endpoint is the one open route.

## 6. Review and publication

### Status model

Raw statuses vary across old and new data, so `canonical_status.py` maps every raw value to one of five and defines the only legal moves.

```mermaid
stateDiagram-v2
    [*] --> pending_review: contributor submits
    draft --> pending_review
    draft --> accepted: curator
    draft --> rejected
    pending_review --> accepted: reviewer accepts
    pending_review --> rejected: reviewer rejects
    accepted --> pending_review: edit staged for re-review
    accepted --> superseded: merged into another record
    accepted --> rejected: curator withdraws
    rejected --> pending_review: resubmitted
    rejected --> accepted: rejection reversed
    superseded --> [*]
```

A `null` or empty status is treated as published, because it marks the legacy curated corpus. An unknown value is withheld and logged. `pending`, `pending_revision` map to `pending_review`; `approved`, `incorporated`, `merged`, `published` map to `accepted`.

### The review loop

```mermaid
flowchart TD
    Q["Review queue<br/>pending_review and pending_revision"] --> W["Review workspace<br/>diff, sources, flags"]
    W --> DEC{"ReviewDecision verdict"}
    DEC -- accept / accept_with_edits --> G1{"Own work?"}
    G1 -- yes --> X1["Blocked: forbid_self_review"]
    G1 -- no --> G2{"Sensitive record?<br/>dual review rules"}
    G2 -- yes, first approval --> H["202 awaiting_second_review"]
    G2 -- no, or second approval --> G3{"Has a source?<br/>require_evidence"}
    G3 -- no --> X2["Blocked: MissingEvidence"]
    G3 -- yes --> ACC["accept_contribution:<br/>can_transition, apply revision,<br/>status accepted"]
    DEC -- request_changes --> PR["Wrapper: pending_revision<br/>contributor edits and resubmits"]
    DEC -- reject --> REJ["reject_contribution"]
    DEC -- escalate --> ESC["Activity only, status unchanged"]
    PR --> Q
```

- **Reviewer roles:** `community_reviewer`, `domain_expert`, `expert_curator`. Staff always qualify. Endpoints use `IsAuthenticated` plus `IsCommunityReviewer`. People apply through `reviewer-applications`.
- **Dual review** needs two distinct non-author approvals for caste groups, guthis, Kumari selection, tenure and retirement, for any non-public `access_tier`, any record with `care_labels`, and links over sensitive slots.
- **Epistemic fields** on a decision: `conflict_handling`, `confidence_override`, `verification_method`. A contradiction flag counts as resolved once `conflict_handling` is set.
- **Queue tabs:** `new_claims`, `conflicts`, `flagged`, `expiring` (older than 14 days).

### The publication gate

A record is public only when all three hold (`publication_policy.is_published_for_rdf`):

1. its canonical status is not withheld (a null status passes);
2. `access_tier` is `public`;
3. it has a usable label (a `name` or `title` of at least two characters).

`published_metadata_q()` is the same rule as a database filter, and every public surface, including search and the assistant, uses it.

### From accepted to the graph

```mermaid
flowchart TD
    ACC["Record saved as accepted"] --> SIG["post_save signal<br/>(only if RDF_SYNC_ENABLED)"]
    SIG --> OC["transaction.on_commit"]
    OC --> PUB{"Published?"}
    PUB -- no --> DEL["Delete subject from store"]
    PUB -- yes --> TR["Build triples from the slots"]
    TR --> SH["SHACL check<br/>(on write, fail open by default)"]
    SH --> WR["Write to Oxigraph"]
    WR --> OK{"Store write ok?"}
    OK -- yes --> E["Publish edges whose<br/>other end is now public"]
    OK -- no --> OB[("RDFSyncOutbox")]
    OB --> DR["manage.py rdf_drain_outbox<br/>retries later"]
```

Relationship edges are held back until both ends are public. The `CulturalEntity` wrapper has its own handlers that publish on `accepted` or `merged` and unpublish on `rejected` or `superseded`.

## 7. Validation, in the order it runs

| Layer | Where | Strictness |
|---|---|---|
| Required, cardinality, format | form, `useValidation.ts` | blocks submit |
| Registry JSON Schema | form, Ajv | blocks submit |
| Registry JSON Schema again | server, `_validate_registry_payload` | 400 on every create and update |
| Serializer rules | `serializers.py` | unknown or read-only fields rejected |
| EDTF dates | `edtf_field.py` | lenient: free text such as Nepali dates passes; `validate_edtf_strict` exists |
| Evidence | `require_evidence` at accept time | a source or citation is required to publish |
| SHACL | on projection write | `RDF_SHACL_VALIDATE_ON_WRITE` default true, `STRICT` default false, fail open default true |

## 8. Duplicates and identity

When a record is created, an `on_commit` task blocks candidates by type scope and compares the normalised label with each `EntityCluster`'s canonical label and aliases.

```mermaid
flowchart TD
    N["New record committed"] --> CL{"Clusterable type?"}
    CL -- no --> SK["skipped"]
    CL -- yes --> M{"Label match tier"}
    M -- exact --> LE["linked_existing:<br/>identity.same_referent assertion"]
    M -- similar --> CQ["candidate_queued:<br/>IdentityResolutionCandidate for moderators"]
    M -- none --> SC["singleton_created:<br/>a new cluster"]
```

The form helps earlier: `DuplicateContributionAlert` calls `GET /api/v1/cidoc/entity-clusters/suggest-duplicates/` while the label is typed, so the contributor sees likely matches before submitting. Moderators merge, split and lock clusters through `EntityClusterViewSet`.

## 9. Relationships between records

Links are not just form fields. A relationship is a reified `HeritageAssertion` whose property is `relationship.<code>`, with a subject, an object and a primary source. Proposals follow their own review:

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> submitted: validate_relationship_proposal_ready
    draft --> withdrawn
    submitted --> withdrawn
    submitted --> approved: moderator
    submitted --> rejected: moderator, comment required
    approved --> [*]: materialised as an accepted assertion
```

Submit checks that both ends exist and are assertable types, that they differ, that the predicate is active and that confidence is one of certain, likely, uncertain or speculative. Approve and reject need `IsSchemaExtensionModerator` and cannot be done on your own proposal. The page is `/contribute/relationship-proposal`; predicates come from `/api/v1/cidoc/relationship-predicates/`. The design is in `specs/007-entity-relationship-proposals`.

## 10. Recipes

### Add a field to an existing class

```mermaid
flowchart TD
    A["Add the slot to the class in HeritageGraph.yaml"] --> B["Add the column to the Django model<br/>and a migration"]
    B --> C["Add the field to the serializer if it is explicit"]
    C --> D["make generate"]
    D --> E["Commit the YAML, model, migration<br/>and generated files"]
    E --> F["make check passes in CI"]
```

The form picks the field up from the registry with no TypeScript change. Use `ui-presentation.yaml` to hide, move or re-widget it, and `contribute-plain-copy.ts` for friendlier wording.

### Add a new domain (a new contribute form)

1. Add the LinkML class in `ontology/HeritageGraph.yaml` and a row in `tools/ui-classmap.yaml` (`key`, `apiEndpoint`, `category`, icon, labels).
2. Add a `MetaData` model, a serializer, and a viewset using `ContributionFlowMixin`, then register it in `cidoc_data/urls.py` with a router entry matching `apiEndpoint`.
3. Add the model to `DJANGO_MODEL_TO_REGISTRY_CLASS_KEY` in `cidoc_registry_keys.py` and the category map used by the views.
4. Add the intent in `tools/contribute-hub.yaml`.
5. Run `make generate`.
6. Add the thin pages: `src/app/(dashboard)/contribute/<key>/page.tsx` (five lines, `<ContributeOntologyForm ontologyKey="<key>" />`) and `knowledge/<key>/`.
7. Cover the new routes in `test_access_layer.py`, and document the domain in `documentation/ontology/ONTOLOGY.md` and `AGENTS.md`.

### Change a controlled vocabulary

Edit the enum in the YAML and run `make generate`. Select fields pick up the new option; the SKOS vocabulary and the JSON Schema update with it.

## 11. Where things live

| Concern | File |
|---|---|
| Ontology | `ontology/HeritageGraph.yaml` |
| Class map, hub, presentation | `tools/ui-classmap.yaml`, `tools/contribute-hub.yaml`, `tools/ui-presentation.yaml` |
| Registry builder | `heritage_graph/apps/cidoc_data/ontology_builder.py`, `linkml_loader.py` |
| Registry endpoint | `OntologySchemaRegistryView` in `cidoc_data/views.py` |
| Form | `heritage_graph_ui/src/components/ontology-form.tsx`, `components/contribute/`, `components/ontology-form/` |
| Registry client | `heritage_graph_ui/src/lib/ontology/` |
| Create and edit | `ContributionFlowMixin` in `cidoc_data/views.py` |
| Statuses | `cidoc_data/canonical_status.py` |
| Review | `heritage_data/views.py`, `permissions.py`, `dual_review.py` |
| Publication | `cidoc_data/publication_policy.py`, `list_visibility.py`, `rdf_signals.py` |
| Identity | `cidoc_data/contribution_entity_resolution.py`, `identity_services.py` |

## 12. Things to know before you change it

These are current behaviours the code review turned up. They are not bugs fixed here.

- **`request_changes` and a contributor's `create_revision` set `pending_revision` directly**, without calling the transition guard. Canonically it maps to `pending_review`, so it is harmless today, but it is the one status write that skips `can_transition`. `CLAUDE.md` says status changes should go through the guards.
- **`serializers.generated.py` is checked for drift but nothing imports it.** Viewsets use the hand-written serializers, so editing the YAML does not change API validation by itself. The registry JSON Schema is what carries the rules at runtime.
- **`BaseRegistrySerializer.validate` swallows every exception.** The strict gate is the mixin's `_validate_registry_payload`.
- **The form has no unit tests.** Only the hub, intent note, API client and API contract are covered. `ontology-form.tsx` (about 2,500 lines), drafts, validation and payload building have none.
- **Form copy is English only and hard-coded.** Nepali work is paused, so do not add Nepali strings or a language switch here.
- **Dates are lenient on the server.** Free text passes `validate_edtf`, so a malformed date is stored as typed.
