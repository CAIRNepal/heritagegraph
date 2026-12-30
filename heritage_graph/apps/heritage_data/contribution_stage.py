"""Contributor-facing stage of a contribution, for every kind of contribution.

The review workflow has four status vocabularies: the ``CulturalEntity``
wrapper (mapped by ``canonical_status``), ``RelationshipProposal``,
``DatasetSubmission`` and record photographs (which have no status of their
own). Contributors need one answer to "where is my work and do I need to do
something?", so this module maps every raw value of every family onto one small
set of stages.

This module only reads statuses. It never changes one: transitions stay in
``canonical_status`` and ``dataset_submissions.transitions``. It is import-leaf
(no model imports) so it can be tested without a database.

Unknown raw values map to ``Stage.UNKNOWN`` and are never presented as pending.
"""

from __future__ import annotations

import enum

from apps.cidoc_data.canonical_status import CanonicalStatus, to_canonical_status


class Stage(str, enum.Enum):
    DRAFT = "draft"
    IN_REVIEW = "in_review"
    NEEDS_YOU = "needs_you"
    PROCESSING = "processing"
    PUBLISHED = "published"
    NOT_ACCEPTED = "not_accepted"
    SUPERSEDED = "superseded"
    WITHDRAWN = "withdrawn"
    UNKNOWN = "unknown"


KIND_ENTITY = "entity"
KIND_RELATIONSHIP = "relationship"
KIND_DATASET = "dataset"
KIND_PHOTO = "photo"
KINDS = (KIND_ENTITY, KIND_RELATIONSHIP, KIND_DATASET, KIND_PHOTO)

# Stages in which the contributor may be asked to act or may act.
ACTIONABLE = frozenset({Stage.NEEDS_YOU, Stage.DRAFT})
# Stages that are final for the contributor (nothing more will happen on its own).
TERMINAL = frozenset(
    {Stage.PUBLISHED, Stage.NOT_ACCEPTED, Stage.SUPERSEDED, Stage.WITHDRAWN}
)

_ENTITY_CANONICAL: dict[str | None, Stage] = {
    CanonicalStatus.DRAFT: Stage.DRAFT,
    CanonicalStatus.PENDING_REVIEW: Stage.IN_REVIEW,
    CanonicalStatus.ACCEPTED: Stage.PUBLISHED,
    CanonicalStatus.REJECTED: Stage.NOT_ACCEPTED,
    CanonicalStatus.SUPERSEDED: Stage.SUPERSEDED,
    # Legacy curated corpus (null status) is reviewed seed data: published.
    None: Stage.PUBLISHED,
}

_RELATIONSHIP: dict[str, Stage] = {
    "draft": Stage.DRAFT,
    "submitted": Stage.IN_REVIEW,
    "approved": Stage.PUBLISHED,
    "rejected": Stage.NOT_ACCEPTED,
    "withdrawn": Stage.WITHDRAWN,
}

# DatasetSubmission statuses are stored upper-case.
_DATASET: dict[str, Stage] = {
    "SUBMITTED": Stage.PROCESSING,  # being validated
    "VALIDATION_FAILED": Stage.NEEDS_YOU,  # fix the file and resubmit
    "CHANGES_REQUESTED": Stage.NEEDS_YOU,  # a moderator sent it back
    "PENDING_REVIEW": Stage.IN_REVIEW,
    "REJECTED": Stage.NOT_ACCEPTED,
    "APPROVED": Stage.PROCESSING,  # being imported
    "IMPORTED": Stage.PUBLISHED,
    # a moderator retries an import; nothing for the contributor to do
    "IMPORT_FAILED": Stage.PROCESSING,
}


def entity_stage(raw_status: object) -> Stage:
    """Stage of a ``CulturalEntity`` wrapper row.

    ``pending_revision`` is the "changes requested" verdict. Canonically it is
    still pending review, but the contributor is the one who must act.
    """
    if isinstance(raw_status, str) and raw_status.strip().lower() == "pending_revision":
        return Stage.NEEDS_YOU
    return _ENTITY_CANONICAL.get(to_canonical_status(raw_status), Stage.UNKNOWN)


def relationship_stage(raw_status: object) -> Stage:
    return _RELATIONSHIP.get(str(raw_status or "").strip().lower(), Stage.UNKNOWN)


def dataset_stage(raw_status: object) -> Stage:
    return _DATASET.get(str(raw_status or "").strip().upper(), Stage.UNKNOWN)


def photo_stage(
    *, withdrawn: bool, in_published_version: bool, record_status: object
) -> Stage:
    """Stage of a record photograph, derived from its record.

    A photo has no status of its own: it is proposed as part of a change to its
    record. It is published once a published version shows it; it is in review
    while the record's change is pending; and once that change was decided
    without the photo reaching a version, it was not accepted.
    """
    if withdrawn:
        return Stage.WITHDRAWN
    if in_published_version:
        return Stage.PUBLISHED
    if entity_stage(record_status) in (Stage.IN_REVIEW, Stage.NEEDS_YOU):
        return Stage.IN_REVIEW
    return Stage.NOT_ACCEPTED
