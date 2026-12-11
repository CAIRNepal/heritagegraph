"""Backend for SQLite (development and the default CI job).

It follows the same contract as the PostgreSQL backend with simpler tools:
substring matching in SQL and ``difflib`` for typos. Typo ranking differs from
PostgreSQL; everything else is meant to behave the same.
"""

from __future__ import annotations

import difflib
import re

from django.db.models import Q

from ..models import SearchDocument, SearchSuggestion
from .base import Match, bucket_of, collapse

FUZZY_POOL = 3000
FUZZY_CUTOFF = 0.74
_PHRASE = re.compile(r'"([^"]+)"')


def parse(q: str) -> tuple[list[str], list[str], list[str]]:
    """``(terms, phrases, excluded)`` from websearch-style input."""
    phrases = [p.strip() for p in _PHRASE.findall(q) if p.strip()]
    rest = _PHRASE.sub(" ", q)
    terms, excluded = [], []
    for word in rest.split():
        if word == "or":
            continue
        if word.startswith("-") and len(word) > 1:
            excluded.append(word[1:])
        else:
            terms.append(word)
    return terms, phrases, excluded


def _any_field(text: str) -> Q:
    return (
        Q(title_norm__contains=text)
        | Q(aliases_norm__contains=text)
        | Q(place_norm__contains=text)
        | Q(body_norm__contains=text)
    )


class FallbackBackend:
    name = "fallback"

    def suggest(self, q: str, kinds: tuple[str, ...], limit: int) -> list[Match]:
        qs = SearchSuggestion.objects.all()
        if kinds:
            qs = qs.filter(kind__in=kinds)
        direct = list(
            qs.filter(Q(normalized__startswith=q) | Q(normalized__contains=q))[
                : limit * 20
            ]
        )
        rows = direct
        if len(direct) < limit and len(q) >= 3:
            pool = list(qs.values_list("normalized", flat=True).distinct()[:FUZZY_POOL])
            close = set(
                difflib.get_close_matches(q, pool, n=limit * 3, cutoff=FUZZY_CUTOFF)
            )
            if close:
                have = {r.pk for r in direct}
                rows = direct + [
                    r for r in qs.filter(normalized__in=close) if r.pk not in have
                ]
        rows.sort(
            key=lambda r: (
                bucket_of(r.normalized, q),
                -r.weight,
                not r.is_primary,
                len(r.normalized),
                r.label,
            )
        )
        return collapse(
            (
                Match(
                    r.kind,
                    r.object_id,
                    r.label,
                    r.is_primary,
                    bucket_of(r.normalized, q),
                )
                for r in rows
            ),
            limit,
        )

    def match(self, qs, q: str):
        terms, phrases, excluded = parse(q)
        positive = [*terms, *phrases]
        if not positive:
            return qs.none()
        cond = Q()
        for text in positive:
            cond &= _any_field(text)
        for text in excluded:
            cond &= ~_any_field(text)
        hits = qs.filter(cond)
        if hits.exists() or not terms:
            return hits
        return self._fuzzy(qs, " ".join(terms))

    def _fuzzy(self, qs, plain: str):
        pool = list(qs.values_list("pk", "title_norm", "aliases_norm")[:FUZZY_POOL])
        ids = []
        for pk, title, aliases in pool:
            candidates = [title, *aliases.split(" ")] if aliases else [title]
            if any(
                difflib.SequenceMatcher(None, plain, c).ratio() >= FUZZY_CUTOFF
                or any(
                    difflib.SequenceMatcher(None, plain, w).ratio() >= FUZZY_CUTOFF
                    for w in c.split(" ")
                )
                for c in candidates
            ):
                ids.append(pk)
        return qs.filter(pk__in=ids)

    @staticmethod
    def _score(doc: SearchDocument, q: str) -> float:
        terms, phrases, _ = parse(q)
        plain = " ".join([*terms, *phrases])
        if doc.title_norm == plain:
            return 4.0
        if doc.title_norm.startswith(plain):
            return 3.0
        if plain and plain in doc.title_norm:
            return 2.5
        if plain and plain in doc.aliases_norm:
            return 2.0
        words = [*terms, *phrases]
        if words and all(w in f"{doc.title_norm} {doc.aliases_norm}" for w in words):
            return 1.5
        if words and all(w in doc.place_norm for w in words):
            return 1.0
        if words and any(w in doc.body_norm for w in words):
            return 0.5
        # reached through the fuzzy path: closeness to the title
        return difflib.SequenceMatcher(None, plain, doc.title_norm).ratio()

    def ranked(self, qs, q: str, offset: int, limit: int) -> list[tuple]:
        docs = list(self.match(qs, q)[:1000])
        scored = sorted(
            ((d, self._score(d, q)) for d in docs),
            key=lambda ds: (-ds[1], ds[0].title_norm, str(ds[0].pk)),
        )
        return scored[offset : offset + limit]
