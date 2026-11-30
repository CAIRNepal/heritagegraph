#!/usr/bin/env bash
# Pure guard functions for destructive dev-database operations.
# Sourced by db-reset.sh / db-restore.sh and by tests/test-db-guard.sh.
# Every guard returns 0 (ok) or 1 (abort) and prints the reason to stderr.

guard_fail() { echo "ABORT: $*" >&2; return 1; }

# guard_project ACTUAL EXPECTED
guard_project() {
  [ -n "$1" ] || { guard_fail "compose project name could not be determined"; return 1; }
  [ -n "$2" ] || { guard_fail "expected dev project name is empty"; return 1; }
  [ "$1" = "$2" ] || { guard_fail "compose project is '$1' but the expected dev project is '$2'"; return 1; }
}

# guard_not_production DJANGO_ENV COMPOSE_FILE
guard_not_production() {
  case "$(printf %s "$1" | tr '[:upper:]' '[:lower:]')" in
    prod|production) guard_fail "DJANGO_ENV=$1 indicates production"; return 1 ;;
  esac
  case "$2" in
    *prod*) guard_fail "COMPOSE_FILE ($2) references a production compose file"; return 1 ;;
  esac
}

# guard_postgres_identified PS_OUTPUT  (output of: docker compose ps -q postgres)
guard_postgres_identified() {
  local id; id="$(printf %s "$1" | tr -d '[:space:]')"
  [ -n "$id" ] || { guard_fail "postgres container not found/running in this compose project"; return 1; }
  case "$id" in *[!0-9a-fA-F]*) guard_fail "unexpected container id '$id'"; return 1 ;; esac
}

# guard_db_name ACTUAL EXPECTED  (never allow system databases)
guard_db_name() {
  case "$1" in ""|postgres|template0|template1) guard_fail "refusing database name '$1'"; return 1 ;; esac
  [ "$1" = "$2" ] || { guard_fail "database is '$1' but the expected dev database is '$2'"; return 1; }
}

# guard_confirmation TYPED EXPECTED_PHRASE (exact match)
guard_confirmation() {
  [ "$1" = "$2" ] || { guard_fail "confirmation phrase did not match exactly"; return 1; }
}

# guard_backup_ok FILE (exists and non-empty)
guard_backup_ok() {
  [ -f "$1" ] && [ -s "$1" ] || { guard_fail "backup missing or empty: $1"; return 1; }
}

# Reads DJANGO_ENV from a .env file if not already set in the environment.
guard_env_django_env() {
  if [ -n "${DJANGO_ENV:-}" ]; then printf %s "$DJANGO_ENV"; return; fi
  [ -f "${1:-.env}" ] && sed -n 's/^DJANGO_ENV=//p' "${1:-.env}" | tail -1 | tr -d '"'"'"'\r'
}
