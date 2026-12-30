"""Explore filters for objects, manuscripts and documents.

The filters are offered only with their category chosen. Their values are kept
one per row in ``CatalogFacetValue``, so choosing and counting use an index.
"""

from __future__ import annotations

from apps.cidoc_data.models import (
    CatalogFacetValue,
    Document,
    HeritageObject,
    Manuscript,
)
from django.db.models import Count
from django.db.models.signals import post_delete, post_save

#: category -> (kind key, the query parameters, each named after its column)
FILTERS: dict[str, tuple[str, tuple[str, ...]]] = {
    "manuscripts": ("manuscript", ("script", "language", "subject_area")),
    "objects": ("object", ("object_type", "material", "keeper")),
    "documents": ("document", ("document_type", "language")),
}
PARAMS = tuple(dict.fromkeys(p for _, params in FILTERS.values() for p in params))
FACET_LIMIT = 50
_MODELS = {"manuscript": Manuscript, "object": HeritageObject, "document": Document}
_KEYS = {model: key for key, model in _MODELS.items()}


def values(text: str | None) -> list[str]:
    """The separate values of a column, as catalog sync joins them."""
    parts = (part.strip()[:255] for part in (text or "").split(";"))
    return list(dict.fromkeys(part for part in parts if part))


def read(request, category: str) -> tuple[dict[str, str], str | None]:
    """``(chosen, error)``: the collection filters of a request."""
    chosen = {p: v for p in PARAMS if (v := (request.GET.get(p) or "").strip())}
    offered = FILTERS.get(category, ("", ()))[1]
    for param in chosen:
        if param not in offered:
            named = ", ".join(c for c, (_, ps) in FILTERS.items() if param in ps)
            return {}, f"{param} needs category to be one of: {named}."
    return chosen, None


def apply(kind, qs, category: str, chosen: dict[str, str], without: str = ""):
    """``qs`` narrowed by the chosen values; other categories are left as they are."""
    if not chosen or kind.category != category:
        return qs
    for facet, value in chosen.items():
        if facet != without:
            found = CatalogFacetValue.objects.filter(
                kind=kind.key, facet=facet, value=value
            )
            qs = qs.filter(pk__in=found.values("object_id"))
    return qs


def facets(category: str, kinds: list, queryset) -> dict[str, list[dict]]:
    """``{facet: [{facet: value, "count": n}]}`` for the chosen category.

    Each facet is counted without its own filter, so a count is what choosing
    the value returns. ``queryset(kind, without=facet)`` is the view's.
    """
    if category not in FILTERS:
        return {}
    key, params = FILTERS[category]
    kind = next(k for k in kinds if k.key == key)
    out = {}
    for facet in params:
        records = queryset(kind, without=facet).order_by().values("pk")
        rows = (
            CatalogFacetValue.objects.filter(
                kind=key, facet=facet, object_id__in=records
            )
            .values_list("value")
            .annotate(n=Count("object_id"))
            .order_by("-n", "value")[:FACET_LIMIT]
        )
        out[facet] = [{facet: value, "count": n} for value, n in rows]
    return out


# ── keeping the values in step ───────────────────────────────────────────


def index(record) -> None:
    key = _KEYS[type(record)]
    _, params = next(v for v in FILTERS.values() if v[0] == key)
    CatalogFacetValue.objects.filter(kind=key, object_id=record.pk).delete()
    CatalogFacetValue.objects.bulk_create(
        CatalogFacetValue(kind=key, object_id=record.pk, facet=facet, value=value)
        for facet in params
        for value in values(getattr(record, facet))
    )


def _saved(sender, instance, raw=False, **kwargs):
    if not raw:
        index(instance)


def _deleted(sender, instance, **kwargs):
    CatalogFacetValue.objects.filter(kind=_KEYS[sender], object_id=instance.pk).delete()


def connect_signals() -> None:
    for model in _MODELS.values():
        post_save.connect(_saved, sender=model, dispatch_uid=f"facets_{model.__name__}")
        post_delete.connect(
            _deleted, sender=model, dispatch_uid=f"unfacet_{model.__name__}"
        )
