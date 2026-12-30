"""Reaching every record of the public catalog, however long the list.

Numbered pages stop at a window, because merging kinds reads every row up to
the page asked for. Past it, two reads stay cheap: a list of one kind is cut by
the database, and a cursor continues each kind from the last row it gave.
"""

from __future__ import annotations

import base64
import binascii
import json

from apps.cidoc_data import public_catalog as cat
from apps.heritage_data.throttles import AnonOrTrustedServerRateThrottle
from django.db.models import Q
from django.views.decorators.cache import cache_control
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

MAX_IDS = 5000


class BadCursor(ValueError):
    pass


def _decode(cursor: str) -> dict[str, list]:
    if cursor in ("", "*"):
        return {}
    try:
        found = json.loads(base64.urlsafe_b64decode(cursor.encode("ascii")))
        for symbol, name, pk in found.values():
            if not (symbol in (0, 1) and isinstance(name, str) and isinstance(pk, int)):
                raise BadCursor
    except (ValueError, TypeError, AttributeError, binascii.Error) as exc:
        raise BadCursor from exc
    return found


def _encode(positions: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(positions).encode()).decode("ascii")


def page_after(kinds, queryset, order, name_key, cursor: str, size: int):
    """``(rows, next_cursor)``: the ``size`` records after ``cursor``, by name.

    Each kind is read in the database's own order and only the choice between
    their next rows is made here, so no row is skipped or given twice whatever
    the database's collation says. Raises ``BadCursor``.
    """
    positions = _decode(cursor)
    heads: dict = {}
    for kind in kinds:
        qs = order(queryset(kind), "name")
        if kind.key in positions:
            symbol, name, pk = positions[kind.key]
            qs = qs.filter(
                Q(_symbol_first__gt=symbol)
                | Q(_symbol_first=symbol, name__gt=name)
                | Q(_symbol_first=symbol, name=name, pk__gt=pk)
            )
        found = list(qs[: size + 1])
        if found:
            heads[kind] = found
    chosen: list[tuple] = []
    taken = dict.fromkeys(heads, 0)
    while len(chosen) < size:
        waiting = [k for k in heads if taken[k] < len(heads[k])]
        if not waiting:
            break
        kind = min(waiting, key=lambda k: (name_key(heads[k][taken[k]].name), k.key))
        obj = heads[kind][taken[kind]]
        taken[kind] += 1
        chosen.append((kind, obj))
        positions[kind.key] = [obj._symbol_first, obj.name, obj.pk]
    cards = {}
    for kind in heads:
        objs = [o for k, o in chosen if k is kind]
        cards.update(
            {(kind.key, o.pk): row for o, row in zip(objs, cat.cards(kind, objs))}
        )
    more = any(taken[k] < len(heads[k]) for k in heads)
    return [cards[(k.key, o.pk)] for k, o in chosen], _encode(
        positions
    ) if more else None


@extend_schema(
    operation_id="public_record_ids",
    summary="The ids of every public record, for sitemaps",
    parameters=[
        OpenApiParameter("category", str, description="One category; omit for all."),
        OpenApiParameter(
            "cursor", str, description="next_cursor of the previous answer."
        ),
        OpenApiParameter("limit", int, description=f"Default and maximum {MAX_IDS}."),
    ],
)
@api_view(["GET"])
@permission_classes([AllowAny])
@throttle_classes([AnonOrTrustedServerRateThrottle, UserRateThrottle])
@cache_control(public=True, max_age=300, stale_while_revalidate=3600)
def public_record_ids(request):
    category = (request.GET.get("category") or "").strip()
    if category and category not in cat.CATEGORIES:
        return Response({"error": f"Unknown category '{category}'."}, status=400)
    kinds = [k for k in cat.KINDS if not category or k.category == category]
    try:
        limit = min(max(1, int(request.GET.get("limit") or MAX_IDS)), MAX_IDS)
        start, after = 0, 0
        if cursor := request.GET.get("cursor"):
            key, _, number = cursor.partition(":")
            start = [k.key for k in kinds].index(key)
            after = int(number)
    except ValueError:
        return Response({"error": "Invalid limit or cursor."}, status=400)
    ids: list[dict[str, str]] = []
    next_cursor = None
    for kind in kinds[start:]:
        room = limit - len(ids)
        pks = list(
            cat.published(kind)
            .filter(pk__gt=after)
            .order_by("pk")
            .values_list("pk", flat=True)[: room + 1]
        )
        after = 0
        more = len(pks) > room
        pks = pks[:room]
        qids = cat.qids_for(kind.model, pks)
        ids += [
            {
                "id": cat.public_id(kind, pk, qids.get(str(pk))),
                "category": kind.category,
            }
            for pk in pks
        ]
        if more:
            next_cursor = f"{kind.key}:{pks[-1] if pks else 0}"
            break
    return Response({"ids": ids, "next_cursor": next_cursor})
