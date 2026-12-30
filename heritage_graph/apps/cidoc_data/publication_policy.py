"""Curation gate for RDF publication — single source of truth (read + write paths)."""

from __future__ import annotations

import re
from typing import Any

from apps.cidoc_data.canonical_status import (
    UNKNOWN_STATUS,
    CanonicalStatus,
    to_canonical_status,
)
from django.db.models import Q

# Explicit publish states (after moderator/reviewer approval).
# Kept as raw-value sets for query filters; semantics come from canonical_status.
PUBLISHED_STATUSES = frozenset({"accepted", "merged", "published"})

# Withheld from graph/public and public discovery.
WITHHELD_STATUSES = frozenset(
    {"pending_review", "draft", "rejected", "pending_revision", "superseded"}
)

# Canonical states withheld from the public surface. Unknown raw values are
# withheld too (default-deny): only the explicit publish states and the
# legacy-null curated corpus may reach browse and graph/public.
_WITHHELD_CANONICAL = frozenset(
    {
        CanonicalStatus.DRAFT,
        CanonicalStatus.PENDING_REVIEW,
        CanonicalStatus.REJECTED,
        CanonicalStatus.SUPERSEDED,
        UNKNOWN_STATUS,
    }
)

# Test/bootstrap assertions — kept in Postgres for dev but not merged into PUBLIC.
TEST_ASSERTION_CONTRIBUTORS = frozenset(
    {
        "test-seed",
        "kg-e2e-test",
        "bootstrap_identity_clusters",
        "kg_e2e_test",
    }
)


#: ``cidoc_data`` records that can identify living children. No public surface
#: carries them, nor claims about or pointing at them, whatever their status.
PRIVATE_MODEL_NAMES = frozenset(
    {"KumariTenure", "KumariSelection", "KumariRetirement"}
)


def is_private_model(model: Any) -> bool:
    """True for a model (or instance) whose records are never public."""
    meta = getattr(model, "_meta", None)
    return bool(
        meta
        and meta.app_label == "cidoc_data"
        and meta.object_name in PRIVATE_MODEL_NAMES
    )

#: The ontology classes whose instances are those records, for RDF that has not
#: become rows (an imported dataset file).
PRIVATE_CLASS_NAMES = PRIVATE_MODEL_NAMES | {
    "KumariEnthronementEvent",
    "KumariLifecycleEvent",
    "KumariRetirementEvent",
    "KumariSelectionEvent",
}


def private_file_subjects(graph) -> set:
    """Subjects of an RDF file that are private, and the people they name.

    A Kumari record can identify a living child, and so can a person it names
    (the holder of a tenure, the one enthroned), whatever the person's own
    class. Takes an rdflib graph; reads nothing from the database.
    """
    from rdflib import URIRef
    from rdflib.namespace import RDF

    hg = "https://cair-nepal.org/heritagegraph/"
    aliases = (hg, "https://w3id.org/heritagegraph/")
    private = {
        subject
        for subject, cls in graph.subject_objects(RDF.type)
        if any(str(cls) == base + name for base in aliases for name in PRIVATE_CLASS_NAMES)
    }
    person = URIRef("http://www.cidoc-crm.org/cidoc-crm/E21_Person")
    people = set(graph.subjects(RDF.type, person))
    named = set()
    for node in private:
        named |= {o for o in graph.objects(node) if o in people}
        named |= {s for s in graph.subjects(None, node) if s in people}
    return private | named


#: The ontology's Kumari and Living Goddess slots. A claim using one can
#: identify a living child whatever record it sits on, so it is not public.
#: ``test_living_goddess_predicates`` derives the same list from the ontology.
WITHHELD_SLOTS = frozenset(
    {
        "assumes_role",
        "bounds_tenure",
        "confers_role",
        "embodied_deity",
        "ended_tenure_of",
        "enthroned_person",
        "enthroned_through",
        "has_criterion",
        "has_provenance_assertion",
        "has_retirement_event",
        "initiated_tenure",
        "is_critical_for_festival",
        "part_of_selection",
        "residence_structure",
        "retired_through",
        "role_deity",
        "selected_person",
        "selected_through",
        "selection_criteria_met",
        "supported_by_institution",
    }
)

# Any spelling: snake or camel case, bare, prefixed, or a full IRI. White space
# around it changes nothing, in the database as in Python.
_WITHHELD_PATTERN = (
    r"(^\s*|[.:/#])("
    + "|".join("[_-]?".join(slot.split("_")) for slot in sorted(WITHHELD_SLOTS))
    + r")\s*$"
)
_WITHHELD_RE = re.compile(_WITHHELD_PATTERN, re.IGNORECASE)


def is_withheld_property(asserted_property: str | None) -> bool:
    """True when a claim's property is never public."""
    return bool(_WITHHELD_RE.search((asserted_property or "").strip()))


def withheld_property_q() -> Q:
    """:func:`is_withheld_property` for an assertion queryset."""
    return Q(asserted_property__iregex=_WITHHELD_PATTERN)


def has_private_content(graph) -> bool:
    """True when a file holds a private class or a withheld property of ours."""
    bases = ("https://cair-nepal.org/heritagegraph/", "https://w3id.org/heritagegraph/")
    if private_file_subjects(graph):
        return True
    return any(
        str(p).startswith(bases) and is_withheld_property(str(p))
        for p in set(graph.predicates())
    )


#: A person a manuscript of this year or later names may be living.
LIVING_FROM = 1945


def without_living_people(graph):
    """``graph`` without the links manuscripts dated 1945 or later make to people.

    A person the file names only through such links is left out too. Returns
    ``graph`` itself when there is nothing to remove.
    """
    from rdflib import Graph, URIRef
    from rdflib.namespace import RDF

    crm = "http://www.cidoc-crm.org/cidoc-crm/"
    ontologies = ("https://cair-nepal.org/heritagegraph/", "https://w3id.org/heritagegraph/")
    created = URIRef("http://purl.org/dc/terms/created")
    late = {
        subject
        for subject, value in graph.subject_objects(created)
        if "/resource/manuscript/" in str(subject)
        and any(int(year) >= LIVING_FROM for year in re.findall(r"\d{4}", str(value)))
    }
    if not late:
        return graph
    people = set(graph.subjects(RDF.type, URIRef(crm + "E21_Person")))
    links = {URIRef(crm + "P14_carried_out_by"), URIRef(crm + "P129_is_about")}
    links |= {URIRef(base + name) for base in ontologies for name in ("commissionedBy", "dataset/scribe")}
    dropped = {
        (s, p, o)
        for s in late
        for p, o in graph.predicate_objects(s)
        if p in links and (o in people or "/resource/person/" in str(o))
    }
    if not dropped:
        return graph
    only_late = {
        person
        for _s, _p, person in dropped
        if all((s, p, person) in dropped for s, p in graph.subject_predicates(person))
    }
    kept = Graph()
    for triple in graph:
        if triple not in dropped and triple[0] not in only_late:
            kept.add(triple)
    return kept


def has_publishable_label(instance: Any) -> bool:
    """True when a row carries a name that can identify it to a reader.

    ``label_for_instance`` falls back to the primary key when ``name`` and
    ``title`` are both empty, so a contentless row still projects an
    ``rdfs:label`` — publishing as a bare digit or a stray keystroke ("S",
    "L"). Public consumers cannot tell those apart from real heritage: they
    render as nodes in the graph, cards in the Museum, and pins on the Atlas.
    Require a real name instead of trusting the fallback.

    Abstains (returns True) for objects that expose no label field at all —
    there is nothing to judge, and status remains the only gate.
    """
    attrs = [attr for attr in ("name", "title") if hasattr(instance, attr)]
    if not attrs:
        return True
    return any(
        (value := getattr(instance, attr, None)) and len(str(value).strip()) >= 2
        for attr in attrs
    )


def is_published_for_rdf(instance: Any) -> bool:
    """True when a CIDOC MetaData row may appear in graph/public and discovery."""
    return not is_private_model(instance) and is_live_record(instance)


def is_live_record(instance: Any) -> bool:
    """True when the review workflow has published a row.

    A live record is not edited in place or deleted by its contributor. Whether
    the public may see it is :func:`is_published_for_rdf`.

    Canonical ``None`` (legacy curated corpus — reviewed seed data with no
    workflow status) publishes; every withheld state and any unknown raw
    value does not. An approved status is necessary but not sufficient — a row
    with no identifying label is withheld regardless of who approved it.
    """
    canonical = to_canonical_status(getattr(instance, "status", None))
    if canonical in _WITHHELD_CANONICAL:
        return False
    # graph/public feeds the museum, record pages, LOD dumps and deposits, none
    # of which filter by CARE tier; only the SPARQL proxy did. So a record that
    # is not public does not enter it at all.
    if (getattr(instance, "access_tier", None) or "public") != "public":
        return False
    return has_publishable_label(instance)


def is_curated_assertion(assertion: Any) -> bool:
    """True when an accepted assertion may project an edge into graph/public."""
    if getattr(assertion, "reconciliation_status", None) != "accepted":
        return False
    if is_withheld_property(getattr(assertion, "asserted_property", None)):
        return False
    tag = (getattr(assertion, "contributed_by", None) or "").strip()
    return tag not in TEST_ASSERTION_CONTRIBUTORS


def unpublished_resource_iris() -> set[str]:
    """Resource IRIs excluded from scope=reviewed.

    Mirrors :func:`is_published_for_rdf` so the read path and the projection
    agree: explicitly withheld statuses, plus any row without an identifying
    label (which must never surface even when its status says approved).
    """
    from apps.cidoc_data.models import MetaData
    from apps.cidoc_data.rdf_publish import resource_uri_for_instance
    from django.apps import apps as django_apps

    out: set[str] = set()
    for model in django_apps.get_app_config("cidoc_data").get_models():
        if not issubclass(model, MetaData) or model is MetaData or model._meta.abstract:
            continue
        if is_private_model(model):
            out.update(resource_uri_for_instance(o) for o in model.objects.only("id"))
            continue
        rows = model.objects.filter(status__in=WITHHELD_STATUSES).only("id")
        out.update(resource_uri_for_instance(o) for o in rows)
        if any(f.name == "access_tier" for f in model._meta.concrete_fields):
            tiered = model.objects.exclude(access_tier="public").only("id")
            out.update(resource_uri_for_instance(o) for o in tiered)

        field_names = {f.name for f in model._meta.get_fields()}
        label_fields = [f for f in ("name", "title") if f in field_names]
        if not label_fields:
            continue
        for row in model.objects.exclude(status__in=WITHHELD_STATUSES).only(
            "id", *label_fields
        ):
            if not has_publishable_label(row):
                out.add(resource_uri_for_instance(row))
    return out
