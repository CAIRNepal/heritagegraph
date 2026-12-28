"""Match many names against published records at once, with reasons.

Built on the search service, so the publication gate applies to every candidate.
"""

from __future__ import annotations

import math
from difflib import SequenceMatcher

from apps.cidoc_data import public_catalog as cat

from . import services
from .normalize import clean_query, normalize

MAX_NAMES = 100
MAX_CANDIDATES = 5


def _distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def _candidates(name: str, kind: str, limit: int):
    """``(kind_key, object_id)`` pairs: name suggestions first, then full search."""
    seen: dict[tuple[str, str], str] = {}
    for match in services.suggest_matches(name, limit=services.SUGGEST_MAX_LIMIT):
        if not kind or match.kind == kind:
            seen.setdefault((match.kind, str(match.object_id)), match.label)
    result = services.search(name, kind=kind, page_size=limit * 2, channel="api", log=False)
    for hit in result.hits:
        found = cat.resolve(hit.ref)
        if found:
            k, obj = found
            seen.setdefault((k.key, str(obj.pk)), hit.matched_label or hit.title)
    return seen


def _score(query: dict, kind, obj, label: str) -> tuple[float, list[str]]:
    wanted = normalize(query["name"])
    names = [normalize(n) for n in (obj.name, label, *cat.labels_of(obj).values()) if n]
    similarity = max((SequenceMatcher(None, wanted, n).ratio() for n in names), default=0.0)
    reasons = ["same name" if similarity == 1 else f"name {round(similarity * 100)}% similar"]
    score = similarity * 0.8
    if query.get("kind"):
        score += 0.05
        reasons.append("same type")
    place = normalize(query.get("place", ""))
    here = normalize(str(getattr(obj, kind.location_field, "") or "")) if kind.location_field else ""
    if place and here:
        if place in here or here in place:
            score += 0.1
            reasons.append("same place")
        else:
            score -= 0.05
            reasons.append(f"different place ({getattr(obj, kind.location_field)})")
    point = cat.coordinates(obj)
    if point and query.get("lat") is not None and query.get("lon") is not None:
        km = _distance_km((query["lat"], query["lon"]), (point["lat"], point["lng"]))
        if km <= 0.1:
            score += 0.15
        elif km <= 1:
            score += 0.05
        else:
            score -= 0.25
        reasons.append(f"{round(km * 1000)} m away" if km < 1 else f"{km:.1f} km away")
    return round(max(0.0, min(score, 1.0)), 3), reasons


def match(queries: list[dict], *, limit: int = MAX_CANDIDATES) -> list[dict]:
    out = []
    for query in queries:
        name = clean_query(query.get("name", ""))
        kind = query.get("kind", "")
        found = []
        if len(normalize(name)) >= services.SUGGEST_MIN_CHARS:
            for (kind_key, object_id), label in _candidates(name, kind, limit).items():
                k = cat.KIND_BY_KEY[kind_key]
                obj = cat.published(k).filter(pk=object_id).first()
                if obj is None:
                    continue
                score, reasons = _score(query, k, obj, label)
                if score >= 0.4:
                    found.append(
                        {
                            "ref": f"hg-{kind_key}-{obj.pk}",
                            "kind": kind_key,
                            "name": obj.name,
                            "url": f"/knowledge/{kind_key}/{obj.pk}",
                            "score": score,
                            "reasons": reasons,
                        }
                    )
        found.sort(key=lambda c: (-c["score"], c["ref"]))
        out.append({"query": query, "candidates": found[:limit]})
    return out
