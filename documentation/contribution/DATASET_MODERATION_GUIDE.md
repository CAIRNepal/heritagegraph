# Dataset moderation guide (moderators)

You need the `Moderators` group (or staff). The group is created by `python manage.py setup_roles`. You cannot approve your own submission.

## The queue

`/moderation` lists submissions in `PENDING_REVIEW`, `IMPORT_FAILED` and `APPROVED` (import not finished), oldest first. `VALIDATION_FAILED` ones never appear: the contributor must fix them. Open one at `/moderation/<id>` to read the metadata, validation report, records to be published, event history, and to download the original Turtle.

The API behind it is `GET /api/v1/data/dataset-submissions/queue/` (paginated; `search` and `status` narrow it). Each row says what decides an approval: `is_own`, `contains_sensitive`, `existing_count` and `needs_acknowledgement`.

### Approve several at once

Tick datasets in the queue, or use "Select all that can be approved" to take every matching dataset on all pages, then choose Approve and import. Your own uploads, sensitive datasets and datasets already being imported cannot be selected. If any selected dataset updates existing records, you must confirm that first. A selected dataset whose import failed is retried.

The page sends one ordinary `approve` (or `retry-import`) request per dataset, in order, so every check below still applies to each one. Keep the page open until it finishes; Stop ends it after the current dataset. Datasets that failed or were not tried stay selected. Do the checklist below first: bulk approval saves clicks, not the review.

## Checklist (beyond SHACL)

SHACL only checks structure. You check meaning.

- **Licence and rights**: is the chosen licence plausible for the institution and material? Does the rights statement contradict it? Ask the contributor if unsure; reject if it cannot be resolved.
- **Preview matches expectations**: the "records to be published" table should list what the title and description promise. Compare counts, classes and labels; spot-check the Turtle.
- **Labels and language**: labels are real names (not ids), carry the right language tag, and the Nepali label is `@ne`.
- **Duplicates**: look for near-duplicate labels within the file and against the public catalog.
- **Existing records**: read each warning. Updates overwrite fields present in the file. Tick the acknowledgement only when the update is intended.
- **Sensitive content**: look for restricted ritual detail, living people, or exact locations of at-risk sites, even if the flag is off. If sensitive, reject with a reason. Flagged submissions cannot be approved (409).
- **Relations**: spot-check that the links between records are the intended ones.

## What approve does

Approve moves `PENDING_REVIEW` to `APPROVED`, then:

1. loads the original file into its own named graph (never the public graph) and checks the triple count against the stored count;
2. writes minimal provenance to a provenance graph;
3. creates or updates catalog rows and relations (accepted, public, credited to the dataset with its licence), inside one database transaction;
4. moves to `IMPORTED`.

Any error rolls back and gives `IMPORT_FAILED`. The response is still HTTP 200, so read `status` and the last event note. With RDF sync enabled, the normal save hooks project the records into `graph/public`.

### Large files are imported in the background

A file of at least `DATASET_BACKGROUND_VALIDATION_MIN_BYTES` (production: 100 KB) is not imported inside the request. Approve answers at once with status `APPROVED`, and the `datasetvalidator` service (`manage.py validate_submissions --loop`) imports approved files, oldest first. Reload the page, or run `hg submission view <id>`, until the status is `IMPORTED` or `IMPORT_FAILED`. Each attempt is recorded in the history; after `DATASET_BACKGROUND_MAX_ATTEMPTS` (default 3) attempts that never finished, the status becomes `IMPORT_FAILED`. With the graph projection on, the records can appear in `graph/public` and in search shortly after the status reads `IMPORTED`. If it stays `APPROVED`, check that the service is running.

## Reject

A reason is required. The contributor sees it and can resubmit.

## Request changes

Use this when the dataset can be fixed. A note is required; the API also takes per-fact comments (`POST .../{id}/request-changes/` with `note` and `comments`, each a `subject`, `property` and `comment`). The status becomes `CHANGES_REQUESTED`, the contributor is notified and uploads a corrected file.

## Retry import

For `IMPORT_FAILED`, or a small file left in `APPROVED`, use Retry import (`POST .../{id}/retry-import/`). A large file is queued for the background service again. Import replaces rather than appends, so a retry converges and creates no duplicates. If it keeps failing, read the event note and the server log.

## Withdrawal requests

The uploader of a published dataset can ask for it to be taken down, for example when consent is withdrawn. A moderator other than the requester decides, with `hg submission withdrawals` and `hg submission withdrawal-decide`, or `POST .../withdrawals/{request_id}/decide/` with `decision` (`approve` or `refuse`). Approving does what the unpublish command below does. There is no page for this yet.

## Withdrawal requests

The uploader of a published dataset can ask for it to be taken down, for example when consent is withdrawn. A moderator other than the requester decides, with `hg submission withdrawals` and `hg submission withdrawal-decide`, or `POST .../withdrawals/{request_id}/decide/` with `decision` (`approve` or `refuse`). Approving does what the unpublish command below does. There is no page for this yet.

## Unpublish

Operators can also unpublish directly:

```
python manage.py unpublish_dataset <submission_uuid> --dry-run
python manage.py unpublish_dataset <submission_uuid> --yes
```

It takes the dataset's statements off the records it supports, sets the records only this dataset created to draft (removing them from the catalog and the public graph), withdraws its relations, and then, once that is committed, drops its graphs and the cached public snapshot. Records that another dataset states, or that existed before, stay. A record a curator has since given another source stays public and is reported. Records are counted by kind; `--names` also lists them. The submission stays `IMPORTED`; the audit trail is the ops log. Safe to repeat: if the store fails after the records are withdrawn, run it again.

To replace a published set, upload the new one without `resubmission_of`, approve it (every part, in order), then unpublish the old one. A later part of a split upload cannot be approved while an earlier one waits.

## Known limits (v1)

- Only the classes listed in the upload guide become records; other triples stay in the named graph.
- Sensitive material cannot be published.
- No edit in place: a corrected file is a new submission.
- Withdrawal requests and unpublishing have no page in the web app.
- Updates overwrite fields present in the file, including on records other people created. A field a curator changed or emptied since the last import is kept.
- Images, dates and several relations have no mapping yet (see the gaps list in `DATASET_SUBMISSION_MAPPING.md`).
