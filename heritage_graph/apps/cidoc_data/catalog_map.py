"""Map points of the public catalog, clustered so a response stays small.

Only a record's own coordinates are used. A record that carries care labels is
never placed: its labels may restrict where it is. It is counted with the
records that have no coordinates, so the two cannot be told apart.
"""

from __future__ import annotations

import math

from apps.cidoc_data import public_catalog as cat

#: Grid cells across and down the area shown: at most this many squared markers.
CELLS = 10
#: An area narrower than this (in degrees, about 100 m) cannot be opened further.
MIN_SPAN = 0.001
#: Records named under one marker that cannot be opened further.
MAX_LISTED = 20

# How the landing site draws the map (``lib/map-frame.ts``): the frame's shape,
# the room left around the area, and the smallest area framed, whole or narrowed.
FRAME_ASPECT = 800 / 600
FRAME_PAD = 1.25
FRAME_MIN_SPAN = 0.01
FRAME_MIN_SPAN_NARROWED = 0.002
#: A marker's width as a share of the map's: 44 px on the narrowest phone (320 px).
MARKER_SHARE = 44 / 320


def parse_bbox(text: str) -> tuple[float, float, float, float] | None:
    """``"west,south,east,north"`` in degrees, or ``None`` when it is not that."""
    try:
        west, south, east, north = (float(part) for part in text.split(","))
    except ValueError:
        return None
    if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
        return None
    return west, south, east, north


def _points(kind: cat.Kind, qs) -> tuple[list[tuple], int]:
    """``(lat, lng, kind key, pk, name, country)`` for the rows that can be placed,
    and the number that cannot.
    """
    fields = {f.name for f in kind.model._meta.concrete_fields}
    if "point" not in fields:
        return [], qs.count()
    out, left = [], 0
    for pk, name, point, labels, country in qs.values_list(
        "pk", "name", "point", "care_labels", "country"
    ).iterator():
        lat, lng = cat.stored_point(point)
        if labels or lat is None or not (-90 <= lat <= 90 and -180 <= lng <= 180):
            left += 1
            continue
        out.append((lat, lng, kind.key, pk, name, country))
    return out, left


def _extent(points) -> list[float]:
    lats = [p[0] for p in points]
    lngs = [p[1] for p in points]
    return [min(lngs), min(lats), max(lngs), max(lats)]


def _area(box: list[float]) -> str:
    """A ``bbox`` value that opens ``box`` with a little room around it."""
    west, south, east, north = box
    pad = max(east - west, north - south, MIN_SPAN) * 0.1
    return ",".join(
        f"{v:.6f}" for v in (west - pad, south - pad, east + pad, north + pad)
    )


def frame_of(
    west: float, south: float, east: float, north: float, *, narrowed: bool
) -> tuple[float, float]:
    """``(squeeze, width)`` of the frame drawn around an area: how much shorter a
    degree of longitude is than one of latitude, and the frame's width in
    degrees of latitude.
    """
    smallest = FRAME_MIN_SPAN_NARROWED if narrowed else FRAME_MIN_SPAN
    squeeze = math.cos(math.radians((south + north) / 2))
    across = max(east - west, smallest) * squeeze * FRAME_PAD
    down = max(north - south, smallest) * FRAME_PAD
    return squeeze, max(across, down * FRAME_ASPECT)


def _centre(members: list) -> tuple[float, float]:
    return (
        sum(p[0] for p in members) / len(members),
        sum(p[1] for p in members) / len(members),
    )


def _groups(points: list, area: list[float], *, narrowed: bool) -> list[list]:
    """The points in grid cells, cells joined until no two markers overlap."""
    west, south, east, north = area
    cell = max(east - west, north - south, MIN_SPAN) / CELLS
    grid: dict[tuple[int, int], list] = {}
    for p in points:
        key = (
            min(math.floor((p[1] - west) / cell), CELLS - 1),
            min(math.floor((p[0] - south) / cell), CELLS - 1),
        )
        grid.setdefault(key, []).append(p)
    squeeze, width = frame_of(west, south, east, north, narrowed=narrowed)
    apart = width * MARKER_SHARE
    groups = [members for _key, members in sorted(grid.items())]
    while True:
        kept: list[tuple[float, float, list]] = []
        for members in sorted(groups, key=len, reverse=True):
            lat, lng = _centre(members)
            for n, (other_lat, other_lng, other) in enumerate(kept):
                if math.hypot((lng - other_lng) * squeeze, lat - other_lat) < apart:
                    joined = other + members
                    kept[n] = (*_centre(joined), joined)
                    break
            else:
                kept.append((lat, lng, members))
        if len(kept) == len(groups):
            return groups
        groups = [members for _lat, _lng, members in kept]


def points_for(querysets) -> tuple[list[tuple], int]:
    """Every placeable point of ``[(kind, queryset)]``, and the number left off."""
    points: list = []
    not_mapped = 0
    for kind, qs in querysets:
        found, left = _points(kind, qs)
        points += found
        not_mapped += left
    return points, not_mapped


def _countries(points: list) -> list[dict]:
    """The countries with points, most first, each with the area that opens it."""
    by_code: dict[str, list] = {}
    for p in points:
        if p[5]:
            by_code.setdefault(p[5], []).append(p)
    return [
        {"code": code, "mapped": len(found), "bbox": _area(_extent(found))}
        for code, found in sorted(by_code.items(), key=lambda kv: (-len(kv[1]), kv[0]))
    ]


def map_for(
    points: list, not_mapped: int, bbox: tuple[float, float, float, float] | None
) -> dict:
    """The clusters of ``points_for``, within ``bbox`` when given."""
    shown = points
    if bbox:
        west, south, east, north = bbox
        shown = [p for p in points if west <= p[1] <= east and south <= p[0] <= north]

    clusters: list[dict] = []
    extent = list(bbox) if bbox else _extent(points) if points else None
    if shown:
        named: dict[str, list[int]] = {}
        for members in _groups(shown, extent, narrowed=bool(bbox)):
            box = _extent(members)
            area = _area(box)
            # It opens only if opening it would show more than one marker.
            opens = (
                len(members) > 1
                and max(box[2] - box[0], box[3] - box[1]) >= MIN_SPAN
                and len(_groups(members, list(parse_bbox(area)), narrowed=True)) > 1
            )
            lat, lng = _centre(members)
            cluster = {
                "lat": round(lat, 6),
                "lng": round(lng, 6),
                "count": len(members),
                "bbox": area if opens else "",
            }
            if not opens:
                listed = sorted(members, key=lambda p: (p[4], p[3]))[:MAX_LISTED]
                cluster["records"] = listed
                for p in listed:
                    named.setdefault(p[2], []).append(p[3])
            clusters.append(cluster)
        qids = {
            key: cat.qids_for(cat.KIND_BY_KEY[key].model, pks)
            for key, pks in named.items()
        }
        for cluster in clusters:
            if "records" not in cluster:
                continue
            cluster["records"] = [
                {
                    "id": cat.public_id(
                        cat.KIND_BY_KEY[key], pk, qids[key].get(str(pk))
                    ),
                    "name": name,
                    "category": cat.KIND_BY_KEY[key].category,
                }
                for _lat, _lng, key, pk, name, _country in cluster["records"]
            ]
        # North to south, then west to east: the order a keyboard walks them.
        clusters.sort(key=lambda c: (-c["lat"], c["lng"]))

    return {
        "bbox": extent,
        # The whole of the points, for a link that leaves one country's view.
        "extent": _area(_extent(points)) if points else "",
        "countries": _countries(points),
        "clusters": clusters,
        "mapped": len(points),
        "not_mapped": not_mapped,
    }
