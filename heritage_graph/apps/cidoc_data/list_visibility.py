"""The one visibility resolver for CIDOC reads (fails closed).

Rules, for every read path (lists, retrieve, custom actions, search, related,
assertions, identity summaries, clusters, sources, nested serializers):

- An allowlist: a row is public only when ``access_tier == "public"`` (and its
  workflow status is published). Null, unknown or future tier values are never
  visible to non-staff.
- Anonymous and ordinary users see public rows only.
- A contributor additionally sees rows they own (``contributor`` for entity
  rows, ``contributed_by`` for sources), never another contributor's.
- Staff see everything.
- A relation (assertion, cluster membership) is visible only when both ends
  are visible. Hidden relations are omitted, not redacted.

Add new read paths by calling into this module; do not filter inline.
"""

from __future__ import annotations

from functools import lru_cache

from apps.cidoc_data.publication_policy import PUBLIC_VISIBILITY, PUBLISHED_STATUSES
from django.apps import apps as django_apps
from django.db.models import Q, QuerySet

PUBLIC_TIER = "public"

#: ViewSet actions that mutate. Object access for these is decided by
#: permission classes (owner / reviewer), not read visibility, so reviewers can
#: still moderate rows the public cannot see.
WRITE_ACTIONS = frozenset({"create", "update", "partial_update", "destroy"})


def _is_truthy(value: str | None) -> bool:
    return (value or "").strip().lower() in ("1", "true", "yes")


def published_metadata_q() -> Q:
    """Rows visible in the public heritage catalog (legacy null/empty = published).

    Mirrors ``publication_policy.is_published_for_rdf``: an approved (or legacy
    unset) status is necessary but not sufficient. A non-public ``access_tier``
    or a record that is not marked ``public`` is withheld from every public surface.
    """
    return (
        (Q(status__in=PUBLISHED_STATUSES) | Q(status__isnull=True) | Q(status=""))
        & Q(access_tier=PUBLIC_TIER)
        & Q(visibility=PUBLIC_VISIBILITY)
    )


def _owner_q(username: str | None) -> Q:
    """Rows the caller owns. Never matches when there is no username.

    ``Q(contributor=None)`` would match every row with a null contributor, so a
    missing username must not be turned into a filter value.
    """
    if not username:
        return Q(pk__isnull=True)
    return Q(contributor=username)


def _is_privileged(user) -> bool:
    """Staff or an active reviewer/curator: may see non-public records."""
    from apps.heritage_data.permissions import is_reviewer_or_staff

    return is_reviewer_or_staff(user)


def _viewer(user_or_request):
    """``(is_authenticated, is_staff, username)`` for a user or request.

    ``None`` and anonymous users are the least-privileged viewer.
    """
    user = getattr(user_or_request, "user", user_or_request)
    is_auth = bool(user and getattr(user, "is_authenticated", False))
    is_staff = bool(is_auth and (user.is_staff or user.is_superuser))
    username = getattr(user, "username", None) if is_auth else None
    return is_auth, is_staff, username


def is_staff_viewer(user_or_request) -> bool:
    return _viewer(user_or_request)[1]


def visible_rows_q(user_or_request) -> Q:
    """Q for MetaData-backed rows this viewer may read (empty Q for staff)."""
    _, is_staff, username = _viewer(user_or_request)
    user = getattr(user_or_request, "user", user_or_request)
    if is_staff or _is_privileged(user):
        return Q()
    if username:
        return published_metadata_q() | _owner_q(username)
    return published_metadata_q()


def _can_see_every_source(user_or_request) -> bool:
    """Staff, plus the curator groups that already moderated sources."""
    is_auth, is_staff, _ = _viewer(user_or_request)
    if is_staff:
        return True
    user = getattr(user_or_request, "user", user_or_request)
    return bool(
        is_auth and user.groups.filter(name__in=["Reviewers", "Moderators"]).exists()
    )


def _datasource_q(user_or_request) -> Q:
    if _can_see_every_source(user_or_request):
        return Q()
    q = Q(access_tier=PUBLIC_TIER)
    if _viewer(user_or_request)[0]:
        user = getattr(user_or_request, "user", user_or_request)
        # Sensitive/indigenous sources stay curator-only even for the uploader
        # (CARE; pinned by test_security_phase0a).
        q |= Q(contributed_by=user) & ~Q(access_tier="sensitive_indigenous")
    return q


def apply_datasource_visibility(queryset: QuerySet, user_or_request) -> QuerySet:
    """DataSource rows: public, or owned by the viewer, or all for curators."""
    return queryset.filter(_datasource_q(user_or_request))


def _tier_q_for_model(model, user_or_request) -> Q | None:
    """Visibility Q for a tiered model, or ``None`` if the model has no tier."""
    if "access_tier" not in {f.name for f in model._meta.concrete_fields}:
        return None
    from apps.cidoc_data.models import DataSource, MetaData

    if issubclass(model, MetaData):
        return visible_rows_q(user_or_request)
    if model is DataSource:
        return _datasource_q(user_or_request)
    # A tiered model the resolver was never taught about: public rows only.
    return Q(access_tier=PUBLIC_TIER)


@lru_cache(maxsize=1)
def _tiered_integer_pk_models() -> tuple:
    """Models an assertion can point at (integer pk) that carry an access tier."""
    out = []
    for model in django_apps.get_models():
        if model._meta.abstract or model._meta.proxy:
            continue
        if model._meta.pk.get_internal_type() not in {
            "AutoField",
            "BigAutoField",
            "IntegerField",
        }:
            continue
        if "access_tier" in {f.name for f in model._meta.concrete_fields}:
            out.append(model)
    return tuple(out)


def entity_is_visible(model, pk, user_or_request) -> bool:
    """True when the viewer may see ``model`` row ``pk``.

    Untiered models carry no tier and stay visible; tiered rows follow the
    resolver. A missing row is not visible.
    """
    q = _tier_q_for_model(model, user_or_request)
    if q is None:
        return True
    try:
        return model.objects.filter(q, pk=pk).exists()
    except (ValueError, TypeError):
        return False


def _end_visible_q(ct_field: str, id_field: str, user_or_request) -> Q:
    """Q: the entity at one end of an assertion is visible, absent or untiered."""
    from django.contrib.contenttypes.models import ContentType

    ok = Q(**{f"{ct_field}__isnull": True})
    tiered_ct_ids = []
    for model in _tiered_integer_pk_models():
        ct = ContentType.objects.get_for_model(model)
        tiered_ct_ids.append(ct.pk)
        rows = model.objects.filter(_tier_q_for_model(model, user_or_request))
        ok |= Q(**{ct_field: ct.pk, f"{id_field}__in": rows.values("pk")})
    # Untiered entity types have no tier to enforce.
    ok |= ~Q(**{f"{ct_field}__in": tiered_ct_ids})
    return ok


def apply_assertion_visibility(queryset: QuerySet, user_or_request) -> QuerySet:
    """Assertions are visible only when both subject and object are visible."""
    if is_staff_viewer(user_or_request):
        return queryset
    return queryset.filter(
        _end_visible_q("content_type", "object_id", user_or_request),
        _end_visible_q("object_content_type", "object_object_id", user_or_request),
    )


def _is_active_reviewer(user_or_request) -> bool:
    user = getattr(user_or_request, "user", user_or_request)
    role = getattr(user, "reviewer_role", None) if user else None
    return bool(role is not None and getattr(role, "is_active", False))


def apply_assertion_read_visibility(queryset: QuerySet, user_or_request) -> QuerySet:
    """Assertions a viewer may read: both ends visible AND moderation allows.

    Every public read path for assertions goes through this function.

    - Staff and active reviewers: every status (they moderate the queue).
    - Authenticated contributors: accepted, the ones they contributed, and
      claims touching a row that is visible to them only because they own it
      (their own unpublished record's working state).
    - Anonymous: accepted only. Pending and rejected claims never leave the
      API for the public.

    The moderation gate is deliberately not inside
    :func:`apply_assertion_visibility` (end visibility only): cluster
    visibility reuses that one and must not hide a whole cluster because one
    membership is still pending review.
    """
    is_auth, is_staff, username = _viewer(user_or_request)
    if is_staff or _is_active_reviewer(user_or_request):
        return queryset
    queryset = apply_assertion_visibility(queryset, user_or_request)
    accepted = Q(reconciliation_status="accepted")
    if not is_auth:
        return queryset.filter(accepted)
    user = getattr(user_or_request, "user", user_or_request)
    owners = {v for v in (username, getattr(user, "email", None)) if v}
    both_ends_public = _end_visible_q("content_type", "object_id", None) & (
        _end_visible_q("object_content_type", "object_object_id", None)
    )
    return queryset.filter(accepted | Q(contributed_by__in=owners) | ~both_ends_public)


def apply_cluster_visibility(queryset: QuerySet, user_or_request) -> QuerySet:
    """Hide any cluster that has a membership the viewer cannot see.

    A cluster's label and member list derive from its members, so one hidden
    member makes the whole cluster unshowable to that viewer.
    """
    if is_staff_viewer(user_or_request):
        return queryset
    from apps.cidoc_data.models import HeritageAssertion

    members = HeritageAssertion.objects.filter(entity_cluster__isnull=False)
    visible = apply_assertion_visibility(members, user_or_request)
    hidden = members.exclude(pk__in=visible.values("pk"))
    return queryset.exclude(pk__in=hidden.values("entity_cluster_id"))


def apply_cidoc_list_visibility(queryset: QuerySet, request) -> QuerySet:
    """
    List API rules for MetaData-backed ViewSets:
    - Default: published catalog only (no pending/rejected leakage).
    - ?status=<workflow>: explicit filter; withheld rows only for owner or staff.
    - ?mine=1: authenticated contributor's rows (any status).
    - Staff + ?all=1: full table (curation).
    """
    is_auth, is_staff, username = _viewer(request)
    is_staff = is_staff or _is_privileged(getattr(request, "user", None))

    if is_staff and _is_truthy(request.query_params.get("all")):
        status = (request.query_params.get("status") or "").strip()
        if status:
            return queryset.filter(status=status)
        return queryset

    if _is_truthy(request.query_params.get("mine")) and is_auth and username:
        return queryset.filter(contributor=username)

    status = (request.query_params.get("status") or "").strip()
    if status:
        qs = queryset.filter(status=status)
        if status in PUBLISHED_STATUSES and not is_staff:
            # Others' private/restricted rows stay hidden even when approved.
            qs = qs.filter(access_tier=PUBLIC_TIER).filter(
                Q(visibility=PUBLIC_VISIBILITY) | _owner_q(username)
            )
        # Any explicitly requested non-published status is private: owner or
        # staff only. Anonymous callers get nothing — previously a missing
        # username skipped the owner filter and leaked every pending row.
        if status not in PUBLISHED_STATUSES and not is_staff:
            if not username:
                return queryset.none()
            qs = qs.filter(contributor=username)
        return qs

    return queryset.filter(published_metadata_q())


def apply_cidoc_retrieve_visibility(queryset: QuerySet, request) -> QuerySet:
    """Retrieve and every non-list read: published rows, own rows, or staff."""
    return queryset.filter(visible_rows_q(request))


def apply_cidoc_action_visibility(queryset: QuerySet, request, action) -> QuerySet:
    """Visibility for any ViewSet action, failing closed for unknown actions.

    ``list`` follows the list rules; mutating actions are left to permission
    classes; everything else (``retrieve`` and every custom ``@action``) gets
    the retrieve rules, so a new action cannot fall through unfiltered.
    """
    if action == "list":
        return apply_cidoc_list_visibility(queryset, request)
    if action in WRITE_ACTIONS:
        return queryset
    return apply_cidoc_retrieve_visibility(queryset, request)
