"""Relation filters of the public catalog: records by deity, tradition, festival
or place.

A filter matches through published relations only (``relation_assertions``), to
a record that has a page. A place takes in the places inside it, followed
through ``located_in``. Counts are made from the same relations, so a count is
what choosing that value returns.
"""

from __future__ import annotations

from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.models import Location
from apps.cidoc_data.publication_policy import TEST_ASSERTION_CONTRIBUTORS
from django.db.models import Q

#: URL parameter -> the kind of record it names.
PARAMS: dict[str, str] = {
    "deity": "deity",
    "tradition": "tradition",
    "festival": "festival",
    "within": "location",
}
PLACE_PARAM = "within"

#: Predicates that put their subject at their object, and the one that runs the
#: other way. Possible (hypothesised) locations are not places a record is in.
AT_PLACE = (
    "has_current_location",
    "took_place_at",
    "located_in",
    "start_place",
    "end_place",
    "route_places",
)
HOLDS = ("contains_structure",)

#: How deep places may nest before the walk stops.
MAX_PLACE_DEPTH = 12
#: Values offered per filter, most records first.
FACET_LIMIT = 20


def _props(codes: tuple[str, ...]) -> list[str]:
    return [f"relationship.{c}" for c in codes]


def _assertions(among: list[str] | None = None):
    return cat.relation_assertions(among).exclude(
        contributed_by__in=TEST_ASSERTION_CONTRIBUTORS
    )


def resolve_filter(param: str, ref: str):
    """The published record ``ref`` names for ``param``, or ``None``."""
    found = cat.resolve(ref)
    if found is None or found[0].key != PARAMS[param]:
        return None
    return found


def places_within(pk: int) -> set[int]:
    """The place and every published place inside it. Cycles end the walk."""
    ct = cat._content_type(Location)
    live = cat._live_rows(Location).values("pk")
    seen = {pk}
    frontier = {pk}
    located_in = ["relationship.located_in"]
    for _ in range(MAX_PLACE_DEPTH):
        if not frontier:
            break
        children = (
            _assertions(located_in)
            .filter(
                content_type=ct,
                object_content_type=ct,
                object_object_id__in=frontier,
                object_id__in=live,
            )
            .values_list("object_id", flat=True)
        )
        frontier = set(children) - seen
        seen |= frontier
    return seen


def matching_records(
    param: str,
    pk: int,
    places: set[int],
    *,
    codes: tuple[str, ...] = (),
    without_confidence: tuple[str, ...] = (),
) -> dict[int, list[int]]:
    """``{content type id: record ids}`` linked to the chosen record.

    Read once for the whole request: every count and list then filters on ids,
    and a kind with no match costs no query at all. ``places`` is the chosen
    place's subtree. ``codes`` keeps only those predicates and
    ``without_confidence`` drops claims held that weakly; Explore uses neither.
    """
    theirs = cat._content_type(cat.KIND_BY_KEY[PARAMS[param]].model)
    targets = places if param == PLACE_PARAM else {pk}
    model = cat.KIND_BY_KEY[PARAMS[param]].model
    among = _props(codes) if codes else cat.properties_if_many(model, targets)
    out = _assertions(among).filter(
        object_content_type=theirs, object_object_id__in=targets
    )
    back = _assertions(among).filter(content_type=theirs, object_id__in=targets)
    if codes:
        out = out.filter(asserted_property__in=_props(codes))
        back = back.filter(asserted_property__in=_props(codes))
    if without_confidence:
        out = out.exclude(confidence__in=without_confidence)
        back = back.exclude(confidence__in=without_confidence)
    if param == PLACE_PARAM:
        out = out.filter(asserted_property__in=_props(AT_PLACE))
        back = back.filter(asserted_property__in=_props(HOLDS))
    found: dict[int, set[int]] = {}
    for rows, columns in (
        (out, ("content_type", "object_id")),
        (back, ("object_content_type", "object_object_id")),
    ):
        for ct, record in rows.values_list(*columns).iterator():
            found.setdefault(ct, set()).add(record)
    if param == PLACE_PARAM:
        # A place is not inside itself.
        found.get(theirs.pk, set()).discard(pk)
    return {ct: sorted(records) for ct, records in found.items() if records}


def filter_q(kind: cat.Kind, matches: dict[int, list[int]]) -> Q:
    """Rows of ``kind`` among ``matching_records``."""
    return Q(pk__in=matches.get(cat._content_type(kind.model).pk, []))


def facet_counts(
    results: dict[str, dict[str, set[int]]], chosen: dict[str, int]
) -> dict[str, list[dict]]:
    """``{param: [{id, name, count}]}``.

    ``results[param]`` holds, per kind key, the ids of the results with that
    parameter's own filter taken off: choosing a value replaces the one in use.
    ``chosen`` is the record each active filter names, so it is always listed.
    """
    kind_of = {cat._content_type(k.model).pk: k.key for k in cat.KINDS}
    cts = {p: cat._content_type(cat.KIND_BY_KEY[k].model).pk for p, k in PARAMS.items()}
    param_of = {ct: p for p, ct in cts.items()}
    place_ct = cts[PLACE_PARAM]
    found: dict[str, dict[int, set[tuple[str, int]]]] = {p: {} for p in PARAMS}
    inside: dict[int, set[int]] = {}

    def add(param: str, target: int, ct: int, pk: int) -> None:
        kind = kind_of.get(ct)
        if kind and pk in results[param].get(kind, ()):
            found[param].setdefault(target, set()).add((kind, pk))

    # This reads every relation there is, in no particular order.
    rows = (
        _assertions(cat.properties_in_use())
        .order_by()
        .filter(
            Q(content_type__in=cts.values()) | Q(object_content_type__in=cts.values())
        )
        .values_list(
            "content_type",
            "object_id",
            "object_content_type",
            "object_object_id",
            "asserted_property",
        )
    )
    for s_ct, s_pk, o_ct, o_pk, prop in rows.iterator():
        code = prop.split(".", 1)[1]
        # Deity, tradition and festival: any relation, whichever end.
        for target_ct, target, ct, pk in (
            (o_ct, o_pk, s_ct, s_pk),
            (s_ct, s_pk, o_ct, o_pk),
        ):
            param = param_of.get(target_ct)
            if param and param != PLACE_PARAM:
                add(param, target, ct, pk)
        if o_ct == place_ct and code in AT_PLACE:
            add(PLACE_PARAM, o_pk, s_ct, s_pk)
            if s_ct == place_ct and code == "located_in":
                inside.setdefault(o_pk, set()).add(s_pk)
        elif s_ct == place_ct and code in HOLDS:
            add(PLACE_PARAM, s_pk, o_ct, o_pk)

    found[PLACE_PARAM] = _with_places_inside(found[PLACE_PARAM], inside)

    out: dict[str, list[dict]] = {}
    for param, targets in found.items():
        pks = [pk for pk, members in targets.items() if members]
        if param in chosen:
            pks.append(chosen[param])
        if not pks:
            continue
        kind = cat.KIND_BY_KEY[PARAMS[param]]
        names = dict(cat.published(kind).filter(pk__in=pks).values_list("pk", "name"))
        ranked = sorted(
            names, key=lambda pk: (-len(targets.get(pk, ())), names[pk], pk)
        )
        keep = ranked[:FACET_LIMIT]
        if chosen.get(param) in names and chosen[param] not in keep:
            keep.append(chosen[param])
        qids = cat.qids_for(kind.model, keep)
        out[param] = [
            {
                "id": cat.public_id(kind, pk, qids.get(str(pk))),
                "name": names[pk],
                "count": len(targets.get(pk, ())),
            }
            for pk in keep
        ]
    return out


def _with_places_inside(
    direct: dict[int, set[tuple[str, int]]], inside: dict[int, set[int]]
) -> dict[int, set[tuple[str, int]]]:
    """Each place's records plus those of the published places inside it."""
    live = set(
        cat._live_rows(Location)
        .filter(pk__in=[pk for children in inside.values() for pk in children])
        .values_list("pk", flat=True)
    )
    out: dict[int, set[tuple[str, int]]] = {}
    for place in set(direct) | set(inside):
        seen = {place}
        frontier = [place]
        for _ in range(MAX_PLACE_DEPTH):
            frontier = [
                child
                for parent in frontier
                for child in inside.get(parent, ())
                if child in live and child not in seen and not seen.add(child)
            ]
            if not frontier:
                break
        members = set().union(*(direct.get(pk, set()) for pk in seen))
        out[place] = members - {("location", place)}
    return out
