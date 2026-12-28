"""One rule for when two names are the same, in Python and in a query."""

from __future__ import annotations

from django.db.models import CharField, Func


def norm_name(text: str | None) -> str:
    """``text`` with case and spacing differences removed."""
    return " ".join((text or "").split()).casefold()


class NormName(Func):
    """``norm_name`` as a column expression.

    PostgreSQL does it with its own functions, so the database compares rows
    without sending them back; SQLite calls the Python function.
    """

    arity = 1
    output_field = CharField()
    function = "hg_norm_name"

    def as_sqlite(self, compiler, connection, **extra_context):
        connection.ensure_connection()
        connection.connection.create_function(
            self.function, 1, norm_name, deterministic=True
        )
        return super().as_sql(compiler, connection, **extra_context)

    def as_postgresql(self, compiler, connection, **extra_context):
        return super().as_sql(
            compiler,
            connection,
            # ``\s`` leaves out the non-breaking space that Python splits on.
            template=(
                r"lower(btrim(regexp_replace(translate(%(expressions)s,"
                r" U&'\\00A0', ' '), '\s+', ' ', 'g')))"
            ),
            **extra_context,
        )
