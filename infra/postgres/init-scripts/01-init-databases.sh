#!/bin/bash
# ================================================================
# PostgreSQL Init Script (first run of an empty data volume only)
# ================================================================
# The official image already creates POSTGRES_USER (superuser) and
# POSTGRES_DB from the same variables the backend derives DB_* from, so
# no second role or database is created here. This script only makes
# sure the schema grants are in place (PostgreSQL 15+ no longer grants
# CREATE on schema public implicitly). It is idempotent and never drops
# or truncates anything.
# ================================================================

set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    GRANT ALL ON SCHEMA public TO "$POSTGRES_USER";
EOSQL

echo "PostgreSQL init complete for database ${POSTGRES_DB} (owner ${POSTGRES_USER})"
