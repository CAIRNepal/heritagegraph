# Dataset submission: Turtle to catalog mapping

Research spike for issue #160 (sub-issue of spec #152). It fixes the mapping that
ticket #161 (catalog sync on approval) implements, and what the first shapes
require. Everything below was read from the code at the time of writing.

## 1. What data exists

| Source | Shape | Use |
|---|---|---|
| `data/wikidata/heritage-snapshot.json` (frozen, 477 entities, 303 images) | JSON: labels en/ne/new, one English description, instanceOf, claims (P131, P276, P825...), coord, image, inception | Imported by `import_wikidata_heritage` straight into Postgres rows. Closest realistic content. Not Turtle. |
| `data/reconciled/danam-heritagegraph.nq` (DANAM) | N-Quads, ~23.6k subjects, instance IRIs under `https://data.cair-nepal.org/heritagegraph/` | **Not in the repo**; only the importer (`danam_import/`) and `documentation/research/DANAM_CORPUS_INTEGRATION_REPORT.md` exist. Imported via `LodExternalIdentity`, never by loading into `graph/public`. |
| `contribute-test-data/*.csv` | Form test rows | Not RDF. |
| `ontology/*.ttl`, `ontology/lod/*.ttl` | T-Box, void, linkset, SKOS | No instance data. |

There is **no real Bhaktapur dataset in Turtle in the repo**. The fixture
`heritage_graph/apps/dataset_submissions/tests/fixtures/sample_bhaktapur.ttl` is
derived from four Wikidata snapshot entities (Nyatapola, Bhairavnath temple,
Biska Jatra, Bhairava) and is illustrative only. **The real pilot file is still
needed** (section 8).

## 2. Resource IRI to row

`apps/graph/kg_engine/uris.py`:

- `resource_uri_for_instance(row)` gives `{RDF_RESOURCE_BASE_URI}/{registry key}/{pk}`. The key comes from `cidoc_registry_keys.DJANGO_MODEL_TO_REGISTRY_CLASS_KEY` (`structure`, `monument`, `festival`, `deity`, `person`, `guthi`, `ritual`).
- `metadata_model_and_pk_for_resource_uri(iri)` is the inverse: exactly two path segments, key resolves to a `MetaData` model. It returns the pk as a **string with no existence check**.
- All these models use `AutoField` integer pks, and `HeritageAssertion.object_id` / `object_object_id` are `PositiveIntegerField`. A contributor cannot mint a pk, and a UUID or slug cannot be one.
- Precedent for foreign IRIs: `LodExternalIdentity(external_iri, content_type, object_id)` (Wikidata and DANAM importers). It makes re-imports idempotent.

**Recommended rule (one rule):**

1. Subject IRI must be `{resource base}/<key>/<token>`, `<key>` one of the keys in section 3, `<token>` matching `[A-Za-z0-9._-]{1,64}`.
2. Resolve in this order. (a) A `LodExternalIdentity` with `external_iri` equal to the subject IRI whose row exists: update it. (b) `<token>` is all digits and a row of that model with that pk exists: update it (this is how a file updates a record already on the site). (c) Otherwise create a new row with an auto pk and write `LodExternalIdentity(external_iri=<subject IRI>, import_pass="dataset_submission")`.
3. Never create a row with a contributor-chosen pk (sequence collisions). A digits-only token that matches no row is treated as new (case c), not as an error.
4. The public IRI of a created row is the pk-derived one (`resource/<key>/<pk>`, `hg-<key>-<pk>` on the site). The contributor's IRI stays resolvable through the identity row and is kept in the submission's named graph. The spec line "contributor's IRI is kept as the canonical IRI" cannot hold without changing `resource_uri_for_instance`; recommend we do not.
5. The `<key>` in the IRI must agree with the subject's `rdf:type` class (section 3); a mismatch is a validation error.

Note `LodExternalIdentity.external_iri` is globally unique (`URLField`, max 500). Two datasets using the same IRI hit the same row, which is the spec's "later dataset overwrites" decision. The LOD dereference does not resolve identity IRIs today; confirm whether it should.

## 3. Classes

Catalog is `apps/cidoc_data/public_catalog.py` `KINDS`. Class IRIs come from the registry `classUri` and `ontology/shapes/generated-heritagegraph-minimal-shacl.ttl`. `hg:` is `https://cair-nepal.org/heritagegraph/`, `crm:` is `http://www.cidoc-crm.org/cidoc-crm/`.

| Key | Model | `rdf:type` the file must use | CRM class (catalog) | Shape exists | Required by shape |
|---|---|---|---|---|---|
| structure | ArchitecturalStructure | `hg:ArchitecturalStructure` | E22 | yes | label |
| monument | Monument | `hg:BuddhistMonument` | E22 | yes | label |
| festival | Festival | `hg:Festival` | E7 | yes | label |
| deity | Deity | `hg:Deity` | E28 | yes | label |
| person | Person | `crm:E21_Person` | E21 | yes | label |
| guthi | Guthi | `hg:Guthi` | E74 | yes | label, `hg:guthiType` |
| ritual | RitualEvent | `hg:RitualEvent` | E7 | yes | label |
| location | Location | `crm:E53_Place` | E53 | yes | label |
| tradition | Tradition | `hg:ReligiousTradition` | E55 | yes | label |
| iconography | IconographicObject | `hg:IconographicObject` | E22 | yes | label |
| event | Event | `hg:HistoricalEvent` | E5 | yes | label |

Mismatch: `KINDS["monument"].class_iri` says `hg:Monument`, which does not exist in the ontology. The registry class (and the shape target) is `hg:BuddhistMonument`. Accept `hg:BuddhistMonument` in files; correct the catalog constant separately.

Subclasses: shapes target the exact class. The ontology defines subclasses such as `hg:ReligiousStructure` and `hg:DhungeDhara` (DANAM uses them). With inference `none`, a subclass-typed node is not guaranteed a shape. v1: require one of the exact IRIs above. Later: map `ReligiousStructure` to Temple, `WaterStructure` to Pokhari, plus `DhungeDhara`, `Stupa`, `Chaitya` onto `structure_type` (same table as `danam_import/constants.py` `STRUCTURE_TYPE_BY_RDF`).

## 4. Properties to row fields

Predicate IRIs are the registry `slot_uri` values (`heritageGraph:` expands to `hg:`). Registry slot keys do **not** match Django field names, so #161 needs an explicit table (below). "Catalog shows" comes from the `KINDS` facts, summary and search fields.

### Common to all classes

| Predicate | Row field | Catalog shows | Notes |
|---|---|---|---|
| `rdfs:label` @en | `name` (200 chars) | title, search | English label, else first `ne`. `has_publishable_label` needs >= 2 chars or the row is withheld. |
| `rdfs:label` all languages | `labels` JSON `{"en":..., "ne":...}` | `name_ne` = `labels["ne"]`, Devanagari search | Keep `ne` and `new` only if Devanagari (as the Wikidata importer does). |
| `crm:P3_has_note` | `note` (structure, monument, festival, deity, guthi, ritual, iconography); **`biography` for person** and **`description` for location, tradition and event** (no `note` field) | summary, paragraphs | No ontology predicate exists for a general description; `MetaData.description` stays unmapped. Prefer the @en literal. |
| `rdf:type` | which model | class label, ontology block | section 3 |
| `schema:image` (not in shapes; the public projection already emits it) | `media` JSON `[{url, license, licenseUrl, artist, source, descriptionUrl}]` | image on card and record | Only `https://` URLs are shown. A bare URL carries no licence (gap 5). |

### Per class

| Key | Predicate | Row field | Catalog shows |
|---|---|---|---|
| structure, monument | `hg:hasArchitecturalStyle` | `architectural_style` (structure only; Pagoda, Shikhara, Stupa, Dome, Mughal, Rana_Neoclassical, Mixed, Other) | "Architectural style" (structure) |
| structure, monument | `hg:existenceStatus` | `existence_status` (Extant, PartiallyExtant, Destroyed, Lost, Hypothetical, Unknown) | "Status" |
| structure, monument | `geo:asWKT` `POINT(lon lat)` | `point` (CharField `"lat, lng"` when GIS is off; reuse `wikidata_import._point`) | map coordinates |
| structure, monument | `crm:P55_has_current_location` to an IRI | `location_name` = label of the target node if it is in the file; an edge when the target is a place in the file or a published Location (section 5) | "Location" |
| structure | `crm:P46_is_composed_of`, `hg:managedByGuthi`, `hg:participatesInRitual` | edge (section 5) | relations |
| festival, ritual | `hg:ritualType` | `ritual_type` (ritual, choices) or `festival_type` (festival, free text) | "Type" |
| festival, ritual | `hg:lunarDateTithi`, `hg:recurrencePattern` | `lunar_date_tithi`, `recurrence_pattern` (ritual only; festival has no such field) | facts (ritual) |
| festival, ritual | `hg:routeDescription` | `route_description` | summary |
| festival, ritual | `crm:P7_took_place_at` | `location_name` from the target's label if in the file | "Location" |
| festival, ritual | `hg:invokesDeity`, `crm:P9i_forms_part_of`, `crm:P9_consists_of`, `hg:managedByGuthi`, `hg:performedByGroup`, `crm:P8_took_place_on_or_within` | edge | relations |
| ritual | `crm:P14_carried_out_by` | `performed_by` only when the object is a literal; IRI targets become an edge | "Performed by" |
| deity | `hg:hasReligiousTradition` | `religious_tradition` (CharField) from the target's label if in file, else skipped | "Tradition" |
| deity | `hg:isInvokedInRitual` | edge | relations |
| person | `hg:expertiseArea` | `occupation` | "Occupation" |
| person | `crm:P107i_is_current_or_former_member_of`, `crm:P14i_performed` | edge | relations |
| person | none | `aliases`, `birth_date`, `death_date` have **no usable predicate**; the ontology has `hg:birthTimespan` / `hg:deathTimespan` as relations to a TimeSpan node | "Born", "Died" unreachable in v1 |
| location | `geo:asWKT` `POINT(lon lat)`, `hg:placeType` | `point`, `type` | map coordinates, "Type" |
| iconography | `dcterms:created`, `dcterms:spatial` or `crm:P55_has_current_location` | `creation_date`, `location_name` | "Created", "Location" |
| event | `dcterms:created` | `start_date`; `type` is `historical` on create | "Began" |
| guthi | `hg:guthiType` | `guthi_type` (SiGuthi, JatraGuthi, PujaGuthi, TempleGuthi, NashaGuthi, SanaGuthi, SanGuthi, RajGuthi, Other) | "Type" |
| guthi | `hg:performsRitual`, `crm:P50i_is_current_keeper_of`, `crm:P107_has_current_or_former_member` | edge | relations |

Not reachable from any ontology predicate, so Turtle cannot supply them in v1: `structure_type` (set `Other`, or derive from subclass later), `construction_date`, `condition`, `monument_type`, festival `date` and `duration`, `guthi.location`, `guthi.managed_structures`, ritual `date`. The only long-text predicate is `P3_has_note`.

Unmapped triples stay in the named graph only (as the spec says). Enum values that match no choice produce a validation warning and are skipped, not guessed.

## 5. Relations

The catalog reads `HeritageAssertion` rows (`public_catalog.relations_for`) with `reconciliation_status="accepted"`, `asserted_property` starting `relationship.`, an object entity set, `supersedes` null, and both ends passing `published_metadata_q()`.

- An object-valued predicate whose target is another subject in the file, or an existing row of one of the classes in section 3, becomes `HeritageAssertion(content_type, object_id, object_content_type, object_object_id, asserted_property="relationship.<slot key>", asserted_value="", reconciliation_status="accepted", confidence="likely", source=<DataSource>, source_citation=<dataset citation>, contributed_by="dataset:<submission uuid>", attributed_to_agent=same)`. `contributed_by` must not be in `TEST_ASSERTION_CONTRIBUTORS`. Resolve targets with the section 2 rule. Idempotency key: (subject, object, asserted_property), as in `wikidata_import._upsert_edge`.
- The code after `relationship.` is the **registry slot key**, not the predicate local name. Build the table by reversing `get_effective_registry_payload()` `slot_uri`, not by hand. Examples: `hg:invokesDeity` to `invokes_deity`, `hg:participatesInRitual` to `participates_in_ritual`, `hg:managedByGuthi` to `managed_by_guthi`, `crm:P46_is_composed_of` to `has_component`, `crm:P9i_forms_part_of` to `is_part_of_festival`, `crm:P9_consists_of` to `includes_ritual_event`, `hg:hasReligiousTradition` to `has_religious_tradition`, `hg:isInvokedInRitual` to `is_invoked_in_ritual`, `crm:P50i_is_current_keeper_of` to `holds_custody_of`, `crm:P107_has_current_or_former_member` to `has_membership`, `crm:P107i_is_current_or_former_member_of` to `member_of_group`, `crm:P14i_performed` to `carried_out_activity`, `hg:performsRitual` to `performs_ritual`, `crm:P7_took_place_at` to `took_place_at`, `crm:P55_has_current_location` to `has_current_location`.
- `PREDICATE_LABELS` in the catalog covers only some codes; others display as the capitalised code. Not a blocker.
- `dedicated_to` and `located_in` (used by the Wikidata importer and the catalog labels) have **no ontology predicate**, and `commissioned_by` is declared in the ontology but is not a registry slot. They cannot be written as ontology predicates in a Turtle file in v1. Decision needed: add predicates, or rely on `crm:P55_has_current_location` for "located at".
- A place slot (`has_current_location`, `took_place_at`, `start_place`, `end_place`, `route_places`, `hypothesized_location`) takes a place the file describes (`crm:E53_Place`, created or updated like any other subject) or a published `Location` found by a bound external IRI or `<resource base>/location/<pk>`. A pk match for a place is refused when the file gives the node a different name, both as a link target and as a subject: places are numbered by imports, so a number alone says little.
- Targets outside the classes in section 3 (Production, Consecration and other events of custody) produce no edge.
- Claims already on a link decide what an upload may do. A rejected or disputed claim, an accepted claim that no dataset holds (a curator's or an import's), a claim a curator retired and a claim replaced by a newer one are left alone. A link keeps one row; every dataset that states it is recorded in `dataset_submission_assertion_support`. A link that a withdrawal retired comes back with a later upload that states it.
- An edge waits until both ends are published; `rdf_signals._publish_edges_touching` projects it when the second end is published, so creation order does not matter.

## 6. What the first shapes must require

The generated shapes require a label for every class (guthi also `hg:guthiType`); everything else is optional and the shapes are open. The "dataset profile" shapes should add, for every subject in the resource namespace:

| Constraint | Why |
|---|---|
| exactly one `rdf:type`, from the IRIs in section 3 | the class is the dispatch key; a file with only unsupported classes must report "nothing publishable" |
| `rdfs:label` min 1, at least one `@en` or `@ne` | `name` needs a value; Nepali label feeds `name_ne` |
| label length >= 2 | `has_publishable_label`, otherwise the row is created but withheld |
| IRI `<key>` segment equals the class key | section 2 rule 5 |
| object-valued predicates are IRIs (`sh:nodeKind sh:IRI`) | already in the generated shapes |
| guthi: `hg:guthiType` | already in the generated shapes; model field is required |

Do not require more in v1. The real data has not been inspected, and the Wikidata snapshot has many valid records with only a label and a note. Optional: a `crm:P3_has_note` check as a warning (visible text), not an error.

## 7. Publication flags and DataSource credit

A row is visible only when both gates pass. `published_metadata_q()` (`list_visibility.py`): `status` in `accepted | merged | published` (or null/empty) and `access_tier == "public"`. `is_published_for_rdf()` (`publication_policy.py`): canonical status not withheld, `access_tier` public, and `has_publishable_label` (name >= 2 chars).

Set on every created or updated row:

| Field | Value |
|---|---|
| `status` | `"accepted"` |
| `access_tier` | `"public"` (sensitive datasets are blocked at approval) |
| `contributor` | submitting user's username on create; an existing row keeps its original `contributor` |
| `name`, `labels` | section 4 |
| `source` (FK `DataSource`) | the submission's DataSource (below) |
| `source_citation` | one line: dataset title, institution, licence, submission id |
| `field_sources` | optional, per mapped field, e.g. `{"labels": "dataset <id>"}` |

Saving a row fires `rdf_signals.queue_entity_projection` via `transaction.on_commit`, which writes the public graph. Catalog sync and the status change share one transaction (spec), so no extra publish call is needed. On update of an existing row, set `source` and `source_citation` to the new dataset (spec: attributed to that submission) and overwrite only the fields present in the file.

**DataSource** (`cidoc_data.models.DataSource`, UUID pk), one per submission, created idempotently (look up by `pid`):

| Field | Value |
|---|---|
| `name` | submission title |
| `source_type` | `"web"` (Web Resource; a catalogue or museum list is not a field survey) |
| `citation` | `"<title>. <institution>. Licence: <licence name> (<licence IRI>)."` The title loses a `(part i of n)` ending. The submission id is in `pid`; the SHA-256 is on the submission. |
| `pid` | graph IRI `.../graph/submission/<uuid>` (`url` stays blank) |
| `datacite_publisher` | institution (the default is `"CAIR-Nepal"`, so set it) |
| `datacite_creator` | contributor display name |
| `datacite_publication_year`, `datacite_resource_type` | approval year, `"Dataset"` |
| `access_tier`, `ingest_status`, `contributed_by` | `"public"`, `"ready"`, the submitting user |
| `note` | rights statement |

**Gap: there is no licence column.** `DataSource` and the catalog have nowhere to store the licence as data, and `public_catalog.record()` hard-codes `"license": "Record data: CC BY 4.0 (CAIR-Nepal)..."`. A CC0 or BY-SA dataset would be mislabelled. #161 should either add `DataSource.license_iri` and read it in `record()`/`sources_for()`, or accept licence-in-citation only (visible via `sources`, headline licence line still wrong). Recommend the column; it is the only schema change this mapping needs.

## 8. Gaps and open questions

1. **Real pilot file missing.** Which classes and predicates it uses decides how many facts are reachable. Re-run this note against it before #161 closes.
2. New-IRI policy (section 2): confirm opaque tokens, `LodExternalIdentity` binding, pk-derived public IRI.
3. Licence column (section 7).
4. `hg:Monument` vs `hg:BuddhistMonument` in `KINDS` (section 3).
5. Images: a bare `schema:image` has no licence. Decide whether the dataset licence applies, or skip images until a licence-bearing predicate is agreed.
6. Facts the catalog shows that Turtle cannot supply (`structure_type`, dates, persons' birth and death, festival date): add ontology predicates or accept a sparse facts panel.
7. `dedicated_to`, `located_in`, `commissioned_by` have no usable ontology predicate.
8. Updating a row owned by another contributor: the spec's "overwrite mapped fields" differs from the Wikidata importer, which only enriches curated rows. Confirm.
9. Unpublish must touch only rows created solely by that submission. Track this (for example `LodExternalIdentity.import_pass` plus the row's `source`).
10. `point` storage depends on GIS availability (`"lat, lng"` string or PointField); parse WKT in one helper.

## 9. Fixture

`heritage_graph/apps/dataset_submissions/tests/fixtures/sample_bhaktapur.ttl`: 4 subjects (2 structures, 1 festival, 1 deity), 24 triples, labels in `@en` and `@ne`, two relations (`hg:participatesInRitual` structure to festival, `hg:invokesDeity` festival to deity). Verified with pySHACL 0.40, `inference="none"`, against the generated shapes file: conforms. Removing one label gives a `MinCount` violation on `rdfs:label`. Expected sync result: 2 structures, 1 festival, 1 deity created (new tokens) and 2 `HeritageAssertion` edges.

## 10. Decisions (implemented in ticket #161)

- The public IRI of a created row stays pk-derived (`resource/<key>/<pk>`, `hg-<key>-<pk>` on the site, Wikidata QID when linked). The spec line "the contributor's IRI is the canonical IRI" does not hold; the contributor's IRI resolves through `LodExternalIdentity` (`import_pass="dataset_submission"`) and stays in the submission's named graph.
- Licence column added: `DataSource.license_iri` (migration `0027`). `public_catalog.record()` shows `Record data: <label> (<publisher>)` for the three CC licences; a blank value keeps the old CC BY 4.0 (CAIR-Nepal) line.
- `KINDS["monument"].class_iri` is now `hg:BuddhistMonument`.
- Row resolution, field table and relations follow sections 2, 4 and 5. Untagged labels count as English. `structure_type`, `ritual_type` and `guthi_type` fall back to `Other` on create when the file omits or garbles them. An existing row keeps its original `contributor`; `source` and `source_citation` move to the new dataset.
- The validation report's `catalog_preview` is filled at upload by a validation step (`validation.catalog_preview_step`) using the same planner as the sync.
- Not done in v1: removing edges that disappear from a later file, subclass typing, images, and HTTP unpublish.

## 11. Decisions (implemented in ticket #163, unpublish)

- Created vs updated is recorded at sync time in `DatasetCreatedRow` (`submission`, `content_type`, `object_id`; migration `0002`). Deriving it from `LodExternalIdentity` was rejected: the identity only keeps the SHA-256 of the batch, which is not unique per submission (the same file can be submitted twice), and `row.source` alone cannot tell created from updated because the sync moves `source` on updates.
- Which datasets support a row is recorded in `DatasetRowSupport` (section 13). `unpublish_dataset` removes this dataset's support. A row another dataset still supports stays, rewritten from that dataset. A row a dataset created and nothing else supports leaves the published state. A curator's own row gets back what it held before the first dataset; one matched before that was kept only loses the dataset's source. A created row a curator has since given another source stays public.
- Withdrawn rows get `status="draft"` (withheld by `is_published_for_rdf` and `published_metadata_q`; the post_save projection removes them from graph/public; never deleted, a curator can re-publish). Assertions with `contributed_by="dataset:<uuid>"` and status `accepted` become `superseded`, unless another dataset also states the link (`dataset_submission_assertion_support`), in which case the row passes to that dataset and stands. A link withdrawn before that table existed cannot be told from one a curator retired, so an upload does not restore it. Edges re-marked by an upload before this rule cannot be told apart from the dataset's own and are withdrawn with it.
- The graph and provenance graph are dropped with `DROP SILENT GRAPH` after the database changes commit, and the cached public snapshot is discarded. A store that cannot be written is refused before any change; a drop that fails later is reported and fixed by running the command again.
- No audit event: the transition table has no state for this and `transition()` cannot express a same-status event. The action is written to the ops log (`logger.warning`). The submission stays `IMPORTED`.
- Idempotent: a second run finds nothing published and no accepted assertions, and reports 0.

## 12. Collection records, narrower classes and private records

This section states what is true now where it differs from sections 3, 4, 6 and 10.

### Classes

| Key | Model | `rdf:type` in the uploaded file | Required |
|---|---|---|---|
| object | HeritageObject | `crm:E22_Human-Made_Object` | label |
| manuscript | Manuscript | `crm:E22_Human-Made_Object` | label |
| document | Document | `crm:E73_Information_Object` | label |

The key in the resource IRI says whether an E22 is an object or a manuscript. An E22 under any other key is not published. `Source` and `DataSource` are not reused for documents: `Source` requires authors and a type and lists existing citation rows, and `DataSource` has a UUID key that claims cannot point at and no publication status.

### Columns

| Key | Typed links | `crm:P3_has_note` openings that fill a column |
|---|---|---|
| object | `crm:P2_has_type`, `dcterms:created` (EDTF years), `hg:recordedDate` (the source's words), `crm:P45_consists_of`, `crm:P50_has_current_keeper`, `crm:P1_is_identified_by` (accession number), `dcterms:spatial`, `hg:sourceUrl` | `Medium: `, `Material: `, `Material, as catalogued: `, `Technique: `, `Size: ` |
| manuscript | `hg:dataset/script`, `hg:dataset/subjectArea`, `schema:inLanguage`, `dcterms:created`, `hg:recordedDate`, `crm:P45_consists_of`, `crm:P50_has_current_keeper`, `crm:P1_is_identified_by` (reel number), `hg:sourceUrl` | `Folios: `, `Size: `, `Material, as catalogued: `, `Author of the text, as catalogued: `, `State: `, `Date, as catalogued: ` |
| document | `crm:P2_has_type`, `hg:sourceCreator`, `dcterms:created`, `dcterms:publisher`, `schema:inLanguage`, `hg:identifierScheme`, `hg:persistentIdentifier`, `hg:sourceUrl`, `dcterms:rights` | `Rights: `, `Licence: `, `Licence as stated: `, `Images of the original: ` |

Every other note stays in `note`. A date is written as EDTF only where the graph gives Common Era bounds; otherwise only `date_text` holds the source's wording.

Links of these kinds (`crm:P14_carried_out_by`, `hg:commissionedBy`, `crm:P129_is_about`, `crm:P46i_forms_part_of`, `hg:hasDigitalRepresentation`) become claims. The target may be in the same file or an earlier approved one, found by its `LodExternalIdentity`.

### What `hg submit` does before upload

- A narrower class (`hg:Temple`, `hg:Stupa`, `hg:DhungeDhara`, `hg:WaterStructure` and the like) is published as its parent; `hg:structureType` keeps the type where the model has the choice.
- An E22 is a manuscript when its `crm:P2_has_type` says so or its digital representation is a text; a structure when it has a location and no keeper; otherwise an object.
- `--split N` sends parts of at most N records. Each record keeps its sources, and a link's target is in the same part or an earlier one, so approve the parts in order. A group of records that link to each other and is larger than N is cut, and the links that then point forward are only made by uploading the earlier part again.

### Guthi type

An upload may give a guthi no `hg:guthiType`; the server removes that constraint from the shapes it applies and serves (`validation.upload_shapes`), and no value is made up.

### Licences

`DATASET_ALLOWED_LICENCES` holds CC0 1.0, CC BY 4.0, CC BY-SA 4.0, ODbL 1.0, CC BY-SA 3.0 IGO and Licence Ouverte 2.0. A public record states `licence: {name, url}` from the submission that supplied it; a record with no submission states CC BY 4.0.

### Private records

A file holding a private class (`KumariTenure`, `KumariSelection`, `KumariRetirement`, the Kumari event classes) or a withheld Kumari property is refused whole, by `hg submit` and by the server (`400`, error `private_content`). No name or address is given, and nothing is stored; a file validated in the background is deleted.

## 13. Records that several datasets state

Code: `apps/dataset_submissions/row_support.py`.

- **Publication.** Only a new row is published. An existing row that is not public (status or access tier) is left exactly as it is, with no links added. It comes back only when a submission corrects (`resubmission_of`) the withdrawn submission that unpublished it. The dataset is still recorded as stating it, and its links show once the row is public.
- **One primary dataset.** The dataset stating the most fields, then the freest licence, then institution and title, fills the name, fields, credit and licence. Upload order does not matter between datasets. The parts of a split upload and later uploads with the same contributor, institution, licence and title are one dataset, the newer overlaying the older.
- **Other datasets.** One under the same licence or CC0 fills only empty columns (`field_sources` says which). Everything else is in the public record's `also_stated`, with its own source and licence.
- **Curator edits.** A column changed or emptied since the last import is kept, as is a source a curator set. Rows older than `DatasetRowState` are compared with both the current wording and the wording of the earlier importer.
- **Public reads** use only the stored facts and never open a file. A row imported before `DatasetRowSupport` shows `also_stated` once an import or a withdrawal has touched it.
- **Split uploads.** A later part cannot be approved while an earlier one waits.
- **Import report.** `validation_report.import_report` lists `curator_kept`, `left_alone`, `restored` and `cut` (values too long for a column).
- **Living people.** A manuscript dated 1945 or later gets no link to a person, and a person named only that way is not imported.
- **Other names.** `skos:altLabel` fills `alternate_names` (`aliases` for people), shown as "Also known as" and searched.
- **Notes into columns.** A guthi's `Place: ` and a festival's `Places: ` notes fill the location.
- **Internal addresses.** A `dct:source` that is an address of the source graph becomes the imported document's title, or is left out.
