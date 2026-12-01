"""What a caller may see of assertions, identity clusters and revisions.

These surfaces describe typed records, so they inherit the central publication
policy instead of restating it: a record is visible to an anonymous caller only when
``published_metadata_q`` (visibility, status and access tier) says so. Authorised
reviewers/curators see everything; an authenticated contributor also sees the
assertions they proposed themselves.

Contributor identity (``contributed_by``, which can hold an email address) is
never returned to anyone but the contributor and reviewers, whatever the
publication status of the record it is attached to.
"""

from __future__ import annotations

from apps.cidoc_data.list_visibility import published_metadata_q
from apps.cidoc_data.models import MetaData
from apps.cidoc_data.publication_policy import TEST_ASSERTION_CONTRIBUTORS
from apps.heritage_data.permissions import is_reviewer_or_staff
from django.apps import apps as django_apps
from django.contrib.contenttypes.models import ContentType
from django.db.models import Q, QuerySet


def _user(request_or_user):
    return getattr(request_or_user, "user", request_or_user)


def is_privileged(request_or_user) -> bool:
    """Staff or an active reviewer/curator."""
    return is_reviewer_or_staff(_user(request_or_user))


def viewer_contributor_keys(request_or_user) -> list[str]:
    """Values an assertion's ``contributed_by`` may hold for this caller."""
    user = _user(request_or_user)
    if not user or not getattr(user, "is_authenticated", False):
        return []
    return [k for k in {user.email, user.username} if k]


def can_see_contributor(request_or_user, assertion) -> bool:
    """Only reviewers and the contributor themselves see who contributed."""
    if is_privileged(request_or_user):
        return True
    owner = (getattr(assertion, "contributed_by", "") or "").strip()
    return bool(owner) and owner in viewer_contributor_keys(request_or_user)


def metadata_models():
    """Every concrete typed-record model (the MetaData subclasses)."""
    return [
        m
        for m in django_apps.get_app_config("cidoc_data").get_models()
        if issubclass(m, MetaData) and not m._meta.abstract
    ]


def visible_record_q(ct_field: str = "content_type", id_field: str = "object_id") -> Q:
    """Q matching rows whose (content type, id) points at a publicly visible record.

    Default-deny: a pointer at a non-record model, or at a record the policy
    withholds, never matches.
    """
    q = Q(pk__in=[])
    for model in metadata_models():
        ct = ContentType.objects.get_for_model(model, for_concrete_model=True)
        public_ids = model.objects.filter(published_metadata_q()).values("pk")
        q |= Q(**{ct_field: ct.id, f"{id_field}__in": public_ids})
    return q


def wrapper_record_public_q(prefix: str = "") -> Q:
    """For a ``CulturalEntity`` (or a row related to one via ``prefix``): the entity
    is unlinked, or the typed record it wraps is publicly visible.

    A wrapper, its revisions and its history carry the whole record JSON, so they
    are never more public than the record. ``prefix`` is the lookup path to the
    entity, with a trailing ``__`` (e.g. ``"entity__"``), or empty.
    """
    return Q(**{f"{prefix}cidoc_content_type__isnull": True}) | visible_record_q(
        f"{prefix}cidoc_content_type", f"{prefix}cidoc_object_id"
    )


def _object_side_q() -> Q:
    """An assertion's object (if any) must be visible too, or it leaks the link."""
    return Q(object_content_type__isnull=True) | visible_record_q(
        "object_content_type", "object_object_id"
    )


def visible_assertions(qs: QuerySet, request_or_user) -> QuerySet:
    """Restrict an assertion queryset to what the caller may see."""
    if is_privileged(request_or_user):
        return qs
    public = Q(reconciliation_status="accepted") & visible_record_q() & _object_side_q()
    keys = viewer_contributor_keys(request_or_user)
    if keys:
        public |= Q(contributed_by__in=keys)
    return qs.filter(public).exclude(contributed_by__in=TEST_ASSERTION_CONTRIBUTORS)


def visible_clusters(qs: QuerySet, request_or_user) -> QuerySet:
    """Identity clusters an anonymous caller may see.

    A cluster's label, aliases and members come from its member records, so it is
    shown only when it has at least one active member and **every** active member
    is publicly visible. One private member hides the whole cluster.
    """
    if is_privileged(request_or_user):
        return qs
    from apps.cidoc_data.identity_services import active_membership_qs

    members = active_membership_qs()
    hidden = members.exclude(visible_record_q()).values("entity_cluster_id")
    present = members.values("entity_cluster_id")
    return qs.filter(pk__in=present).exclude(pk__in=hidden)
