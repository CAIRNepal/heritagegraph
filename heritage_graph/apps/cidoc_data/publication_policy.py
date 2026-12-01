"""Curation gate for RDF publication — single source of truth (read + write paths)."""

from __future__ import annotations

from typing import Any

from apps.cidoc_data.canonical_status import (
    UNKNOWN_STATUS,
    CanonicalStatus,
    to_canonical_status,
)

# The only visibility anonymous readers may see (see MetaData.visibility).
PUBLIC_VISIBILITY = "public"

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


def is_publicly_visible(instance: Any) -> bool:
    """True when the record's own visibility allows anonymous readers.

    Objects that carry no ``visibility`` field (not MetaData-backed) abstain, so
    status and access tier remain their only gates. For MetaData rows, anything
    other than an explicit ``public`` (including an unknown stored value) is
    withheld: default-deny, like the status gate.
    """
    if not hasattr(instance, "visibility"):
        return True
    return getattr(instance, "visibility", None) == PUBLIC_VISIBILITY


def publication_blockers(instance: Any) -> list[str]:
    """Reasons a record would not be served publicly even if made ``public``.

    Visibility itself is not a blocker: this answers "what else stands in the way".
    Empty means making the record public will publish it. It mirrors the checks in
    :func:`is_published_for_rdf`, so the review UI never restates policy.
    """
    reasons: list[str] = []
    canonical = to_canonical_status(getattr(instance, "status", None))
    if canonical in _WITHHELD_CANONICAL:
        reasons.append("The record has not been accepted by a reviewer.")
    tier = getattr(instance, "access_tier", None) or "public"
    if tier != "public":
        reasons.append(
            f"Its access tier ({tier}) does not allow public release."
        )
    if not has_publishable_label(instance):
        reasons.append("It has no identifying name or title.")
    return reasons


def is_published_for_rdf(instance: Any) -> bool:
    """True when a CIDOC MetaData row may appear in graph/public and discovery.

    Canonical ``None`` (legacy curated corpus — reviewed seed data with no
    workflow status) publishes; every withheld state and any unknown raw
    value does not. An approved status is necessary but not sufficient — a row
    with no identifying label is withheld regardless of who approved it.
    """
    canonical = to_canonical_status(getattr(instance, "status", None))
    if canonical in _WITHHELD_CANONICAL:
        return False
    # Visibility, status and access tier must all allow it. A record is never
    # public just because it was approved: it also has to be marked public.
    if not is_publicly_visible(instance):
        return False
    # graph/public feeds the museum, record pages, LOD dumps and deposits, none
    # of which filter by CARE tier; only the SPARQL proxy did. So a record that
    # is not public does not enter it at all.
    if (getattr(instance, "access_tier", None) or "public") != "public":
        return False
    return has_publishable_label(instance)


ANONYMOUS_ATTRIBUTION = "Anonymous contributor"
# Agents that are software, not people: their label is provenance, not personal data.
_MACHINE_AGENT_PREFIX = "pipeline/"


def public_attribution(assertion: Any) -> str:
    """Who a public export may name as the source of an assertion (#95).

    Contributor identity (``contributed_by`` may be an email or a name, and
    ``attributed_to_agent`` is often a username) is kept in the database but is
    never written to public RDF by default. Machine pipeline agents keep their
    label, so AI origin stays visible. Everyone else is the anonymous label.

    Named attribution would need an explicit per-contributor opt-in; none is
    modelled yet, so this is the single place to add it.
    """
    agent = (getattr(assertion, "attributed_to_agent", "") or "").strip()
    if agent.startswith(_MACHINE_AGENT_PREFIX):
        return agent
    return ANONYMOUS_ATTRIBUTION


def is_curated_assertion(assertion: Any) -> bool:
    """True when an accepted assertion may project an edge into graph/public."""
    if getattr(assertion, "reconciliation_status", None) != "accepted":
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
        rows = model.objects.filter(status__in=WITHHELD_STATUSES).only("id")
        out.update(resource_uri_for_instance(o) for o in rows)
        if any(f.name == "visibility" for f in model._meta.concrete_fields):
            hidden = model.objects.exclude(visibility=PUBLIC_VISIBILITY).only("id")
            out.update(resource_uri_for_instance(o) for o in hidden)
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
