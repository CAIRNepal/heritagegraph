"""Turn relations that records keep as text into links.

A few columns name another record in free text (a guthi's
``managed_structures``, an icon's ``depicts_deity``). Each value is read two ways:

* an exact stored identifier (row id, ``hg-<kind>-<id>``, Wikidata QID or a
  bound external IRI) becomes an accepted assertion citing the record's source;
* a name that matches a record's name is only a candidate: a submitted
  ``RelationshipProposal`` that a moderator approves or rejects in the existing
  queue. It is never accepted automatically.

Both records must be published, and a claim or proposal already made about the
pair, whatever became of it, is never made again. Kumari records are not read.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Any

from apps.cidoc_data import public_catalog as catalog
from apps.cidoc_data.list_visibility import published_metadata_q
from apps.cidoc_data.models import (
    ArchitecturalStructure,
    Deity,
    Festival,
    Guthi,
    HeritageAssertion,
    IconographicObject,
    Location,
    LodExternalIdentity,
    Monument,
    RelationshipPredicate,
    RitualEvent,
    Tradition,
)
from django.contrib.contenttypes.models import ContentType
from django.db import transaction
from django.utils import timezone

CONTRIBUTOR = "text_relation_link"
#: Names shared by more records than this are too vague to propose.
MAX_CANDIDATES = 5


@dataclass(frozen=True)
class TextRelation:
    model: type
    field: str
    target: type
    predicate: str
    #: The named record, not the one holding the text, is the subject.
    reverse: bool = False
    multivalued: bool = False
    #: The contribute form writes row ids into this column, so a bare number
    #: is one. Anywhere else a number is just text.
    form_ids: bool = False


TEXT_RELATIONS: tuple[TextRelation, ...] = (
    TextRelation(
        Guthi,
        "managed_structures",
        ArchitecturalStructure,
        "managed_by_guthi",
        reverse=True,
        multivalued=True,
    ),
    TextRelation(
        ArchitecturalStructure, "location_name", Location, "has_current_location"
    ),
    TextRelation(Monument, "location_name", Location, "has_current_location"),
    TextRelation(Festival, "location_name", Location, "took_place_at"),
    TextRelation(RitualEvent, "location_name", Location, "took_place_at"),
    TextRelation(RitualEvent, "start_place", Location, "start_place", form_ids=True),
    TextRelation(RitualEvent, "end_place", Location, "end_place", form_ids=True),
    TextRelation(RitualEvent, "performed_by", Guthi, "performed_by_group"),
    TextRelation(Deity, "religious_tradition", Tradition, "has_religious_tradition"),
    TextRelation(
        IconographicObject,
        "depicts_deity",
        Deity,
        "depicts_deity",
        multivalued=True,
        form_ids=True,
    ),
)


def _norm(text: str | None) -> str:
    return " ".join((text or "").split()).casefold()


def _values(text: str, multivalued: bool) -> list[str]:
    parts = text.replace(";", ",").split(",") if multivalued else [text]
    return [p.strip() for p in parts if p.strip()]


def _is_number(value: str) -> bool:
    """ASCII digits only: ``int()`` also reads other scripts, and not all digits."""
    return value.isascii() and value.isdigit()


def _ct(model: type) -> ContentType:
    return ContentType.objects.get_for_model(model, for_concrete_model=True)


class _Targets:
    """The published rows of one model, found by identifier or by name."""

    def __init__(self, model: type) -> None:
        self.kind = catalog.KIND_BY_MODEL.get(model)
        self.names: dict[str, set[int]] = defaultdict(set)
        self.labels: dict[int, str] = {}
        rows = model.objects.filter(published_metadata_q())
        for pk, name, labels in rows.values_list("pk", "name", "labels").iterator():
            self.labels[pk] = name
            other = labels.values() if isinstance(labels, dict) else []
            for text in (name, *other):
                if _norm(str(text)):
                    self.names[_norm(str(text))].add(pk)
        self.identifiers: dict[str, int] = {}
        for iri, object_id in LodExternalIdentity.objects.filter(
            content_type=_ct(model)
        ).values_list("external_iri", "object_id"):
            if _is_number(object_id) and int(object_id) in self.labels:
                self.identifiers[iri] = int(object_id)

    def by_identifier(self, value: str) -> int | None:
        if _is_number(value):
            pk = int(value)
        elif self.kind and value.startswith(f"hg-{self.kind.key}-"):
            tail = value.rsplit("-", 1)[1]
            pk = int(tail) if _is_number(tail) else 0
        elif catalog.QID_RE.match(value):
            pk = self.identifiers.get(catalog.WD_ENTITY + value, 0)
        else:
            pk = self.identifiers.get(value, 0)
        return pk if pk in self.labels else None


def _has_claim(subject_ct, subject_pk, object_ct, object_pk, predicate) -> bool:
    from apps.heritage_data.models import RelationshipProposal

    return (
        HeritageAssertion.objects.filter(
            content_type=subject_ct,
            object_id=subject_pk,
            object_content_type=object_ct,
            object_object_id=object_pk,
            asserted_property=f"relationship.{predicate}",
        ).exists()
        or RelationshipProposal.objects.filter(
            subject_entity_type=subject_ct.model,
            subject_entity_id=subject_pk,
            object_entity_type=object_ct.model,
            object_entity_id=object_pk,
            predicate__code=predicate,
        ).exists()
    )


def link_text_relations(
    *,
    apply: bool,
    author: Any | None = None,
    sample_size: int = 10,
    limit: int | None = None,
) -> dict[str, Any]:
    """Read every text relation. ``author`` owns the proposals made from names.

    ``limit`` caps the links and candidates one run makes, taken together.
    """
    from apps.heritage_data.models import RelationshipProposal
    from apps.heritage_data.services.kg_proposals import append_relationship_audit

    counts: Counter[str] = Counter()
    samples: list[dict[str, Any]] = []
    by_field: defaultdict[str, Counter[str]] = defaultdict(Counter)
    by_target: defaultdict[str, Counter[str]] = defaultdict(Counter)
    made = 0
    predicates = {p.code: p for p in RelationshipPredicate.objects.filter(active=True)}
    targets: dict[type, _Targets] = {}
    planned: set[tuple[str, int, str, int, str]] = set()

    for spec in TEXT_RELATIONS:
        rows = spec.model.objects.filter(published_metadata_q()).exclude(
            **{spec.field: ""}
        )
        if spec.model is ArchitecturalStructure:
            # A structure with a place column is ``link_danam_places``' business.
            rows = rows.filter(has_current_location__isnull=True)
        index = targets.get(spec.target) or _Targets(spec.target)
        targets[spec.target] = index
        for row in rows.order_by("pk").iterator():
            for value in _values(getattr(row, spec.field), spec.multivalued):
                if _norm(value) == _norm(row.name):
                    counts["value_is_own_name"] += 1
                    continue
                if _is_number(value) and not spec.form_ids:
                    counts["value_bare_number_skipped"] += 1
                    continue
                exact = index.by_identifier(value)
                found = [exact] if exact else sorted(index.names.get(_norm(value), ()))
                if not found:
                    counts["value_matches_nothing"] += 1
                    continue
                if len(found) > MAX_CANDIDATES:
                    counts["value_too_ambiguous"] += 1
                    continue
                if row.source_id is None:
                    counts["skipped_record_has_no_source"] += 1
                    continue
                for pk in found:
                    subject = (spec.model, row.pk)
                    obj = (spec.target, pk)
                    if spec.reverse:
                        subject, obj = obj, subject
                    s_ct, o_ct = _ct(subject[0]), _ct(obj[0])
                    key = (s_ct.model, subject[1], o_ct.model, obj[1], spec.predicate)
                    if key in planned or _has_claim(
                        s_ct, subject[1], o_ct, obj[1], spec.predicate
                    ):
                        counts["already_claimed"] += 1
                        continue
                    planned.add(key)
                    note = (
                        f"{spec.model.__name__} '{row.name}', field {spec.field}: "
                        f"'{value}' {'identifies' if exact else 'matches the name of'} "
                        f"{spec.target.__name__} '{index.labels[pk]}' (id {pk})."
                    )
                    if not exact and len(found) > 1:
                        note += f" {len(found)} records share that name."
                    outcome = "links" if exact else "candidates"
                    if not exact and spec.predicate not in predicates:
                        counts["candidates_skipped_predicate_not_seeded"] += 1
                        continue
                    if not exact and apply and author is None:
                        counts["candidates_skipped_no_author"] += 1
                        continue
                    if limit is not None and made >= limit:
                        counts["skipped_over_limit"] += 1
                        continue
                    made += 1
                    counts[f"{outcome}_created"] += 1
                    by_field[
                        f"{spec.model.__name__}.{spec.field} -> {spec.target.__name__}"
                    ][outcome] += 1
                    by_target[f"{spec.target.__name__} {pk}: {index.labels[pk]}"][
                        outcome
                    ] += 1
                    if len(samples) < sample_size:
                        samples.append({"kind": outcome, "note": note})
                    if not apply:
                        continue
                    with transaction.atomic():
                        if exact:
                            assertion = HeritageAssertion(
                                content_type=s_ct,
                                object_id=subject[1],
                                object_content_type=o_ct,
                                object_object_id=obj[1],
                                asserted_property=f"relationship.{spec.predicate}",
                                assertion_content=note,
                                source=row.source,
                                source_citation=row.source_citation or "",
                                confidence="likely",
                                reconciliation_status="accepted",
                                contributed_by=CONTRIBUTOR,
                            )
                            assertion.full_clean()
                            assertion.save()
                            continue
                        proposal = RelationshipProposal.objects.create(
                            author=author,
                            status=RelationshipProposal.STATUS_SUBMITTED,
                            submitted_at=timezone.now(),
                            predicate=predicates[spec.predicate],
                            subject_entity_type=s_ct.model,
                            subject_entity_id=subject[1],
                            object_entity_type=o_ct.model,
                            object_entity_id=obj[1],
                            primary_source=row.source,
                            confidence="uncertain",
                            interpretation_note=note,
                        )
                        append_relationship_audit(
                            proposal,
                            actor=author,
                            action="submitted",
                            from_status="",
                            to_status=proposal.status,
                            comment="Name match found by link_text_relations.",
                        )
    return {
        "counts": dict(sorted(counts.items())),
        "by_field": {key: dict(n) for key, n in sorted(by_field.items())},
        # Most pointed-at first: a record that absorbs many links is suspect.
        "by_target": [
            {"target": key, **n}
            for key, n in sorted(
                by_target.items(), key=lambda item: (-item[1].total(), item[0])
            )
        ],
        "samples": samples,
    }
