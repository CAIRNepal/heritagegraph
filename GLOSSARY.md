# Glossary

Project vocabulary for HeritageGraph. Keep terms short; link to the detailed doc.

## Dataset submission

A contributor's upload of one Turtle (`.ttl`) file, with a title, institution, licence and optional rights statement, that moderators review before it is published. It moves through a **Submission status** and, once imported, lives in its own **Named graph** and as **Catalog rows**. Spec #152; see `documentation/contribution/DATASET_SUBMISSION_MAPPING.md`.

## Submission status

Where a dataset submission is in its life: `PENDING_REVIEW` (validated, waiting for a moderator), `VALIDATION_FAILED` (the contributor must fix the file and resubmit), `REJECTED`, `APPROVED`, `IMPORTED` (published) or `IMPORT_FAILED` (a moderator can retry). Changes only through the transition table in `apps/dataset_submissions/transitions.py`; each change writes one event.

## Named graph (per submission)

The RDF graph `<DATASET_GRAPH_NAMESPACE><submission uuid>` holding exactly the triples of one imported file. Kept apart from the public graph (`graph/public`); dropping it is part of unpublishing. Its triple count must equal the count stored at validation.

## Catalog row / Catalog sync

A **catalog row** is a published record in one of the catalog classes (structure, monument, festival, deity, person, guthi, ritual, location, tradition, iconography, event). **Catalog sync** is the step on approval that creates or updates those rows from the imported graph, binds the contributor's IRI to the row, and turns object-valued predicates between records into relations.

## Moderator

A user in the `Moderators` group (or staff) who approves, rejects and retries dataset submissions. Cannot approve their own submission. The group is created by `setup_roles`.

## Contributor

A signed-in user who accepted the contributor terms and uploads dataset submissions. Sees only their own submissions and their status.

## Public record id

The identifier a record has on the public site (`hg-<key>-<pk>`, or the Wikidata QID). It is derived from the database row, not from the IRI the contributor wrote; the contributor's IRI resolves only through its external-identity binding and the named graph.
