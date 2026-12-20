"""Pages the assistant may send a visitor to.

The model names a ``route_id``; the server maps it to a path. The model never
writes a URL, so an injected prompt or a poisoned record cannot make the widget
offer an external link. An ID that is not listed here is dropped.
"""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Route:
    route_id: str
    path: str
    label: str
    # Parameters the path was built from, as (name, value) pairs.
    params: tuple[tuple[str, str], ...] = ()


_ROUTES: tuple[Route, ...] = (
    Route("home", "/", "Home"),
    Route("about", "/about", "About HeritageGraph"),
    Route("graph", "/graphview", "Graph view"),
    Route("contribute", "/contribute", "Contribute"),
    Route("knowledge.entity", "/knowledge/entity", "Cultural entities"),
    Route("knowledge.monument", "/knowledge/monument", "Monuments"),
    Route("knowledge.festival", "/knowledge/festival", "Festivals"),
    Route("knowledge.person", "/knowledge/person", "People"),
    Route("knowledge.location", "/knowledge/location", "Locations"),
    Route("knowledge.event", "/knowledge/event", "Events"),
    Route("knowledge.tradition", "/knowledge/tradition", "Traditions"),
    Route("knowledge.source", "/knowledge/source", "Sources"),
)

ROUTES_BY_ID: dict[str, Route] = {r.route_id: r for r in _ROUTES}


def resolve_route(route_id: str | None) -> Route | None:
    """The registered route for *route_id*, or None for anything else."""
    if not route_id or not isinstance(route_id, str):
        return None
    return ROUTES_BY_ID.get(route_id.strip().lower())


# A public record reference: a Wikidata item or a local ``hg-<kind>-<pk>`` id,
# the same forms the catalog accepts (``public_catalog.LOCAL_REF_RE``).
# \Z, not $: "$" would also accept a trailing newline.
RECORD_REF_RE = re.compile(r"^(?:Q[1-9][0-9]{0,11}|hg-[a-z]+-[0-9]{1,12})\Z")
_LOCAL_REF_RE = re.compile(r"^hg-([a-z]+)-([0-9]{1,12})\Z")

# Record kinds the curator app has a /records/<segment>/<pk> page for. Its record
# page is keyed by graph resource, not by public reference, so only a local
# reference of one of these kinds can be turned into a link there.
_DASHBOARD_SEGMENTS = frozenset(
    {"monument", "festival", "deity", "person", "guthi", "ritual"}
)

SURFACES = ("public", "dashboard")


def record_route(ref: object, label: str, surface: str | None) -> Route | None:
    """A link to one record, or None when this surface has no page for it.

    The caller must already know *ref* is real (it came from retrieval); this
    only checks the shape and builds the path, so no text of the model's ever
    reaches a URL. A missing or unknown *surface* gives no link.
    """
    if not isinstance(ref, str) or not RECORD_REF_RE.match(ref):
        return None
    name = (label or "").strip()[:120] or "this record"
    params = (("ref", ref),)
    if surface == "public":
        return Route("record", f"/heritage/{ref}", name, params)
    if surface == "dashboard":
        local = _LOCAL_REF_RE.match(ref)
        if local and local.group(1) in _DASHBOARD_SEGMENTS:
            return Route(
                "record", f"/records/{local.group(1)}/{local.group(2)}", name, params
            )
    return None


def route_menu() -> str:
    """The route list shown to the model, one line per route."""
    lines = [f"- {r.route_id}: {r.label}" for r in _ROUTES]
    lines.append(
        "- record:<ref>: one record named in the graph excerpts, written with the "
        "ref shown beside it, for example `record:Q123`"
    )
    return "\n".join(lines)
