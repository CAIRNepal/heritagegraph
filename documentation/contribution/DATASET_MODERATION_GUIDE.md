# Dataset moderation guide (moderators)

You need the `Moderators` group (or staff). The group is created by `python manage.py setup_roles`. You cannot approve your own submission.

## The queue

`/moderation` lists submissions in `PENDING_REVIEW` and `IMPORT_FAILED`, oldest first. `VALIDATION_FAILED` ones never appear: the contributor must fix them. Open one at `/moderation/<id>` to read the metadata, validation report, records to be published, event history, and to download the original Turtle.

The API behind it is `GET /api/v1/data/dataset-submissions/queue/`.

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

## Reject

A reason is required. The contributor sees it and can resubmit.

## Retry import

For `IMPORT_FAILED`, use Retry import (`POST .../{id}/retry-import/`). Import replaces rather than appends, so a retry converges and creates no duplicates. If it keeps failing, read the event note and the server log.

## Unpublish

There is no button. Ops run:

```
python manage.py unpublish_dataset <submission_uuid> --dry-run
python manage.py unpublish_dataset <submission_uuid> --yes
```

It drops the dataset's graphs, sets the rows created only by this submission to draft (removing them from the catalog and the public graph), and withdraws its relations. Rows that existed before, or were taken over by a later dataset, stay. The submission stays `IMPORTED`; the audit trail is the ops log. Safe to repeat.

## Known limits (v1)

- Seven catalog classes only; other triples stay in the named graph.
- Sensitive material cannot be published.
- No edit in place: a corrected file is a new submission.
- Unpublish is a command, not a UI action.
- Updates overwrite fields present in the file, including on records other people created.
- Images, dates and several relations have no mapping yet (see the gaps list in `DATASET_SUBMISSION_MAPPING.md`).
