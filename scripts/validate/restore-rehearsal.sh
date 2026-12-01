#!/usr/bin/env bash
# Backup/restore rehearsal on the isolated hg_validate stack ONLY.
# Usage: ./restore-rehearsal.sh [OUT_DIR]   (default: mktemp dir, never inside the repo)
set -euo pipefail
PROJECT="${HG_VALIDATE_PROJECT:-hg_validate}"
if [ "$PROJECT" != "hg_validate" ]; then
  echo "Refusing project name '$PROJECT'. Only 'hg_validate' is allowed." >&2
  exit 2
fi
RESTORE_DB="hg_validate_restore"; SRC_DB="hg_validate_db"; DB_USER="hg_validate_user"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT="${1:-$(mktemp -d)}"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
case "$OUT/" in "$REPO"/*) echo "Refusing OUT_DIR inside the repository ($REPO)." >&2; exit 2;; esac
dc=(docker compose -p hg_validate -f "$HERE/docker-compose.validate.yml")

names="$("${dc[@]}" ps -a --format '{{.Name}}')"
[ -n "$names" ] || { echo "Stack not up. Run validate.sh up first." >&2; exit 1; }
bad="$(echo "$names" | grep -v -E '^hg_validate[-_]' || true)"
[ -z "$bad" ] || { echo "Aborting, foreign containers: $bad" >&2; exit 3; }

echo "1/5 inventory (source)"
"${dc[@]}" exec -T backend python manage.py data_inventory --json > "$OUT/inventory_before.json"
echo "2/5 pg_dump of source DB"
"${dc[@]}" exec -T postgres pg_dump -U "$DB_USER" -d "$SRC_DB" -Fc -f /tmp/rehearsal.dump
"${dc[@]}" cp postgres:/tmp/rehearsal.dump "$OUT/rehearsal.dump"
echo "3/5 restore into fresh database $RESTORE_DB"
"${dc[@]}" exec -T postgres psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $RESTORE_DB"
"${dc[@]}" exec -T postgres psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $RESTORE_DB"
"${dc[@]}" exec -T postgres pg_restore -U "$DB_USER" -d "$RESTORE_DB" --no-owner /tmp/rehearsal.dump
echo "4/5 inventory (restored DB)"
"${dc[@]}" exec -T -e "DB_NAME=$RESTORE_DB" backend python manage.py data_inventory --json > "$OUT/inventory_after.json"
echo "5/5 compare"
if diff -u "$OUT/inventory_before.json" "$OUT/inventory_after.json"; then
  echo "REHEARSAL OK: inventories identical. Artifacts: $OUT"
else
  echo "REHEARSAL FAILED: restored inventory differs from source." >&2; exit 1
fi
