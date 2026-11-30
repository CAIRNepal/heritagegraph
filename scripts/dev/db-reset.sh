#!/usr/bin/env bash
# DESTRUCTIVE: drop and recreate the dev database inside the running postgres.
# Aborts (deleting nothing) if any guard fails. See documentation/developer/DEV_WORKFLOW.md
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=db-guard.sh
. "$here/db-guard.sh"
DC="${HG_DOCKER_COMPOSE:-docker compose}"
BACKUP_CMD="${HG_BACKUP_CMD:-$here/db-backup.sh}"
EXPECTED_PROJECT="${HG_DEV_PROJECT:-heritagegraph}"
EXPECTED_DB="${HG_DEV_DB:-heritage_db}"

project="${COMPOSE_PROJECT_NAME:-}"
[ -n "$project" ] || project="$($DC config --format json 2>/dev/null | sed -n 's/^  "name": "\(.*\)",\?$/\1/p' | head -1)"

echo "############################################################" >&2
echo "# DESTRUCTIVE: this DELETES ALL USERS, SESSIONS AND DATA in" >&2
echo "# the dev database '$EXPECTED_DB' of compose project '$project'." >&2
echo "############################################################" >&2

guard_project "$project" "$EXPECTED_PROJECT" || exit 1
guard_not_production "$(guard_env_django_env)" "${COMPOSE_FILE:-}" || exit 1
guard_postgres_identified "$($DC ps -q postgres 2>/dev/null)" || exit 1
dbname="$($DC exec -T postgres sh -c 'printf %s "$POSTGRES_DB"' 2>/dev/null)"
dbuser="$($DC exec -T postgres sh -c 'printf %s "$POSTGRES_USER"' 2>/dev/null)"
guard_db_name "$dbname" "$EXPECTED_DB" || exit 1
[ -n "$dbuser" ] || { guard_fail "POSTGRES_USER unavailable"; exit 1; }

phrase="delete all data in $project"
if [ -n "${HG_CONFIRM:-}" ]; then typed="$HG_CONFIRM"; else
  printf "Type exactly '%s' to continue: " "$phrase" >&2; IFS= read -r typed
fi
guard_confirmation "$typed" "$phrase" || exit 1

echo "Taking automatic backup first..." >&2
backup="$($BACKUP_CMD | tail -1)" || { guard_fail "backup command failed; nothing deleted"; exit 1; }
guard_backup_ok "$backup" || exit 1
echo "Backup saved: $backup" >&2

$DC exec -T postgres psql -v ON_ERROR_STOP=1 -U "$dbuser" -d postgres \
  -c "DROP DATABASE \"$dbname\" WITH (FORCE)" -c "CREATE DATABASE \"$dbname\" OWNER \"$dbuser\"" || exit 1
echo "Database '$dbname' recreated empty. Next: make dev-migrate && make dev-restart SERVICE=backend" >&2
