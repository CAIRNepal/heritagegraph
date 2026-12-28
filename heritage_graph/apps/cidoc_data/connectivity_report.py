"""How connected the public catalog is, as counts only (never record names).

Read-only. "Published" is the public catalog's gate (``published_metadata_q``).
A relation is what ``public_catalog.relations_for`` can show: an accepted
``relationship.*`` assertion with both ends published. Assertions from test
contributors are left out here and counted separately.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from apps.cidoc_data import public_catalog as catalog
from apps.cidoc_data.list_visibility import published_metadata_q
from apps.cidoc_data.models import ArchitecturalStructure, Location, MetaData
from apps.cidoc_data.publication_policy import is_curated_assertion
from django.apps import apps
from django.contrib.contenttypes.models import ContentType

#: Predicates that only say where something is: the ontology's slots whose range
#: is ``Place``, plus ``located_in``. ``endowed_land`` also ranges over Place but
#: is left out: it states which property an endowment holds, not where a record
#: is. A relation with a ``Location`` record at either end counts as location
#: whatever its predicate (``endowed_land`` included).
LOCATION_PREDICATES = frozenset(
    {
        "contains_structure",
        "end_place",
        "has_current_location",
        "has_former_location",
        "hypothesized_location",
        "located_in",
        "route_places",
        "start_place",
        "took_place_at",
    }
)


def _percent(part: int, whole: int) -> float:
    return round(100 * part / whole, 1) if whole else 0.0


def _ct(model: type) -> ContentType:
    return ContentType.objects.get_for_model(model, for_concrete_model=True)


def _records_per_class() -> list[dict[str, Any]]:
    rows = []
    for model in apps.get_app_config("cidoc_data").get_models():
        if not issubclass(model, MetaData):
            continue
        kind = catalog.KIND_BY_MODEL.get(model)
        rows.append(
            {
                "model": model.__name__,
                "kind": kind.key if kind else None,
                "category": kind.category if kind else None,
                "published": model.objects.filter(published_metadata_q()).count(),
                "total": model.objects.count(),
            }
        )
    return sorted(rows, key=lambda r: (r["kind"] is None, r["model"]))


def _relations() -> tuple[dict[str, Any], set[tuple[int, int]]]:
    """Relation counts, and the ``(content type id, pk)`` of every connected record."""
    published: dict[int, set[int]] = {}

    def is_published(ct_id: int | None, pk: int | None) -> bool:
        if ct_id is None or pk is None:
            return False
        if ct_id not in published:
            model = ContentType.objects.get_for_id(ct_id).model_class()
            published[ct_id] = (
                set(
                    model.objects.filter(published_metadata_q()).values_list(
                        "pk", flat=True
                    )
                )
                if model is not None
                and model not in catalog.NEVER_RELATED_MODELS
                and hasattr(model, "access_tier")
                else set()
            )
        return pk in published[ct_id]

    edges: set[tuple[str, int, int, int, int]] = set()
    test_edges: set[tuple[str, int, int, int, int]] = set()
    for a in catalog.relation_assertions().iterator():
        if not (
            is_published(a.content_type_id, a.object_id)
            and is_published(a.object_content_type_id, a.object_object_id)
        ):
            continue
        edge = (
            a.asserted_property.split(".", 1)[1],
            a.content_type_id,
            a.object_id,
            a.object_content_type_id,
            a.object_object_id,
        )
        (edges if is_curated_assertion(a) else test_edges).add(edge)

    by_predicate = Counter(e[0] for e in edges)
    location_ct = _ct(Location).pk
    other = sum(
        1
        for code, s_ct, _s, o_ct, _o in edges
        if code not in LOCATION_PREDICATES and location_ct not in (s_ct, o_ct)
    )
    connected = {(e[1], e[2]) for e in edges} | {(e[3], e[4]) for e in edges}
    return (
        {
            "total": len(edges),
            "not_location": other,
            "not_location_percent": _percent(other, len(edges)),
            "by_predicate": dict(
                sorted(by_predicate.items(), key=lambda kv: (-kv[1], kv[0]))
            ),
            "excluded_test_contributor": len(test_edges - edges),
        },
        connected,
    )


def _without_relations(connected: set[tuple[int, int]]) -> list[dict[str, Any]]:
    rows = []
    for kind in catalog.KINDS:
        ct_id = _ct(kind.model).pk
        pks = list(catalog.published(kind).values_list("pk", flat=True))
        lonely = sum((ct_id, pk) not in connected for pk in pks)
        rows.append(
            {
                "kind": kind.key,
                "published": len(pks),
                "without_relations": lonely,
                "percent": _percent(lonely, len(pks)),
            }
        )
    return rows


def _filled(obj: Any, field: str, photos: dict[int, Any]) -> bool:
    """Whether the public record would show something for ``field``."""
    if field == "name_ne":
        return bool(catalog.labels_of(obj).get("ne"))
    if field == "coordinates":
        return catalog.coordinates(obj) is not None
    if field == "media":
        return bool(catalog.media_items(obj, photos=photos))
    value = getattr(obj, field, None)
    return value not in (None, "", [], {}, catalog.UNSPECIFIED)


def _field_coverage() -> list[dict[str, Any]]:
    rows = []
    for kind in catalog.KINDS:
        objs = list(catalog.published(kind))
        fields = [f for f, _ in kind.facts] + list(kind.summary_fields)
        fields += [kind.type_field, kind.location_field, "media", "name_ne"]
        if any(f.name == "coordinates_legacy" for f in kind.model._meta.fields):
            fields.append("coordinates")
        coverage = {}
        photos = catalog.record_photos_for(objs)
        for field in dict.fromkeys(f for f in fields if f):
            filled = sum(_filled(o, field, photos.get(o.pk, {})) for o in objs)
            coverage[field] = {"filled": filled, "percent": _percent(filled, len(objs))}
        rows.append({"kind": kind.key, "published": len(objs), "fields": coverage})
    return rows


def _structure_places() -> dict[str, dict[str, int]]:
    """Gaps between a structure's place columns and its assertions."""
    asserted = {
        (a.object_id, a.object_object_id)
        for a in catalog.relation_assertions().filter(
            asserted_property="relationship.has_current_location",
            content_type=_ct(ArchitecturalStructure),
            object_content_type=_ct(Location),
        )
        if is_curated_assertion(a)
    }
    published = set(
        ArchitecturalStructure.objects.filter(published_metadata_q()).values_list(
            "pk", flat=True
        )
    )
    counts = {
        key: {"published": 0, "total": 0}
        for key in (
            "with_place",
            "place_without_assertion",
            "location_name_is_own_name",
        )
    }

    def count(key: str, pk: int) -> None:
        counts[key]["total"] += 1
        counts[key]["published"] += pk in published

    rows = ArchitecturalStructure.objects.values_list(
        "pk", "name", "location_name", "has_current_location_id"
    )
    for pk, name, location_name, place_id in rows.iterator():
        if place_id is not None:
            count("with_place", pk)
            if (pk, place_id) not in asserted:
                count("place_without_assertion", pk)
        own = name.strip().casefold()
        if own and location_name.strip().casefold() == own:
            count("location_name_is_own_name", pk)
    return counts


def build_report() -> dict[str, Any]:
    relations, connected = _relations()
    return {
        "records": _records_per_class(),
        "relations": relations,
        "without_relations": _without_relations(connected),
        "field_coverage": _field_coverage(),
        "structure_places": _structure_places(),
    }


def format_report(report: dict[str, Any]) -> str:
    lines = ["Records (published / total)"]
    for r in report["records"]:
        where = r["category"] or "not in the public catalog"
        lines.append(
            f"  {r['model']:<24} {r['published']:>6} / {r['total']:<6} {where}"
        )

    rel = report["relations"]
    lines += [
        "",
        f"Relations between published records: {rel['total']}",
        f"  not about location: {rel['not_location']} ({rel['not_location_percent']}%)",
    ]
    lines += [f"  {code:<32} {n:>6}" for code, n in rel["by_predicate"].items()]
    lines.append(
        f"  left out, from test contributors: {rel['excluded_test_contributor']}"
    )

    lines += ["", "Published catalog records with no relations"]
    lines += [
        f"  {r['kind']:<12} {r['without_relations']:>6} of {r['published']:<6}"
        f" ({r['percent']}%)"
        for r in report["without_relations"]
    ]

    lines += ["", "Field coverage (published records)"]
    for r in report["field_coverage"]:
        lines.append(f"  {r['kind']} ({r['published']})")
        lines += [
            f"    {field:<22} {c['filled']:>6}  {c['percent']}%"
            for field, c in r["fields"].items()
        ]

    lines += ["", "Structure places (published / total)"]
    lines += [
        f"  {key:<28} {c['published']:>6} / {c['total']}"
        for key, c in report["structure_places"].items()
    ]
    return "\n".join(lines)
