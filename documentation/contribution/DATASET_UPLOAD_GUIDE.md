# Dataset upload guide (contributors)

You can contribute many records at once by uploading one Turtle (`.ttl`) file at `/contribute/dataset`. A moderator reviews it before anything is published. A ready-made example is at `/samples/sample_bhaktapur.ttl` (also `heritage_graph/apps/dataset_submissions/tests/fixtures/sample_bhaktapur.ttl`). The sample is illustrative only.

## Before you start

- Sign in and accept the contributor terms.
- One file per upload, `.ttl` only, up to 20 MB and 500,000 triples by default (operators can change these limits).
- A full knowledge-graph export (for example `heritage_graph.ttl`) is not a dataset: it holds supporting nodes (assessments, geometries, places, events) and uses its own IRI namespace, so every record fails. Reduce it first with `python tools/kg_export_to_dataset.py export.ttl dataset.ttl`. It keeps the records of the 7 supported classes, rewrites their IRIs to `.../resource/<key>/<token>`, carries geometries over as `geo:asWKT`, writes enum values as literals and deity traditions as `hg:ReligiousTradition#...` IRIs, and prints every link or type it had to drop.
- Small files are validated while you wait (30-second budget, `DATASET_PARSE_TIMEOUT_SECONDS`). Where `DATASET_BACKGROUND_VALIDATION_MIN_BYTES` is set (production: 100 KB), larger files are saved at once with status "Being checked" and validated by the `datasetvalidator` service (`manage.py validate_submissions --loop`, budget `DATASET_BACKGROUND_TIMEOUT_SECONDS`, default 15 minutes). An 18 MB file takes about three minutes. The upload page shows upload progress, then a "being checked" timer, and updates itself when the result is ready; you can also leave and open the submission later. Without that setting (the default), every file is validated in the request and a large one fails with "validation took longer than the limit": split it into files of a few MB each.
- Uploads are rate limited (20 per day by default).
- Uploading the same bytes twice is refused (409).

## Form fields

| Field | Notes |
|---|---|
| Title, description | Shown to moderators. |
| Institution | Credited on every record you publish. |
| Country | Two-letter code of the records' country, such as `NP` or `TR` (`hg submit --country TR`). Without it the records are listed under no country. |
| Licence | One of CC0 1.0, CC BY 4.0, CC BY-SA 4.0. Shown on each record's page. |
| Rights statement | Optional free text on who holds rights and any conditions. |
| Contains sensitive material | Tick if in doubt. See below. |

## What the file must contain

Every subject you want published must:

1. Have an IRI of the form `https://cair-nepal.org/heritagegraph/resource/<key>/<token>`.
2. Have exactly one class, from the supported list.
3. Have an `rdfs:label` (at least 2 characters); give `@en` and/or `@ne`. A Nepali label fills the Nepali name.
4. Guthis also need `hg:guthiType`.

### IRI rules

- `<key>` must match the class: `structure`, `monument`, `festival`, `deity`, `person`, `guthi`, `ritual`, `location`, `tradition`, `iconography`, `event`.
- `<token>` is any id you choose: letters, digits, `-`, `_`, `.`. Keep it stable; use the same IRI when you resubmit to update the same record.
- An all-digit token that equals an existing record number refers to that record (an update). Use that only on purpose.
- Everything you describe must sit under `https://cair-nepal.org/heritagegraph/resource/`. Subjects outside that namespace are reported as errors.

### Supported classes

| Class | Key |
|---|---|
| `hg:ArchitecturalStructure` | `structure` |
| `hg:BuddhistMonument` | `monument` |
| `hg:Festival` | `festival` |
| `hg:Deity` | `deity` |
| `crm:E21_Person` | `person` |
| `hg:Guthi` | `guthi` |
| `hg:RitualEvent` | `ritual` |
| `crm:E53_Place` | `location` |
| `hg:ReligiousTradition` | `tradition` |
| `hg:IconographicObject` | `iconography` |
| `hg:HistoricalEvent` | `event` |

A place you describe is listed under Places once approved.

Other classes are kept in the dataset's graph but do not become catalog records. A file with only unsupported classes publishes nothing visible. Which properties turn into which facts is listed in `DATASET_SUBMISSION_MAPPING.md`.

The graph never receives Kumari records, claims about them, or Living Goddess properties: those triples are left out when the file is loaded. The stored file is not changed. The validation report says how many triples will be left out.

### Relations

An object-valued predicate between two of your subjects (for example `hg:participatesInRitual` from a temple to a festival) becomes a relation shown on both records.

## Checks on your computer

The upload page and `hg submit` check the file before sending it, so a file that would fail is not uploaded. They check the size, the Turtle syntax (the upload page shows the line), the triple count, the resource namespace and the SHACL shapes, using the limits from `GET rules/` and the shapes from `GET shapes/`. The server checks every upload again and its result is the one that counts. Whether records already exist, and the catalog preview, are only known to the server.

- **Upload page:** the check starts when you choose the file and runs in your browser. A file that fails cannot be uploaded. If the check cannot run (the shapes cannot be fetched, or the browser cannot run it), the page says so and lets you upload.
- **`hg submit`:** the converted Turtle is checked, with `--dry-run` too. A failure stops with exit code 7; `--json` lists every problem. The SHACL part needs `pyshacl` from the `runs` extra (`uv tool install "heritagegraph-cli[runs]"`). The last fetched shapes are saved and used when the server cannot send them. If SHACL could not be checked, the command says so and does not report a pass. `--skip-checks` only waives a pipeline run's open questions, not these checks.

## Reading the validation report

After upload you see a report. Status `PENDING_REVIEW` means it passed; `VALIDATION_FAILED` means it did not.

- **Parse**: Turtle syntax errors with line numbers. Fix these first.
- **Counts**: triples and subjects found.
- **SHACL violations**: shape checks, for example a missing label. Each names the subject and the problem. These block the upload.
- **Namespace errors**: IRIs outside the allowed namespace or with a key that does not match the class. These block the upload.
- **Existing records**: subjects that already exist (see below). A warning, not an error.
- **Records to be published**: a preview of each record, with label, class and whether it will be created or updated.

## What "existing records" means

A subject is flagged when its IRI already resolves to a catalog row (from an earlier dataset, a curated record, or a numeric token), or already appears in another dataset's graph. Approving may then update that record's fields from your file. A moderator must acknowledge the warning before approving. Check that you really mean to update.

## Sensitive material

Datasets flagged as containing sensitive material (for example restricted ritual knowledge, sacred details, personal data about living people, precise locations of at-risk sites) cannot be published in v1. A moderator cannot approve them. Remove that material and upload again without the flag.

## After you submit

Open your submission to see its status:

- `PENDING_REVIEW`: waiting for a moderator.
- `IMPORTED`: published. The records are public and credit your institution and licence.
- `CHANGES_REQUESTED`: read the moderator's note, fix the file and resubmit.
- `REJECTED`: read the moderator's reason.
- `IMPORT_FAILED`: a moderator can retry; nothing is half published.
- `VALIDATION_FAILED`: fix and resubmit.

## Resubmitting

From a `VALIDATION_FAILED`, `CHANGES_REQUESTED` or `REJECTED` submission, upload a corrected file and mark it as a resubmission (the API field is `resubmission_of`). Only your own submissions in those states can be resubmitted. A file with exactly the same bytes as an earlier upload is refused, so the corrected file must differ.

## Withdrawing a published dataset

Ask with `hg submission withdraw <id> --reason "..."` (`POST .../{id}/withdrawal/`). A moderator decides and you are notified.

## Files for the moderator

With the dataset you can send three text files: a summary of what you checked, the evidence list and the rights statement (`hg submit --review-summary notes.md`; a pipeline run sends its `evidence.json` and `rights.json` by itself). Only you and moderators can read them. They are never published.
