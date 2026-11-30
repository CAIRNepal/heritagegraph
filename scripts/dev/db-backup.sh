#!/usr/bin/env bash
# Custom-format pg_dump of the dev postgres service into backups/ (gitignored).
# Usage: scripts/dev/db-backup.sh   -> prints the backup path on the last line.
set -euo pipefail
DC="${HG_DOCKER_COMPOSE:-docker compose}"
mkdir -p backups
out="backups/hg-$(date +%Y%m%d-%H%M%S).dump"
tmp=/tmp/hg-backup.dump
$DC exec -T postgres sh -c "pg_dump -Fc -U \"\$POSTGRES_USER\" -f $tmp \"\$POSTGRES_DB\""
$DC cp "postgres:$tmp" "$out"
$DC exec -T postgres rm -f "$tmp" || true
[ -s "$out" ] || { echo "ABORT: backup is empty: $out" >&2; rm -f "$out"; exit 1; }
echo "$out"
