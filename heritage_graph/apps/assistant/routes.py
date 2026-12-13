"""Pages the assistant may send a visitor to.

The model names a ``route_id``; the server maps it to a path. The model never
writes a URL, so an injected prompt or a poisoned record cannot make the widget
offer an external link. An ID that is not listed here is dropped.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Route:
    route_id: str
    path: str
    label: str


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


def route_menu() -> str:
    """The route list shown to the model, one line per route."""
    return "\n".join(f"- {r.route_id}: {r.label}" for r in _ROUTES)
