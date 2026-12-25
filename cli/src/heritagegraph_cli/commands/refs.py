"""One record, many spellings of its address."""

from __future__ import annotations

import re
from dataclasses import dataclass

from ..core import errors

# Registry key -> collection, used when the live registry is not needed.
COLLECTIONS = {
    "person": "persons", "location": "locations", "event": "events", "tradition": "traditions",
    "source": "sources", "deity": "deities", "guthi": "guthis", "structure": "structures",
    "ritual": "rituals", "festival": "festivals", "production": "productions",
    "consecration": "consecrations", "enshrinement": "enshrinements",
    "transfer_of_custody": "transfers_of_custody", "iconography": "iconographic_objects",
    "monument": "monuments", "kumari_tenure": "kumari_tenures", "kumari_selection": "kumari_selections",
    "kumari_retirement": "kumari_retirements", "syncretism": "syncretic_relationships",
    "caste_group": "caste_groups", "calendar": "calendar_systems", "period": "historical_periods",
}  # fmt: skip
ALIASES = {collection: key for key, collection in COLLECTIONS.items()}


@dataclass(frozen=True)
class Ref:
    kind: str
    token: str

    @property
    def public(self) -> str:
        return f"hg-{self.kind}-{self.token}" if self.kind else self.token


def kind_of(value: str) -> str:
    key = value.strip().lower().replace("-", "_")
    key = ALIASES.get(key, key)
    if key not in COLLECTIONS:
        raise errors.usage(f"Unknown record type {value!r}.", hint="Types: " + ", ".join(sorted(COLLECTIONS)))
    return key


def parse(value: str) -> Ref:
    """``structure/72``, ``hg-structure-72``, a Wikidata id, an IRI or a page address."""
    text = value.strip().rstrip("/")
    if re.fullmatch(r"Q\d+", text):
        return Ref("", text)
    match = re.fullmatch(r"hg-([a-z_]+)-([A-Za-z0-9._]+)", text)
    if match:
        return Ref(kind_of(match.group(1)), match.group(2))
    parts = text.split("?")[0].split("/")
    if len(parts) >= 2:
        token, kind = parts[-1], parts[-2]
        if kind == "heritage":
            return parse(token)
        if kind == "view" and len(parts) >= 3:
            kind = parts[-3]
        if re.fullmatch(r"[A-Za-z0-9._-]{1,64}", token) and token not in (".", ".."):
            return Ref(kind_of(kind), token)
    raise errors.usage(f"Not a record reference: {value!r}.", hint="Use structure/72, hg-structure-72 or its address.")
