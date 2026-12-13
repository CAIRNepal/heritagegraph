"""PostgreSQL trigram operators, registered without django.contrib.postgres.

``%`` is the pg_trgm similarity operator; it can use the GIN trigram index,
unlike a ``similarity(...) > x`` comparison.
"""

from django.db.models import CharField, FloatField, Func, Lookup


@CharField.register_lookup
class TrigramSimilar(Lookup):
    lookup_name = "trgm_similar"

    def as_sql(self, compiler, connection):
        lhs, lhs_params = self.process_lhs(compiler, connection)
        rhs, rhs_params = self.process_rhs(compiler, connection)
        return f"{lhs} %% {rhs}", [*lhs_params, *rhs_params]


class Similarity(Func):
    """``similarity(a, b)`` from pg_trgm, 0.0 to 1.0."""

    function = "similarity"
    output_field = FloatField()


from .fields import TsVectorField  # noqa: E402


@TsVectorField.register_lookup
class TsMatches(Lookup):
    """``vector @@ query``."""

    lookup_name = "matches"

    def as_sql(self, compiler, connection):
        lhs, lhs_params = self.process_lhs(compiler, connection)
        rhs, rhs_params = self.process_rhs(compiler, connection)
        return f"{lhs} @@ {rhs}", [*lhs_params, *rhs_params]
