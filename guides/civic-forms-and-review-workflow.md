# How CIViC builds its forms and review workflow

Reference notes from reading the open-source CIViC code (`griffithlab/civic-v2`, MIT licence, shallow clone in `civic-v2/` at the repo root, commit taken 2026-12-17). The live site is civicdb.org. Nothing here comes from probing the deployed site; it is all from the published source.

Paths below are relative to the `civic-v2/` clone. `client/src/app` is shortened to `app/` and `server/app` to `srv/`.

## 1. The big picture

CIViC is a curated cancer-variant knowledgebase. Contributors submit entities (Evidence Items, Assertions, Variants and so on) and propose edits to them. Editors review. Nothing a contributor suggests becomes the live value until someone else accepts it.

| Layer | Technology |
|---|---|
| Client | Angular 20, `@ngx-formly/core` 7 with the ng-zorro-antd skin, Apollo Angular, NgRx component helpers |
| API | One GraphQL endpoint (Rails, `graphql-ruby`) |
| Server | Rails, PostgreSQL, Searchkick (Elasticsearch) for site search |
| Types | `graphql-codegen` turns the server schema and every `.gql` file into `app/generated/civic.apollo.ts` |

```mermaid
flowchart LR
    subgraph Client["Angular 20 client"]
        F["Formly form config<br/>forms/config/*"]
        T["Custom field types<br/>forms/types/*"]
        S["Form state (RxJS)<br/>forms/states/*"]
        G["Generated Apollo services<br/>generated/civic.apollo.ts"]
        F --> T
        S <--> T
        T --> G
    end
    subgraph Server["Rails API"]
        M["GraphQL mutations and queries"]
        A["Activities and Actions<br/>command objects"]
        V["Model validators"]
        D[("PostgreSQL")]
        M --> A --> V --> D
    end
    X["External vocabularies<br/>DO, NCIt, HPO, SO"]
    X -- "scheduled import jobs" --> D
    G -- "one GraphQL endpoint" --> M
    SCHEMA["Server GraphQL schema"] -. "graphql-codegen" .-> G
    M -.-> SCHEMA
```

The end-to-end contribution lifecycle, which the later sections explain step by step:

```mermaid
flowchart TD
    C["Contributor fills a form"] --> N{"New entity or edit?"}
    N -- "new" --> SUB["Entity saved as submitted"]
    N -- "edit" --> REV["Per-field Revisions saved as new"]
    SUB --> MOD{"Editor moderates"}
    MOD -- "accept" --> LIVE["Entity is accepted and public"]
    MOD -- "reject" --> REJ["Entity rejected"]
    REV --> RV{"Editor reviews revisions"}
    RV -- "accept" --> APPLY["Values written to the live record"]
    RV -- "reject" --> RREJ["Revision rejected"]
    RV -- "rival revision on same field" --> SUP["Rivals marked superseded"]
    APPLY --> LIVE
    LIVE --> FLAG["Anyone may flag or comment"]
    FLAG --> N
```

Key point for comparison with HeritageGraph: CIViC has no ontology file that generates forms. The forms are hand written Formly configs. The "ontology" part is external vocabularies (Disease Ontology, NCIt, HPO, Sequence Ontology) imported into ordinary database tables and searched through typeahead queries. The enum vocabularies (evidence type, significance, direction, level) are duplicated by hand in Ruby and TypeScript.

## 2. Forms: how a form is defined

### 2.1 One folder per form

`app/forms/config/<entity>-submit/` and `<entity>-revise/` each contain:

| File | Role |
|---|---|
| `*.form.config.ts` | The Formly field tree (the "schema") |
| `*.form.ts` / `*.form.html` | Angular component: loads data, submits the mutation |
| `*.query.gql` | GraphQL queries and the submit or suggest mutation for this form |
| `*.form.module.ts` | Angular module |

Existing forms: assertion, evidence, factor, factor-variant, fusion, fusion-variant, gene, gene-variant, molecular-profile, region, region-variant, source, variant, variant-group, plus a query-builder.

### 2.2 The field config

`app/forms/config/evidence-submit/evidence-submit.form.config.ts` is a nested array of `FormlyFieldConfig`. Three kinds of node:

1. **Layout wrappers**, no key: `form-layout`, `form-card`, `form-row` (responsive column spans such as `{ xs: 24, lg: 12, xl: 8 }`).
2. **Data fields**: `key` plus `type`, for example `{ key: 'diseaseId', type: 'disease-select', props: {} }`.
3. **Buttons**: `cvc-cancel-button`, `org-submit-button`.

Required-ness, tooltips, placeholders and help text are `props` on each field, so the UI copy lives in the config.

### 2.3 Custom field types

Registered in `app/forms/types/form-types.module.ts`. Each is its own folder:

- Entity pickers with typeahead: `disease-select`, `therapy-select`, `phenotype-select`, `source-select`, `feature-select`, `variant-select`, `molecular-profile-select`, `variant-type-select`, `cytogenetic-region-select`, `acmg-code-select`, `clingen-code-select`, `nccn-guideline-select`, `evidence-select`.
- Enum selects: `type-select`, `direction-select`, `significance-select`, `level-select`, `origin-select`, `interaction-select`, `amp-category-select`, `reference-build-select`, `region-variant-name-select`.
- Others: `rating`, `comment-textarea`, `clinvar-input`, `tag-input`, `molecular-profile-builder`, `query-builder`, checkboxes for FDA fields.
- `types/base/` holds the generic `base-input`, `base-textarea`, `base-select`, `base-radio`, `base-checkbox`.

Each custom type is a class assembled from mixins (`ts-mixin-extended`):

- `BaseFieldType` (`app/forms/mixins/base/`) gives value-change streams and access to the form state.
- `EntitySelectField` (`app/forms/mixins/entity-select-field.mixin.ts`) gives typeahead.
- `EnumSelectField` gives enum options.
- `StringInputField`, `StringSelectField` for text cases.

Naming rule from the code: any multi-select type name must contain the string `multi` because shared logic checks for it.

### 2.4 Mapping fields: model, defaults and GraphQL input

The form model is `{ fields: {...}, comment, organizationId, clientMutationId }` (`forms/models/form-submit-base.model.ts`).

- `forms/models/<entity>-fields.model.ts` is the TypeScript type of `fields` (for evidence: `molecularProfileId`, `sourceId`, `diseaseId`, `therapyIds`, `evidenceType`, and so on). Fields hold IDs, not objects.
- `forms/models/<entity>-submit.model.ts` has the initial model with every key `undefined`.
- `forms/utilities/assign-field-default-values.ts` walks the initial model and copies each value onto the field config that has the same `key` as `defaultValue`. This is how defaults and the config stay linked.
- `forms/utilities/<entity>-to-model-fields.ts` has two functions: `xToModelFields(entity)` maps a fetched API entity to the form model (used for revise and clone), and `xFormModelToInput(model)` maps the form model back to the GraphQL input. The second one returns `undefined` if any required field is missing, which silently blocks submit. It also normalises blanks with `input-formatters` (`toNullableString`, `toNullableInput`), because the server inputs use a nullable-value wrapper type.

```mermaid
flowchart LR
    K["Formly field key<br/>diseaseId"] --> MD["Form model<br/>fields.diseaseId"]
    MD -- "xFormModelToInput" --> IN["GraphQL input<br/>EvidenceItemFields.diseaseId"]
    IN -- "InputAdaptor" --> RB["Rails attribute<br/>disease_id"]
    RB --> DB[("evidence_items.disease_id")]
    DB -- "xToModelFields" --> MD
    INIT["Initial model<br/>evidence-submit.model.ts"] -- "assignFieldConfigDefaultValues" --> K
```

So the chain for one field is: Formly `key` = model key = GraphQL input argument (camelCase) = Rails attribute (snake_case).

### 2.5 Form state: dependent fields and valid combinations

`forms/states/base.state.ts` and `evidence.state.ts` (also `assertion.state.ts`) hold a per-form state object passed as Formly `options.formState`. It is a bundle of RxJS `BehaviorSubject`s:

- `fields.*$`: current value of each field.
- `enums.*$`: currently allowed options for enum fields.
- `requires.*$`: `requiresDisease$`, `requiresTherapy$`, `requiresTherapyInteractionType$`, and so on.
- `formReady$`: fires once data is loaded (revise and clone), so fields wait before configuring.
- `formMode`: `add`, `revise` or `clone`.

`EvidenceState` subscribes to `evidenceType$`. When the type changes it looks up a `ValidEntity` record in `validStates` (Predictive, Diagnostic, Prognostic, Predisposing, Oncogenic, Functional) and pushes the allowed significance and direction lists and the `requires*` flags. Examples of the rules it encodes:

- Predictive: disease and therapy required; significance limited to Sensitivity/Response, Resistance, Adverse Response, Reduced Sensitivity, N/A.
- Functional: no disease, no therapy.
- Therapy interaction type becomes required only when more than one therapy is chosen.

The disease field (`disease-select.type.ts`) subscribes to `requiresDisease$` and the entity type. It flips itself between required, disabled with a prompt ("Select an Evidence Type to select an associated Disease"), or disabled with an explanation, and it clears its value if the new type does not allow a disease.

```mermaid
flowchart TD
    ET["User picks Evidence Type"] --> ST["EvidenceState.fields.evidenceType$ emits"]
    ST --> LK["Look up validStates for that type"]
    LK --> E1["enums.significance$ and enums.direction$"]
    LK --> R1["requires.requiresDisease$"]
    LK --> R2["requires.requiresTherapy$"]
    E1 --> SS["significance-select shows only valid options"]
    R1 --> DS["disease-select: required, or disabled with explanation"]
    R2 --> TS["therapy-select: required or disabled"]
    TH["therapyIds$ changes"] --> IX{"More than one therapy?"}
    IX -- "yes" --> IR["interaction type becomes required"]
    IX -- "no" --> IO["interaction type not allowed"]
```

The same rules are re-implemented on the server in `srv/validators/evidence_item_validator.rb` (a `valid_types` hash). The client rules are for guidance; the server rules are the authority. Keeping the two in sync is manual.

### 2.6 How forms are opened and prefilled

- Submit form: route `evidence/add`, component `CvcEvidenceSubmitForm`.
- Revise form: route under `evidence/:id/revise`, component `CvcEvidenceReviseForm` with `@Input() evidenceId`.
- Revise: on `ngAfterViewInit` it fetches `EvidenceItemRevisableFields`, converts with `evidenceToModelFields`, sets `model`, then emits `formReady$`.
- Clone: the add form accepts `?existingEvidenceId=123`. It loads that item, sets `formMode = 'clone'`, and blanks the description so the contributor must write their own.
- Deep links: `forms/extensions/observe-query-param.extension.ts` is a Formly extension. For every primitive field it watches the URL query string for a param named after the field key (or `props.paramKey`), `JSON.parse`s it, and sets the control. So `?molecularProfileId=12&evidenceType="PREDICTIVE"` prefills a form (enums need JSON quotes, IDs are bare). Opt out with `paramKey: false`.
- Duplicate-prevention hints: the evidence form re-queries `ExistingEvidenceCount` (same profile and source) and `FullyCuratedSource` whenever those two fields change, and shows the counts beside the form.

How the three modes of a form get their data:

```mermaid
flowchart TD
    R["Route opens form"] --> MODE{"Which mode?"}
    MODE -- "add" --> EMPTY["Empty model<br/>formReady$ fires at once"]
    MODE -- "add with ?existingEvidenceId=" --> CL["formMode = clone<br/>fetch SubmittableEvidenceFields"]
    MODE -- "revise" --> RV["fetch EvidenceItemRevisableFields"]
    CL --> MAP["xToModelFields maps entity to model"]
    RV --> MAP
    CL --> BLANK["Clear description so the contributor writes their own"]
    MAP --> READY["formReady$ emits true"]
    BLANK --> READY
    EMPTY --> QP["observeQueryParam extension<br/>sets fields from the URL query string"]
    READY --> QP
    QP --> FIELDS["Fields configure themselves<br/>and prefill labels via tag queries"]
    FIELDS --> WATCH["onModelChange: re-query existing evidence count<br/>and fully curated source"]
```

## 3. Typeahead: how suggestions while typing work

### 3.1 Client

`forms/mixins/entity-select-field.mixin.ts` is the engine. Each picker passes in:

- a typeahead query (for example `DiseaseSelectTypeaheadGQL`),
- `getTypeaheadVarsFn` (string to query variables),
- `getTypeaheadResultsFn` (response to array),
- a "tag" query that fetches one entity by ID, used to display an already-selected value,
- `getSelectedItemOptionFn` and `getSelectOptionsFn` (entity to a ng-zorro option),
- optionally `minSearchStrLength` and an extra typeahead parameter stream.

The pipeline, in order:

1. `onSearch$` emits from the select's search box (the first empty emission is skipped).
2. A minimum-length filter (`source-select` uses 2; others 0).
3. `withLatestFrom(typeaheadParam$)` adds an extra parameter, for example the chosen source type.
4. `switchMap` cancels the previous request. The first call uses `query.watch()`, later calls use `queryRef.refetch()` on the same ref, so there is only ever one watch query.
5. Results go to `result$`, then each result is rendered through an Angular `ng-template` option template (entity tag, DOID or NCIt ID, aliases), with the typed text highlighted by a `highlightTypeahead` pipe. The templates are collected via `@ViewChildren('optionTemplates')` and turned into select options.
6. Opening the dropdown sends an empty search so the user sees default suggestions.
7. A stored ID on load (prefill, revise) goes through `onPopulate$`, which runs the tag query (`fetchPolicy: 'cache-first'`) and puts the entity into `result$` so a label can be shown for the bare ID.
8. Clearing a tag calls `resetField()`.

```mermaid
sequenceDiagram
    actor U as User
    participant NZ as nz-select
    participant MX as EntitySelectField mixin
    participant AP as Apollo
    participant GQ as GraphQL typeahead query
    participant DB as PostgreSQL

    U->>NZ: types "mela"
    NZ->>MX: onSearch$ emits "mela"
    MX->>MX: minSearchStrLength filter
    MX->>MX: withLatestFrom extra param, for example source type
    alt first search
        MX->>AP: typeaheadQuery.watch(vars)
    else later searches
        MX->>AP: queryRef.refetch(vars), switchMap cancels the previous one
    end
    AP->>GQ: diseaseTypeahead(queryTerm)
    GQ->>DB: ILIKE name or DOID prefix, then aliases, LIMIT 10
    DB-->>GQ: rows, deprecated excluded
    GQ-->>AP: results
    AP-->>MX: response$
    MX->>MX: result$.next(results)
    MX->>NZ: option templates with highlighted match
    U->>NZ: picks an option
    NZ->>MX: control value = entity id
    Note over MX,AP: On load, a stored id runs the tag query once (cache-first) to show a label
```

### 3.2 Server

`srv/graphql/types/queries/typeahead_queries.rb` defines one query per vocabulary. All cap results at 10 or 20 and exclude `deprecated: true` rows:

| Query | Matching |
|---|---|
| `diseaseTypeahead` | name `ILIKE %q%` or DOID prefix (the "DOID:" prefix is stripped); shorter names first; if under 10, fill from `disease_aliases` |
| `therapyTypeahead` | name prefix or NCIt ID substring; then name substring; then aliases |
| `featureTypeahead` | name prefix, then alias prefix, optional `featureType` |
| `variantsTypeahead` | variant name or alias substring, optional `featureId` |
| `phenotypeTypeahead` | HPO class or HPO ID substring |
| `sourceTypeahead` | exact citation ID within a `sourceType` (PubMed, ASCO, ASH, bioRxiv, medRxiv) |
| `variantTypeTypeahead`, `cytogeneticRegionTypeahead`, `acmgCodesTypeahead`, `clingenCodesTypeahead`, `nccnGuidelinesTypeahead` | `ILIKE` on name or code |
| `userTypeahead` | username or name prefix, empty on blank |
| `entityTypeahead` | resolves things like `EID123` for comment mentions |

These are plain SQL `ILIKE` queries, not Elasticsearch. Searchkick is used only for the site-wide quick search.

### 3.3 Quick-add: creating a missing term from the dropdown

The select shows an "add" template at the bottom of the dropdown (`addDisease` in `disease-select.type.html`).

- Disease: `disease-quick-add.form.ts` is itself a small Formly form with an optional `doid` field; the typed text becomes a hidden required `name`. It calls the `addDisease` mutation (`srv/graphql/mutations/add_disease.rb`), which requires login, a name of at least 5 characters, and a DOID of 1 to 7 digits. It returns `{ disease, new }`. If the DOID or name already exists it returns the existing row with `new: false`, and the UI says "Existing Disease ... found". On success the new ID is pushed into `onPopulate$`, which fills the control and closes the dropdown.
- Therapy: `addTherapy` is the same, with NCIt ID (the `NCIT:` prefix is stripped) and a 3-character minimum.
- Source: `addRemoteCitation` creates a stub `Source` from a citation ID and type and enqueues `FetchSourceData`, a background job that scrapes PubMed, ASCO, ASH, bioRxiv or medRxiv to fill in title, authors and so on (`srv/scrapers/`). The user can use the source straight away while metadata arrives later.

```mermaid
flowchart TD
    NR["Typeahead returns no match"] --> ADD["User opens the add template in the dropdown"]
    ADD --> QF["Quick-add form<br/>typed text becomes hidden name,<br/>optional DOID or NCIt ID"]
    QF --> MU["addDisease or addTherapy mutation"]
    MU --> CK{"Same external ID<br/>or same name exists?"}
    CK -- "yes" --> EX["Return existing row, new = false<br/>UI says Existing term found"]
    CK -- "no" --> CR["Create row, new = true"]
    EX --> PO["onPopulate$ receives the id"]
    CR --> PO
    PO --> SET["Control value set, dropdown closes"]
    NR --> SRC["Source field: addRemoteCitation"]
    SRC --> STUB["Stub Source row created"]
    STUB --> JOB["FetchSourceData job scrapes PubMed, ASCO, ASH, bioRxiv, medRxiv"]
    STUB --> SET
```

Capitalisation of new names goes through `WithCapitalizedName`. Quick-add creates rows immediately with no review, which is a deliberate trade-off: vocabularies are open, entities are reviewed.

### 3.4 Comment mentions

`forms/components/comment-input/` is a comment box with `@user`, `@editors`, `@admins` and entity mentions (`EID12`). Suggestions come from `userTypeahead` and `entityTypeahead`, and a `PreviewComment` query returns the parsed segments for live preview. On the server `ExtractMentions`, `CaptureMentionsAndNotify` and `Notification` models handle delivery.

## 4. Ontology and external vocabularies

- Disease Ontology: `srv/jobs/update_disease_ontology.rb` downloads `DO_cancer_slim.obo` from the HumanDiseaseOntology GitHub repo and runs `Importer::DiseaseOntologyMirror`. Also present: `update_nci_thesaurus.rb`, `update_human_phenotype_ontology.rb`, `update_sequence_ontology.rb`.
- Each term is a row in a normal table (`diseases`, `therapies`, `phenotypes`, `variant_types`) with an external ID column (`doid`, `ncit_id`, `hpo_id`, SO accession) and an alias table.
- `deprecated` rows are hidden from typeahead and rejected by validation with a message telling the user to pick the replacement term.
- Disease and others include `Graph::HasGraphStructure`; I did not read it, so I can't say how ontology hierarchy is used beyond that.
- Other lookups: MyGene, MyVariant, MyChem, MyDisease (`srv/models/my_*_info.rb`), Allele Registry (`set_allele_registry_ids.rb`), ClinVar submission jobs, Retraction Watch (`find_retracted_sources.rb`). A source marked "Retraction" fails evidence validation.

## 5. Submission: what happens on submit

Client: `MutatorWithState` (`app/core/utilities/mutation-state-wrapper`) wraps each mutation, tracks `isSubmitting`, errors and success, and routes network errors through `NetworkErrorsService`. `org-submit-button` handles the organisation choice (see below).

Server, for `submitEvidence`:

1. `Mutations::SubmitEvidenceItem#ready?` checks the user is logged in, the organisation is valid, and runs `InputAdaptors::EvidenceItemInputAdaptor.check_input_for_errors`. That checks for an identical existing item (same fields and same therapy and phenotype IDs, ignoring rejected ones), that the referenced phenotype, therapy, source, disease and molecular profile IDs exist, and that the profile is not deprecated. Errors are joined with `|` and shown by the form.
2. `authorized?` checks the user can act for that organisation.
3. `resolve` builds an unsaved `EvidenceItem` from the input (`EvidenceItemInputAdaptor#perform`) and runs `Activities::SubmitEvidenceItem`.
4. That activity (a command object, `Activities::Base`) runs in one DB transaction: create an `Activity` row, call the low-level `Actions::SubmitEvidenceItem` (sets `status = "submitted"`, `save!` which runs `EvidenceItemValidator`, subscribes the submitter, writes an `Event` with action `submitted`), link entities to the activity, generate human-readable verbiage, update the user's and organisation's last-activity timestamps. The optional comment is stored as a comment.

```mermaid
sequenceDiagram
    actor U as Contributor
    participant FM as Submit form
    participant MU as SubmitEvidenceItem mutation
    participant AD as InputAdaptor
    participant AC as Activities::SubmitEvidenceItem
    participant AN as Actions::SubmitEvidenceItem
    participant DB as PostgreSQL

    U->>FM: clicks Submit Evidence Item
    FM->>FM: evidenceFormModelToInput, bail out if a required field is empty
    FM->>MU: input with fields, comment, organizationId
    MU->>MU: ready?: logged in, organisation valid
    MU->>AD: check_input_for_errors
    AD->>DB: duplicate item? ids exist? profile not deprecated?
    AD-->>MU: errors joined with |, or none
    MU->>MU: authorized?: can act for organisation
    MU->>AD: perform builds an unsaved EvidenceItem
    MU->>AC: perform, inside one transaction
    AC->>DB: create Activity row
    AC->>AN: call_actions
    AN->>DB: status = submitted, save! runs EvidenceItemValidator
    AN->>DB: subscribe submitter, write Event "submitted"
    AC->>DB: link entities, verbiage, last-activity timestamps
    AC-->>MU: succeeded
    MU-->>FM: evidenceItem id
    FM-->>U: link to /evidence/id/summary
```

The three layers every write goes through:

```mermaid
flowchart LR
    MU["Mutation<br/>auth and input checks"] --> ACT["Activity<br/>user-facing history:<br/>who did what, with note"]
    ACT --> ACN["Action<br/>domain change inside<br/>a transaction"]
    ACN --> EV["Event<br/>drives notifications<br/>and subscriptions"]
    ACN --> MODEL["Model validators<br/>final authority"]
```

Pattern to note: every write is an `Activity` (user-facing history, "who did what") that wraps one or more `Actions` (domain changes) which emit `Event`s (notifications and subscriptions). `Actions::Transactional#perform` opens the transaction and collects errors instead of raising.

Organisation credit: `MutationWithOrg` adds an optional `organizationId` to every contribution. A user in several organisations must pick one (`resolve_organization` raises otherwise). A user in exactly one is credited automatically.

## 6. Suggesting an edit (revisions)

### 6.1 Data model

- `Revision` (`srv/models/revision.rb`): one row per changed field. Columns: polymorphic `subject`, `field_name`, `current_value`, `suggested_value` (JSON), `status` in `new | accepted | rejected | superseded`, `revision_set_id`.
- `RevisionSet`: groups the revisions proposed in one submit.
- Each editable model declares `editable_fields` (for `EvidenceItem`: molecular_profile_id, variant_origin, source_id, evidence_type, significance, disease_id, description, evidence_level, evidence_direction, phenotype_ids, rating, therapy_interaction_type, therapy_ids).
- The `Moderated` concern gives a model `revisions`, `open_revisions`, last accepted revision, and a hook `on_revision_accepted`.

### 6.2 What the revise form sends

The revise form sends the whole desired state of the editable fields (not a patch) plus a required comment of at least 10 characters (`SuggestEvidenceItemRevision`, `fields: Types::Revisions::EvidenceItemFields`, "if no change is desired for a field, pass its current value"). The server does the diffing.

### 6.3 Server steps (`Actions::SuggestRevisionSet`)

1. Create a `RevisionSet`.
2. Build an unsaved "updated" object from the input and validate it in a revision context (`in_revision_validation_context = true`, `revision_target_id`). This runs the same model validators as submit, so an invalid combination (a Functional item with a disease) is rejected before any revision exists.
3. For each `editable_fields` entry compare current and suggested values (arrays compared sorted). Skip unchanged ones.
4. For each change, `Actions::SuggestRevision` looks for an existing `new` revision for the same subject, field and value. If one exists it is reused and no new row is made (de-duplication). Otherwise create the `Revision` and a "revision suggested" `Event`.
5. Errors: "You must change at least one field" when nothing differs; "All proposed revisions already exist" when every change duplicated an open one.
6. Return per-field results with `newlyCreated` flags so the UI can say which already existed.

```mermaid
flowchart TD
    SUB["Revise form submits desired state of all editable fields<br/>plus comment of at least 10 characters"] --> RS["Create RevisionSet"]
    RS --> VAL["Build unsaved updated object and validate it<br/>in revision context"]
    VAL -- "invalid combination" --> ERR1["Error, nothing saved"]
    VAL -- "valid" --> LOOP["For each editable field"]
    LOOP --> DIFF{"Current value differs<br/>from suggested?"}
    DIFF -- "no" --> NEXT["Skip"]
    DIFF -- "yes" --> EXIST{"Open new revision with the<br/>same field and value exists?"}
    EXIST -- "yes" --> REUSE["Reuse it, newlyCreated = false"]
    EXIST -- "no" --> MAKE["Create Revision, event revision suggested,<br/>newlyCreated = true"]
    NEXT --> DONE{"Any changes at all?"}
    REUSE --> DONE
    MAKE --> DONE
    DONE -- "none" --> ERR2["Error: change at least one field"]
    DONE -- "all duplicates" --> ERR3["Error: all proposed revisions already exist"]
    DONE -- "some new" --> OK["Return per-field results"]
```

For feature subtypes (gene, factor, fusion) revisions attach to the parent `Feature`, and are applied through `feature_instance`.

## 7. Review: accept and reject revisions

`srv/graphql/mutations/accept_revisions.rb` and `reject_revisions.rb`, backed by `Actions::AcceptRevisions` and `RejectRevisions`.

Revision status lifecycle:

```mermaid
stateDiagram-v2
    [*] --> new: suggested
    new --> accepted: editor accepts
    new --> rejected: editor rejects, or author withdraws
    new --> superseded: another revision on the same field is accepted
    accepted --> [*]
    rejected --> [*]
    superseded --> [*]
```

Who can accept a revision:

```mermaid
flowchart TD
    A["Accept request"] --> B{"All revisions status new,<br/>same subject, no two on same field?"}
    B -- "no" --> X1["Error"]
    B -- "yes" --> C{"Requester is the original submitter<br/>and item still submitted?"}
    C -- "yes" --> OK["Allowed"]
    C -- "no" --> D{"Role is editor or admin?"}
    D -- "no" --> X2["Error: must be an editor"]
    D -- "yes" --> E{"Valid conflict of interest<br/>statement on file?"}
    E -- "no" --> X3["Error: COI statement required"]
    E -- "yes" --> F{"Requester authored<br/>any of these revisions?"}
    F -- "yes" --> X4["Error: cannot accept own revision"]
    F -- "no" --> OK
```

Accept rules (from `ready?` and `authorized?`):

- Accept by a list of revision IDs or by a `revisionSetId` (exactly one).
- Every revision must be `new`, belong to the same subject, and not touch the same field twice. Conflicts must be resolved by picking one.
- The user must be an editor or admin (`Role.user_is_at_least_a?`, roles `curator < editor < admin`), have a valid conflict-of-interest statement on file (`has_valid_coi_statement?`), and not be the author of any revision they accept.
- Exception: the original submitter may accept revisions on their own item while it is still `submitted`.
- An optional comment of at least 10 characters may be attached.
- A separate resolver, `ValidateRevisionsForAcceptance`, lets the UI pre-check a selection and show errors before the editor clicks accept. It mirrors the same rules and returns `validationErrors` and `genericErrors`.

```mermaid
sequenceDiagram
    actor ED as Editor
    participant UI as Revisions tab
    participant VR as validateRevisionsForAcceptance
    participant MU as acceptRevisions mutation
    participant AC as Actions::AcceptRevisions
    participant DB as PostgreSQL

    ED->>UI: selects revisions
    UI->>VR: revisionIds
    VR-->>UI: validationErrors and genericErrors, shown before clicking
    ED->>UI: clicks Accept
    UI->>MU: ids or revisionSetId, optional comment
    MU->>MU: ready? and authorized? checks
    MU->>AC: perform in one transaction
    AC->>DB: lock revisions and subject
    AC->>DB: assign suggested_value to the record, save! revalidates
    AC->>DB: mark revisions accepted
    AC->>DB: mark rival new revisions on the same field superseded
    AC->>DB: events revision accepted and revision superseded
    AC->>AC: subject.on_revision_accepted
    AC-->>MU: accepted and superseded lists
    MU-->>UI: updated revisions
```

What accept does (`Actions::AcceptRevisions`), inside one transaction:

1. Lock the revisions and the subject row.
2. Assign every `suggested_value` onto the real record and `save!`, which runs model validations again.
3. Mark each revision `accepted`; every other open revision on the same subject and field becomes `superseded`, with its own event.
4. Write "revision accepted" events and call `subject.on_revision_accepted`.

Reject is simpler: lock, set `rejected`, write a "revision rejected" event. The mutation (`reject_revisions.rb`) differs from accept in two ways: the comment explaining the reasoning is required, and any user may reject a revision they submitted themselves (withdrawal). Everyone else needs the editor role and a valid conflict-of-interest statement.

## 8. Review: moderating new submissions

New Evidence Items and Assertions enter as `submitted`. `ModerateEvidenceItem` (and `ModerateAssertion`) change the status to `accepted`, `rejected`, or back to `submitted` ("reverted").

- Rejecting or reverting requires a comment; accepting must not have one.
- An item's own submitter may reject it but may not accept it.
- Anyone else needs editor role.
- Setting the same status again is an error. The status change locks the row, writes an event, and queues `UpdateMolecularProfileScore` so the profile's score reflects only accepted evidence.
- Assertions have a further step: `ApproveAssertion` and `RevokeApproval`, with organisation-level approval permissions (`validate_user_approving_as_org`).

Entity status lifecycle:

```mermaid
stateDiagram-v2
    [*] --> submitted: contributor submits
    submitted --> accepted: editor accepts, no comment, not the submitter
    submitted --> rejected: editor rejects with comment, or submitter withdraws
    accepted --> submitted: editor reverts with comment
    rejected --> submitted: editor reverts with comment
    accepted --> rejected: editor rejects with comment
    rejected --> accepted: editor accepts, no comment
```

The transitions out of `accepted` and `rejected` follow from the mutation allowing any status change that is not a no-op. I read the mutation and its checks, not every client path, so treat the exact set of buttons shown in the UI as unverified.

Moderation decision rules:

```mermaid
flowchart TD
    R["Moderate request with new status"] --> S{"Same as current status?"}
    S -- "yes" --> E0["Error: already that status"]
    S -- "no" --> N{"New status?"}
    N -- "rejected or submitted" --> C1{"Comment given?"}
    C1 -- "no" --> E1["Error: comment required"]
    C1 -- "yes" --> P1{"Rejecting own submission?"}
    N -- "accepted" --> C2{"Comment given?"}
    C2 -- "yes" --> E2["Error: do not supply a comment"]
    C2 -- "no" --> P2{"Requester is the submitter?"}
    P2 -- "yes" --> E3["Error: cannot accept own evidence"]
    P2 -- "no" --> RL{"Editor or admin?"}
    P1 -- "yes" --> GO["Lock row, set status, write event,<br/>queue molecular profile score update"]
    P1 -- "no" --> RL
    RL -- "no" --> E4["Error: must be an editor"]
    RL -- "yes" --> GO
```

Client side: `app/components/shared/moderate-entity-buttons/` shows the accept, reject and revert buttons with a confirmation modal that asks for the comment. The curation dashboard `app/views/curation/curation-queues/` has `pending-evidence`, `pending-assertions`, `pending-revisions` and `pending-sources` queues. Per-entity revision pages (`evidence-revisions`, `variants-revisions`, and so on) use the shared `app/components/revisions/` components, including `revision-value-diff` for before and after views. The activity feed has an entry component per activity type (suggest, accept, reject, moderate).

I did not find role checks in `revision-list.component.ts`; the server is the authority and the client just surfaces errors from `ValidateRevisionsForAcceptance`.

## 9. Other review-adjacent features

- Flags (`FlagEntity`, `ResolveFlag`): anyone can flag an entity; editors resolve. Flaggable entities have a flags tab.
- Comments with subscriptions: `Commentable` and `Subscribable` concerns; users auto-subscribe to what they submit and moderate.
- Source suggestions (`SourceSuggestion`, status `new | curated | rejected`): contributors suggest papers to be curated, editors update status. The evidence form can prefill from a suggestion (`sourceSuggestionValues` query).
- Deprecation (`DeprecateVariant`, `DeprecateFeature`, `DeprecateComplexMolecularProfile`): entities are never hard deleted; they are marked deprecated with a reason and filtered out of typeaheads.
- Leaderboards and activity timestamps come from the `Activity` rows.

## 10. Lessons for HeritageGraph

HeritageGraph already differs in a key way: forms and models are generated from `ontology/HeritageGraph.yaml` (`make generate`), so field lists and enums have one source. CIViC pays for not doing this with duplicated rules in Ruby and TypeScript. Ideas worth considering, each as an incremental change under the repo rules in `CLAUDE.md`:

1. **Per-field revisions with automatic de-duplication.** CIViC stores one `Revision` per changed field, reuses an identical open one, and supersedes rivals on accept. HeritageGraph's `Revision` and `Activity` pattern could be compared against this for conflict handling. Any change here touches the review workflow, which `CLAUDE.md` puts under Discord discussion first.
2. **Server returns a validation preview.** `ValidateRevisionsForAcceptance` lets reviewers see problems before clicking accept. A similar read-only endpoint is a small additive feature.
3. **Query-string prefill and clone.** `observeQueryParam` plus `?existingEvidenceId=` are cheap, high-value additions to a form system.
4. **Dependent-field state.** Compact `validStates` tables driving which fields are required or disabled, with the explanation shown inline ("does not include associated diseases"), is clearer than silent hiding. If HeritageGraph keeps such rules in the ontology, the UI could read them rather than re-declare them.
5. **Typeahead hygiene.** One query per vocabulary, hard result caps, prefix matches ranked above substring matches, aliases as a fallback, deprecated terms excluded, `switchMap` plus a single reused `watch` ref. Highlighting the matched text and showing the external ID next to the label helps users disambiguate.
6. **Quick-add that returns `new: true or false`.** Lets the UI say "found existing" instead of creating duplicates. Note that CIViC lets any logged-in user create vocabulary terms with no review; whether that fits cultural-heritage terms is a policy question, not a technical one.
7. **Comment mentions as a typeahead with live preview.**

Remember the repo rule on Nepali: new strings go to `en.json` only.

## 11. Could this become a reusable library? LinkML YAML to UI forms for any site

Short answer: yes, a useful core is feasible, and HeritageGraph already contains about half of it. The part that does not generalise is the review workflow, which should be an optional plugin and not part of the core.

This section is a design exploration, not a plan to build. Extracting a library from the platform is a large refactor, so under `CLAUDE.md` it needs maintainer discussion on the CAIR-Nepal Discord before any work starts.

### 11.1 What HeritageGraph already has

| Piece | Where | Reusable as is? |
|---|---|---|
| LinkML schema as the single source | `ontology/HeritageGraph.yaml` | The schema is project specific; the approach is not |
| Schema to registry compiler | `tools/linkml_generate_registry.py`, `heritage_graph/apps/cidoc_data/ontology_builder.py` (`_range_to_field_type`), `linkml_loader.py` | Logic is reusable; it imports Django app code today (`pagemap_compiler`), so it is not yet standalone |
| Registry output | `heritage_graph_ui/src/lib/ontology/registry.generated.json` and `.ts` | JSON is framework neutral |
| Field type vocabulary | `src/lib/ontology/types.ts` (`FieldType`: text, textarea, number, date, edtf_date, geo_point, select, multiselect, boolean, url, coordinates, relation, float, media) | Yes, with generalisation |
| Renderer-agnostic form model | `src/lib/ontology/form-ir.ts` (`literal`, `enum`, `relation`, `coordinates`, `group` field kinds) | Yes, this is the seed of the core contract |
| UI overlays kept out of the schema | `tools/ui-classmap.yaml`, `ui-pagemap.yaml`, `ui-presentation.yaml`, `ui-mapping.yaml`, `ui-vizmap.yaml` | Yes, the overlay idea is the key design choice |
| Generated enums, serializers, SHACL, OWL | `make generate`, `make shacl`, `make owl-ttl`, `tools/generate_serializers.py` | Partly; backend targets are Django specific |
| Drift guard | `make check` fails if generated files are stale | Yes, copy the idea |

CIViC has none of this, so it is a contrast and not a source of reusable code. What CIViC does show is what the generated output must still support: typeahead with quick-add, dependent fields, deep-link prefill, clone and revise modes.

### 11.2 Proposed layering

```mermaid
flowchart TD
    LM["LinkML schema YAML<br/>classes, slots, enums, rules"] --> SV["Schema reader<br/>LinkML SchemaView"]
    OV["Overlay YAML<br/>labels, order, widgets, endpoints,<br/>typeahead and quick-add settings"] --> CORE
    SV --> CORE["Core compiler<br/>schema + overlay to Form IR JSON"]
    CORE --> IR[("Form IR JSON<br/>renderer and framework neutral")]
    IR --> R1["React renderer<br/>shadcn or plain HTML"]
    IR --> R2["Web Components renderer<br/>any site, no framework"]
    IR --> R3["Angular Formly adapter"]
    IR --> VAL["Validation<br/>client validators and server checks"]
    LM --> JS["LinkML gen-json-schema"]
    JS --> VAL
    IR --> SRV["Server adapters<br/>DRF serializers, FastAPI or Pydantic, GraphQL"]
    IR -.-> WF["Optional plugin<br/>revisions, moderation, activity log"]
```

Design rules that keep it reusable:

1. **The IR is the contract.** Everything left of the IR is a compiler; everything right is a renderer or adapter. The IR is plain JSON with a version number, so a Python server, a Node build step and a browser can all read it.
2. **The schema stays clean.** LinkML describes data, not screens. Labels, order, widgets, typeahead endpoints and help text live in a separate overlay, as HeritageGraph's `ui-*.yaml` files already do. Where LinkML has a native place (`title`, `description`, `rank`, `annotations`) the compiler uses it, and the overlay wins on conflict.
3. **Do not reinvent what LinkML generates.** Use `SchemaView` for inheritance and `slot_usage`, and use `gen-json-schema` output for the validation layer. Before building a renderer, check whether an existing JSON Schema form library (for example JSON Forms or react-jsonschema-form) covers the basic cases, and build only the heritage-specific parts on top: relation typeahead, quick-add, and dependent fields.
4. **Renderers are thin and replaceable.** The first one is React because that is the existing stack. A Web Component build is the route to "any website".

### 11.3 How LinkML constructs map to form behaviour

| LinkML construct | Form IR result | Notes from CIViC and HeritageGraph |
|---|---|---|
| `range: string`, `integer`, `float`, `boolean`, `date`, `datetime`, `uri` | literal field with matching `valueType` | `edtf_date` and `geo_point` are overlay-selected specialisations |
| `range:` an enum | enum field, options from `permissible_values` | `meaning:` can link each value to an external term (HeritageGraph already emits SKOS from it) |
| `range:` another class | relation field with typeahead against that class's endpoint | The CIViC entity-select pattern; endpoint, search parameter and result template come from the overlay |
| `multivalued: true` | multi-select or repeating group | CIViC encodes this in the type name (`multi`); the IR should use a flag |
| `required: true`, `recommended: true` | required marker, soft warning | |
| `pattern`, `minimum_value`, `maximum_value`, `minimum_cardinality` | client validators | Also enforced on the server from the same source |
| `identifier: true` | read-only or generated | |
| `description`, `title`, `comments` | help text, label, tooltip | CIViC puts these in per-field `props`; here they come from the schema |
| `is_a`, `mixins`, `slot_usage` | the induced slot list for a class | Use `SchemaView` induced slots so subclasses inherit correctly |
| `any_of`, `exactly_one_of` | alternative sub-forms | Needs a decision on UI |
| `rules` (preconditions and postconditions) | dependent fields: show, require, forbid, restrict options | This is the direct counterpart of CIViC's `validStates` table; defining it once in the schema removes the client and server duplication CIViC has |
| `unit` | unit label next to the input | |

### 11.4 The hard parts

1. **Dependent fields.** CIViC hand-writes the "if type is Functional then no disease, restricted significance" table twice. LinkML `rules` can express this once. The work is compiling `rules` into a small declarative condition format in the IR (`when`, `then: require | forbid | restrictOptions`) that a renderer evaluates and the server also checks. This is the most valuable and the most uncertain piece, because LinkML rules are not fully general.
2. **Typeahead and quick-add.** The core cannot know your endpoints or ranking. The overlay must name the endpoint, the query parameter, the minimum search length, the result label template, and whether quick-add is allowed. The renderer interface should take a data-source adapter (`search(term)`, `getById(id)`, `create(draft)`), as CIViC's mixin does with its typeahead and tag queries.
3. **Provenance and multilingual labels.** HeritageGraph needs per-value provenance and, later, translations. The IR should carry stable keys and not baked-in English strings so these can be added without changing the contract. Note the current repo rule: Nepali is paused, so only English labels are produced for now.
4. **Review workflow.** Per-field revisions, accept and reject, and moderation are domain behaviour with security rules. A library can offer a contract (the revise form posts desired state, the server diffs) and a reference implementation, but should not ship the permission model.
5. **Backend neutrality.** The Django pieces (`ontology_builder.py`, `pagemap_compiler.py`, generated serializers) would need either an adapter interface or a clean split into a Python package that has no Django import.
6. **Maintenance cost.** Every renderer is a long-term commitment. One renderer plus a stable IR is a sensible stopping point for a first release.

### 11.5 A cautious path, smallest steps first

| Step | Outcome | Size |
|---|---|---|
| 0 | Write down the IR as a versioned JSON Schema, starting from `form-ir.ts` and `types.ts`; check the registry output conforms | Small, additive |
| 1 | Make `linkml_generate_registry.py` run without importing Django, with a tiny sample schema outside HeritageGraph as a test | Small |
| 2 | Compile LinkML `rules` into dependent-field conditions for one HeritageGraph class and compare with hand-written behaviour | Medium, proves the riskiest idea |
| 3 | Extract the renderer-independent typeahead and quick-add contract (data-source adapter) | Medium |
| 4 | Publish as a separate package with a second example schema (for example a small library catalogue) to prove it is not HeritageGraph shaped | Larger, needs maintainer approval |
| 5 | Optional: Web Component renderer for embedding on any site | Larger |

Steps 0 and 1 fit the repo's "incremental only" rule if they keep current behaviour and appearance. Steps 4 and 5 are the large ones that need Discord first.

### 11.6 How to judge whether it is worth it

Build it only if at least one other project (inside CAIR-Nepal or outside) wants to use it, because a library with one user is just an internal module with more overhead. A good test before step 4: take a second, unrelated LinkML schema, write only an overlay file, and see how much of a working contribution form comes out with no code changes. If most of it does, the library is real. If the overlay turns into code, the abstraction is wrong.

### 11.7 Licensing note

CIViC is MIT licensed, so studying its approach is fine. Any code copied from it, even a pattern as small as the typeahead mixin, must keep the copyright notice. Writing an independent implementation from the ideas in this guide does not carry that requirement.

## 12. What I did not read

To avoid over-claiming:

- `molecular-profile-builder` and the molecular profile expression editor (CIViC-specific boolean expressions over variants).
- `Importer::DiseaseOntologyMirror`, `Graph::HasGraphStructure`, and the other ontology importers' internals.
- The Assertion form (AMP/ACMG/ClinGen code logic) beyond the shared state base.
- Access control for reads, API keys and rate limits.
- Four files under `region-variant-select /` (directory name has a trailing space, which Windows cannot check out). They can be read with `git show HEAD:<path>` from inside `civic-v2/`.
- Everything on the live site itself; nothing was requested from civicdb.org.

## 13. Where to look next

| Topic | File |
|---|---|
| Form engine setup | `client/src/app/forms/forms.module.ts`, `forms.options.ts` |
| Best single example of a form | `client/src/app/forms/config/evidence-submit/` and `evidence-revise/` |
| Typeahead engine | `client/src/app/forms/mixins/entity-select-field.mixin.ts` |
| Typeahead server queries | `server/app/graphql/types/queries/typeahead_queries.rb` |
| Dependent fields | `client/src/app/forms/states/` |
| Revision creation | `server/app/models/actions/suggest_revision_set.rb`, `suggest_revision.rb` |
| Acceptance and rejection | `server/app/graphql/mutations/accept_revisions.rb`, `server/app/models/actions/accept_revisions.rb` |
| Moderation | `server/app/graphql/mutations/moderate_evidence_item.rb` |
| Validation rules | `server/app/validators/evidence_item_validator.rb` |
