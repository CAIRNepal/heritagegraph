"""PostgreSQL backend: pg_trgm for typos, weighted full-text for ranking.

Names are normalised in Python before they are stored, so no ``unaccent``
extension is needed and the same function normalises the query.
"""

from __future__ import annotations

from django.db.models import Case, F, FloatField, IntegerField, Q, Value, When
from django.db.models.functions import Coalesce

from ..lookups import Similarity
from ..models import SearchSuggestion
from .base import Match, collapse

FETCH_FACTOR = 8
TRIGRAM_WEIGHT = 0.6


def _plain(q: str) -> str:
    """The query without websearch operators, for trigram comparison."""
    words = [
        w for w in q.replace('"', " ").split() if not w.startswith("-") and w != "or"
    ]
    return " ".join(words)


class PostgresBackend:
    name = "postgresql"

    def suggest(self, q: str, kinds: tuple[str, ...], limit: int) -> list[Match]:
        qs = SearchSuggestion.objects.all()
        if kinds:
            qs = qs.filter(kind__in=kinds)
        rows = (
            qs.filter(
                Q(normalized__startswith=q)
                | Q(normalized__contains=" " + q)
                | Q(normalized__trgm_similar=q)
            )
            .annotate(
                bucket=Case(
                    When(normalized=q, then=Value(0)),
                    When(normalized__startswith=q, then=Value(1)),
                    When(normalized__contains=" " + q, then=Value(2)),
                    default=Value(3),
                    output_field=IntegerField(),
                ),
                sim=Similarity("normalized", Value(q)),
            )
            .order_by("bucket", "-weight", "-is_primary", "-sim", "label")[
                : limit * FETCH_FACTOR
            ]
        )
        return collapse(
            (Match(r.kind, r.object_id, r.label, r.is_primary, r.bucket) for r in rows),
            limit,
        )

    def match(self, qs, q: str):
        from django.contrib.postgres.search import SearchQuery, SearchRank

        query = SearchQuery(q, config="simple", search_type="websearch")
        plain = _plain(q) or q
        return (
            qs.annotate(
                _rank=Coalesce(SearchRank(F("search_vector"), query), Value(0.0)),
                _sim=Similarity("title_norm", Value(plain)),
            )
            .filter(Q(search_vector__matches=query) | Q(title_norm__trgm_similar=plain))
            .annotate(
                score=F("_rank")
                + F("_sim") * Value(TRIGRAM_WEIGHT)
                + Case(
                    When(title_norm=plain, then=Value(2.0)),
                    When(title_norm__startswith=plain, then=Value(1.0)),
                    default=Value(0.0),
                    output_field=FloatField(),
                )
            )
        )

    def ranked(self, qs, q: str, offset: int, limit: int) -> list[tuple]:
        rows = self.match(qs, q).order_by("-score", "title_norm", "pk")[
            offset : offset + limit
        ]
        return [(d, float(d.score)) for d in rows]
