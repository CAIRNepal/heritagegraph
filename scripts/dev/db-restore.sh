#!/usr/bin/env bash
# Restore a custom-format dump over the dev database. Usage: db-restore.sh FILE
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/db-guard.sh"
DC="${HG_DOCKER_COMPOSE:-docker compose}"
file="${1:-}"
[ -n "$file" ] && [ -f "$file" ] || { echo "Usage: db-restore.sh FILE (existing dump file)" >&2; exit 1; }
guard_not_production "$(guard_env_django_env)" "${COMPOSE_FILE:-}" || exit 1
guard_postgres_identified "$($DC ps -q postgres 2>/dev/null)" || exit 1
if [ "${HG_YES:-}" != "1" ]; then
  printf "Restore %s OVER the existing dev data? Type 'restore': " "$file" >&2; IFS= read -r a
  [ "$a" = "restore" ] || { echo "ABORT: not confirmed" >&2; exit 1; }
fi
backup="$("$here/db-backup.sh" | tail -1)" || { echo "ABORT: safety backup failed" >&2; exit 1; }
guard_backup_ok "$backup" || exit 1
echo "Safety backup: $backup" >&2
$DC cp "$file" postgres:/tmp/hg-restore.dump || exit 1
$DC exec -T postgres sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB" /tmp/hg-restore.dump; rc=$?; rm -f /tmp/hg-restore.dump; exit $rc'
