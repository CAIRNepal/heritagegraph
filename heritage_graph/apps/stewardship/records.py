"""Heritage records as stewardship sees them, and the one way to change who may
read one. Enforcement itself stays in ``cidoc_data.list_visibility``."""

from functools import lru_cache

from apps.cidoc_data.models import ACCESS_TIER_CHOICES, HeritageAssertion, MetaData
from django.apps import apps as django_apps
from django.conf import settings
from django.contrib.contenttypes.models import ContentType
from django.db import transaction
from django.db.models import Q

TIERS = tuple(value for value, _ in ACCESS_TIER_CHOICES)
PUBLIC = "public"


@lru_cache(maxsize=1)
def record_models() -> dict:
    return {
        m._meta.model_name: m
        for m in django_apps.get_app_config("cidoc_data").get_models()
        if issubclass(m, MetaData) and not m._meta.abstract
    }


def label_of(obj) -> str:
    return (
        getattr(obj, "name", "")
        or getattr(obj, "title", "")
        or f"{obj._meta.verbose_name} {obj.pk}"
    )[:255]


def type_label(record_type: str) -> str:
    model = record_models().get(record_type)
    return str(model._meta.verbose_name).capitalize() if model else record_type


def find(record_type, record_id, *, lock=False):
    model = record_models().get(str(record_type))
    if model is None:
        return None
    qs = model.objects.select_for_update() if lock else model.objects
    try:
        return qs.filter(pk=int(record_id)).first()
    except (TypeError, ValueError):
        return None


def summary(obj, record_type=None) -> dict:
    record_type = record_type or obj._meta.model_name
    return {
        "record_type": record_type,
        "type_label": type_label(record_type),
        "record_id": obj.pk,
        "label": label_of(obj),
        "access_tier": obj.access_tier,
        "care_labels": obj.care_labels or [],
        "status": obj.status or "",
    }


def summaries(pairs) -> dict:
    """``{(type, id): summary}`` with one query per type."""
    wanted: dict[str, set] = {}
    for record_type, record_id in pairs:
        wanted.setdefault(record_type, set()).add(record_id)
    out = {}
    for record_type, ids in wanted.items():
        model = record_models().get(record_type)
        if model is None:
            continue
        for obj in model.objects.filter(pk__in=ids):
            out[(record_type, obj.pk)] = summary(obj, record_type)
    return out


def republish_edges(obj) -> None:
    """Add or remove every graph edge touching ``obj`` to match its new tier.

    Saving the row already handles the record itself and the search index. An
    edge held by *another* record that points here is only reconsidered when
    its assertion is published again.
    """
    if not getattr(settings, "RDF_SYNC_ENABLED", False):
        return
    ct = ContentType.objects.get_for_model(obj, for_concrete_model=True)
    ids = list(
        HeritageAssertion.objects.filter(
            Q(content_type=ct, object_id=obj.pk)
            | Q(object_content_type=ct, object_object_id=obj.pk)
        ).values_list("pk", flat=True)
    )

    def _run():
        from apps.graph.kg_engine.engine import get_kg_engine

        engine = get_kg_engine()
        for assertion in HeritageAssertion.objects.filter(pk__in=ids):
            engine.publish_assertion(assertion)

    transaction.on_commit(_run)


def withdraw_stories(obj) -> None:
    """Withdraw saved stories that tell, or mention, a record leaving the public.

    A story keeps its own copy of the facts, so hiding the record does not
    touch it until the nightly refresh.
    """
    from apps.cidoc_data import public_catalog as cat
    from apps.stories import transitions
    from apps.stories.models import Story

    kind = cat.KIND_BY_MODEL.get(type(obj))
    if kind is None:
        return
    refs = [cat.public_id(kind, obj.pk, None)]
    qid = cat.qids_for(kind.model, [obj.pk]).get(str(obj.pk))
    if qid:
        refs.append(qid)
    match = Q()
    for ref in refs:
        match |= Q(subject_ref=ref) | Q(packet__icontains=f'"{ref}"')
    for story in Story.objects.filter(match).exclude(status=Story.Status.WITHDRAWN):
        transitions.withdraw(story)


def apply_access(obj, *, access_tier=None, care_labels=None) -> None:
    """Change tier and labels. Saving re-projects the graph and search index."""
    fields = []
    if access_tier is not None:
        obj.access_tier = access_tier
        fields.append("access_tier")
    if care_labels is not None:
        obj.care_labels = care_labels
        fields.append("care_labels")
    if not fields:
        return
    if any(f.name == "updated_at" for f in obj._meta.concrete_fields):
        fields.append("updated_at")
    obj.save(update_fields=fields)
    republish_edges(obj)
    if obj.access_tier != PUBLIC:
        from apps.graph.open_data import discard_snapshot

        withdraw_stories(obj)
        # Registered after the graph removal, so the next dump is built clean.
        transaction.on_commit(discard_snapshot)
