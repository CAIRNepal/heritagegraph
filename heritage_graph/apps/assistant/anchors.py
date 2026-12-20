"""Page elements the assistant may point at (spec 008, phase 3).

The model never sees a CSS selector. It can only name an ID from this registry,
and the page marks the matching element with ``data-hg-anchor="<id>"``. An ID
that is not listed here is never sent to a client, and a client ignores an
anchor its page does not carry. ``test_anchors`` checks that the registry and
the landing site's record page agree.

Anchors are per surface, because the surfaces have different pages: only the
public landing site's record page carries them today.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Anchor:
    anchor_id: str
    label: str
    surfaces: tuple[str, ...]


_PUBLIC = ("public",)

_ANCHORS: tuple[Anchor, ...] = (
    Anchor("record-title", "The record", _PUBLIC),
    Anchor("record-overview", "Overview", _PUBLIC),
    Anchor("record-where", "Where it is", _PUBLIC),
    Anchor("record-provenance", "Timeline", _PUBLIC),
    Anchor("record-gallery", "Gallery", _PUBLIC),
    Anchor("record-people", "People connected", _PUBLIC),
    Anchor("record-history", "History and significance", _PUBLIC),
    Anchor("record-catalogue", "Catalogue record", _PUBLIC),
    Anchor("record-sources", "Sources and provenance", _PUBLIC),
)

ANCHORS_BY_ID: dict[str, Anchor] = {a.anchor_id: a for a in _ANCHORS}


def resolve_anchor(anchor_id: object, surface: str | None = None) -> Anchor | None:
    """The registered anchor, or None; with *surface*, only one that surface carries."""
    if not anchor_id or not isinstance(anchor_id, str):
        return None
    anchor = ANCHORS_BY_ID.get(anchor_id.strip().lower())
    if anchor is None or (surface is not None and surface not in anchor.surfaces):
        return None
    return anchor
