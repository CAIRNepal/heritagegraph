"""What a search backend does, and the helpers both backends share."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Match:
    kind: str
    object_id: str
    label: str  # the name that matched, as displayed
    is_primary: bool
    bucket: int  # 0 exact, 1 prefix, 2 word prefix, 3 fuzzy or substring


def bucket_of(normalized: str, q: str) -> int:
    if normalized == q:
        return 0
    if normalized.startswith(q):
        return 1
    if (" " + q) in normalized:
        return 2
    return 3


def collapse(rows, limit: int) -> list[Match]:
    """One match per record, keeping the best-ranked name for each."""
    seen: set[tuple[str, str]] = set()
    out: list[Match] = []
    for m in rows:
        key = (m.kind, m.object_id)
        if key in seen:
            continue
        seen.add(key)
        out.append(m)
        if len(out) >= limit:
            break
    return out


class Backend(Protocol):
    def suggest(self, q: str, kinds: tuple[str, ...], limit: int) -> list[Match]: ...

    def match(self, qs, q: str):
        """Documents of ``qs`` that match the normalised query ``q``."""

    def ranked(self, qs, q: str, offset: int, limit: int) -> list[tuple]:
        """``(document, score)`` for a window of ``match(qs, q)``, best first."""
