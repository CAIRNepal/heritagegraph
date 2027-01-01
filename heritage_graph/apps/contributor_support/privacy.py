"""Who may see a contribution, and the helpers that keep it that way."""

from __future__ import annotations

from apps.cidoc_data.models import MetaData
from apps.cidoc_data.publication_policy import is_published_for_rdf
from apps.heritage_data.permissions import can_curate_qr, is_reviewer_or_staff
from django.apps import apps as django_apps
from django.contrib.contenttypes.models import ContentType
from django.db.models import Exists, OuterRef, Q

# Higher is more protective; unknown values rank as most protective.
TIER_RANK = {
    "public": 0,
    "restricted": 1,
    "org_only": 1,
    "community_only": 2,
    "sensitive_indigenous": 3,
}
NON_PUBLIC_TIERS = [t for t in TIER_RANK if t != "public"]

# The three choices a contributor sees, and the access tier each one stores.
# No choice adds a Local Contexts label: a community applies those, not software.
VISIBILITY = {
    "public": "public",
    "community": "community_only",
    "sensitive": "sensitive_indigenous",
}


def tier_rank(tier) -> int:
    return TIER_RANK.get(tier or "public", max(TIER_RANK.values()))


def strictest(*tiers) -> str:
    return max((t or "public" for t in tiers), key=tier_rank, default="public")


def is_reviewer(user) -> bool:
    """Reviewers, moderators, curators and staff."""
    return bool(
        user
        and user.is_authenticated
        and (can_curate_qr(user) or is_reviewer_or_staff(user))
    )


def owns(user, entity) -> bool:
    return bool(user and user.is_authenticated and entity.contributor_id == user.pk)


def record_of(entity):
    """The CIDOC row a contribution describes, or None."""
    from apps.heritage_data.models import _resolve_linked_cidoc_instance

    return _resolve_linked_cidoc_instance(entity)


def chosen_tier(entity) -> str:
    row = entity.visibility_choices.order_by("-created_at").first()
    return row.tier if row else "public"


def effective_tier(entity) -> str:
    cidoc = record_of(entity)
    tiers = [chosen_tier(entity)]
    if cidoc is not None:
        tiers.append(cidoc.access_tier)
    else:
        revision = entity.current_revision or entity.get_latest_revision()
        if revision is not None and isinstance(revision.data, dict):
            tiers.append(revision.data.get("access_tier"))
    return strictest(*tiers)


def in_closed_project(entity) -> bool:
    """Records of a non-public project stay with its members."""
    from apps.heritage_data.models import Project, ProjectEntity

    return (
        ProjectEntity.objects.filter(entity=entity)
        .exclude(project__visibility=Project.VISIBILITY_PUBLIC)
        .exists()
    )


def record_is_public(entity) -> bool:
    """True when anyone, signed in or not, may read this contribution."""
    if tier_rank(chosen_tier(entity)) > 0 or in_closed_project(entity):
        return False
    cidoc = record_of(entity)
    if cidoc is not None:
        return is_published_for_rdf(cidoc)
    return entity.status == "accepted" and tier_rank(effective_tier(entity)) == 0


def can_read_record(user, entity) -> bool:
    return owns(user, entity) or is_reviewer(user) or record_is_public(entity)


def restricted_entity_q() -> Q:
    """Q matching CulturalEntity wrappers whose record is not public.

    Every read of a wrapper goes through this, so it is subqueries only; the
    content types are one query, then cached by Django.
    """
    from .models import VisibilityChoice

    newer = VisibilityChoice.objects.filter(
        entity=OuterRef("entity"), created_at__gt=OuterRef("created_at")
    )
    chosen = VisibilityChoice.objects.exclude(tier="public").filter(~Exists(newer))
    q = Q(current_revision__data__access_tier__in=NON_PUBLIC_TIERS) | Q(
        pk__in=chosen.order_by().values("entity_id")
    )
    models = [
        model
        for model in django_apps.get_app_config("cidoc_data").get_models()
        if issubclass(model, MetaData)
    ]
    for model, ct in ContentType.objects.get_for_models(*models).items():
        hidden = model.objects.exclude(access_tier="public").order_by().values("pk")
        q |= Q(cidoc_content_type=ct, cidoc_object_id__in=hidden)
    return q


def exclude_restricted_wrappers(queryset, user, entity_path: str = ""):
    """Drop restricted records from a CulturalEntity (or related) queryset.

    The wrapper's status says whether a record passed review, not who may see
    it. Owners and reviewers keep access; everyone else loses restricted rows.
    """
    from apps.heritage_data.models import CulturalEntity

    if is_reviewer(user):
        return queryset
    hidden = CulturalEntity.objects.filter(restricted_entity_q())
    if user is not None and user.is_authenticated:
        hidden = hidden.exclude(contributor=user)
    lookup = f"{entity_path}__pk__in" if entity_path else "pk__in"
    return queryset.exclude(**{lookup: hidden.values("pk")})
