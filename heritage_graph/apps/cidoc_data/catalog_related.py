""" "Related because": other records sharing a deity, tradition, festival or place.

Only published records and accepted claims count, so a hidden record can
neither be named nor move the ranking. A record already linked to the one being
read is left to its Connections list.
"""

from __future__ import annotations

import math
from typing import Any

from apps.cidoc_data import catalog_relations as rel
from apps.cidoc_data import public_catalog as cat
from apps.cidoc_data.models import Location

#: Records offered, things considered as shared, and reasons given per record.
LIMIT = 6
MAX_SHARED = 12
MAX_REASONS = 3
#: The order shared things are considered in: the most telling first.
PARAMS = ("deity", "festival", "within", "tradition")
#: Kinds that are what records have in common, never offered as records sharing.
NEVER_OFFERED = frozenset({"tradition", "location"})


def _is_broad(pk: int) -> bool:
    """A country or province: a place with places inside, at most one step from
    the top. Sharing one says nothing about two records.
    """
    ct = cat._content_type(Location)
    claims = rel._assertions().filter(
        content_type=ct,
        object_content_type=ct,
        asserted_property="relationship.located_in",
    )
    live = cat._live_rows(Location).values("pk")
    if not claims.filter(object_object_id=pk, object_id__in=live).exists():
        return False
    parents = claims.filter(object_id=pk, object_object_id__in=live).values(
        "object_object_id"
    )
    return not claims.filter(object_id__in=parents, object_object_id__in=live).exists()


def _shared(kind: cat.Kind, links: list) -> list[tuple[str, cat.Kind, int]]:
    """``(filter parameter, kind, id)`` of what this record could share."""
    found: dict[tuple[str, int], tuple[str, cat.Kind, int]] = {}
    for param in PARAMS:
        theirs = cat.KIND_BY_KEY[rel.PARAMS[param]]
        for link in links:
            if link.model is not theirs.model:
                continue
            if param == rel.PLACE_PARAM:
                # Where the record is, not what stands in it.
                codes = rel.AT_PLACE if link.direction == "out" else rel.HOLDS
                if link.predicate not in codes or _is_broad(link.pk):
                    continue
            found.setdefault((theirs.key, link.pk), (param, theirs, link.pk))
            if len(found) == MAX_SHARED:
                return list(found.values())
    return list(found.values())


def related_records(kind: cat.Kind, obj: Any) -> list[dict[str, Any]]:
    """The records sharing most with ``obj``, each with what it shares.

    A query or two per shared thing and per kind of record, however many match.
    """
    links = cat.relation_links(kind, obj)
    shared = _shared(kind, links)
    if not shared:
        return []
    kind_of = {
        cat._content_type(k.model).pk: k
        for k in cat.KINDS
        if k.key not in NEVER_OFFERED
    }
    connected = {(link.model, link.pk) for link in links} | {(kind.model, obj.pk)}
    members: list[set[tuple[int, int]]] = []
    wanted: dict[int, set[int]] = {}
    for param, _theirs, pk in shared:
        matches = rel.matching_records(param, pk, {pk})
        found = {
            (ct, record)
            for ct, records in matches.items()
            if ct in kind_of
            for record in records
            if (kind_of[ct].model, record) not in connected
        }
        members.append(found)
        for ct, record in found:
            wanted.setdefault(ct, set()).add(record)
    live = {
        (ct, record)
        for ct, records in wanted.items()
        for record in cat.published(kind_of[ct])
        .filter(pk__in=records)
        .values_list("pk", flat=True)
    }

    scores: dict[tuple[int, int], list[tuple[float, int]]] = {}
    for index, found in enumerate(members):
        found &= live
        # The fewer records share a thing, the more sharing it says.
        weight = 1 / math.log2(2 + len(found))
        for member in found:
            scores.setdefault(member, []).append((weight, index))
    best = sorted(
        scores,
        key=lambda m: (-len(scores[m]), -sum(w for w, _ in scores[m]), m),
    )[:LIMIT]
    if not best:
        return []

    cards: dict[tuple[int, int], dict[str, Any]] = {}
    for ct in {ct for ct, _ in best}:
        objs = list(
            cat.published(kind_of[ct]).filter(pk__in=[p for c, p in best if c == ct])
        )
        for row, card in zip(objs, cat.cards(kind_of[ct], objs)):
            cards[(ct, row.pk)] = card

    named: dict[int, dict[str, str]] = {}
    used = {index for m in best for _, index in scores[m]}
    for index in sorted(used):
        _param, theirs, pk = shared[index]
        name = cat.published(theirs).filter(pk=pk).values_list("name", flat=True)
        first = name.first()
        if first is None:
            continue
        qid = cat.qids_for(theirs.model, [pk]).get(str(pk))
        named[index] = {
            "kind": theirs.key,
            "id": cat.public_id(theirs, pk, qid),
            "name": first,
        }
    out = []
    for member in best:
        because = [
            named[index]
            for _, index in sorted(scores[member], key=lambda s: (-s[0], s[1]))
            if index in named
        ][:MAX_REASONS]
        if member in cards and because:
            out.append({**cards[member], "because": because})
    return out
