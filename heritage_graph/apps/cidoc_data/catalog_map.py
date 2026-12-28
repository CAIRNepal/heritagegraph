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


def parse_bbox(text: str) -> tuple[float, float, float, float] | None:
    """``"west,south,east,north"`` in degrees, or ``None`` when it is not that."""
    try:
        west, south, east, north = (float(part) for part in text.split(","))
    except ValueError:
        return None
    if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
        return None
    return west, south, east, north


def _points(kind: cat.Kind, qs) -> tuple[list[tuple[float, float, str, int, str]], int]:
    """``(lat, lng, kind key, pk, name)`` for the rows that can be placed, and the
    number that cannot.
    """
    fields = {f.name for f in kind.model._meta.concrete_fields}
    if "point" not in fields:
        return [], qs.count()
    out, left = [], 0
    for pk, name, point, labels in qs.values_list(
        "pk", "name", "point", "care_labels"
    ).iterator():
        lat, lng = cat.stored_point(point)
        if labels or lat is None or not (-90 <= lat <= 90 and -180 <= lng <= 180):
            left += 1
            continue
        out.append((lat, lng, kind.key, pk, name))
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


def _groups(points: list, west: float, south: float, cell: float) -> list[list]:
    """The points in grid cells, neighbouring cells joined when their markers
    would sit on top of each other.
    """
    grid: dict[tuple[int, int], list] = {}
    for p in points:
        key = (
            min(math.floor((p[1] - west) / cell), CELLS - 1),
            min(math.floor((p[0] - south) / cell), CELLS - 1),
        )
        grid.setdefault(key, []).append(p)
    # A degree of longitude is shorter on the ground, and on the map, than one
    # of latitude.
    squeeze = math.cos(math.radians(south))
    groups: list[tuple[float, float, list]] = []
    for _key, members in sorted(grid.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        lat = sum(p[0] for p in members) / len(members)
        lng = sum(p[1] for p in members) / len(members)
        for other_lat, other_lng, other in groups:
            if math.hypot((lng - other_lng) * squeeze, lat - other_lat) < cell * 0.75:
                other += members
                break
        else:
            groups.append((lat, lng, members))
    return [members for _lat, _lng, members in groups]


def map_for(querysets, bbox: tuple[float, float, float, float] | None) -> dict:
    """The clusters for ``[(kind, queryset)]``, within ``bbox`` when given."""
    points: list = []
    not_mapped = 0
    for kind, qs in querysets:
        found, left = _points(kind, qs)
        points += found
        not_mapped += left
    shown = points
    if bbox:
        west, south, east, north = bbox
        shown = [p for p in points if west <= p[1] <= east and south <= p[0] <= north]

    clusters: list[dict] = []
    extent = list(bbox) if bbox else _extent(points) if points else None
    if shown:
        west, south, east, north = extent
        cell = max(east - west, north - south, MIN_SPAN) / CELLS
        named: dict[str, list[int]] = {}
        for members in _groups(shown, west, south, cell):
            box = _extent(members)
            small = max(box[2] - box[0], box[3] - box[1]) < MIN_SPAN
            cluster = {
                "lat": round(sum(p[0] for p in members) / len(members), 6),
                "lng": round(sum(p[1] for p in members) / len(members), 6),
                "count": len(members),
                "bbox": "" if len(members) == 1 or small else _area(box),
            }
            if not cluster["bbox"]:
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
                for _lat, _lng, key, pk, name in cluster["records"]
            ]
        # North to south, then west to east: the order a keyboard walks them.
        clusters.sort(key=lambda c: (-c["lat"], c["lng"]))

    return {
        "bbox": extent,
        "clusters": clusters,
        "mapped": len(points),
        "not_mapped": not_mapped,
    }
