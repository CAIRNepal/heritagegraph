from django.db import connection


def get_backend():
    """The backend for the connected database."""
    if connection.vendor == "postgresql":
        from .postgres import PostgresBackend

        return PostgresBackend()
    from .fallback import FallbackBackend

    return FallbackBackend()
