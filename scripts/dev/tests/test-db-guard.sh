#!/usr/bin/env bash
# Docker-free tests of the db-reset guards. Run: bash scripts/dev/tests/test-db-guard.sh
here="$(cd "$(dirname "$0")" && pwd)"; dev="$here/.."
. "$dev/db-guard.sh"
pass=0; failn=0
ok()   { pass=$((pass+1)); echo "ok   - $1"; }
bad()  { failn=$((failn+1)); echo "FAIL - $1"; }
expect_fail() { local n="$1"; shift; if "$@" 2>/dev/null; then bad "$n"; else ok "$n"; fi; }
expect_pass() { local n="$1"; shift; if "$@" 2>/dev/null; then ok "$n"; else bad "$n"; fi; }

# --- pure guards
expect_pass "project matches"            guard_project heritagegraph heritagegraph
expect_fail "wrong project"              guard_project hg_validate heritagegraph
expect_fail "empty project"              guard_project "" heritagegraph
expect_fail "DJANGO_ENV=production"      guard_not_production production ""
expect_fail "DJANGO_ENV=PROD"            guard_not_production PROD ""
expect_fail "prod compose file"          guard_not_production development "docker-compose.yml:docker-compose.prod.yml"
expect_pass "development env"            guard_not_production development "docker-compose.yml"
expect_fail "postgres not identified"    guard_postgres_identified "  "
expect_fail "garbage container id"       guard_postgres_identified "no such service"
expect_pass "container id ok"            guard_postgres_identified "abc123"
expect_fail "wrong db name"              guard_db_name other_db heritage_db
expect_fail "system db name"             guard_db_name postgres postgres
expect_fail "wrong confirmation"         guard_confirmation "yes" "delete all data in heritagegraph"
expect_fail "confirmation case"          guard_confirmation "DELETE ALL DATA IN heritagegraph" "delete all data in heritagegraph"
expect_pass "exact confirmation"         guard_confirmation "x y" "x y"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
: > "$tmp/empty"; echo d > "$tmp/full"
expect_fail "backup missing"             guard_backup_ok "$tmp/none"
expect_fail "backup empty"               guard_backup_ok "$tmp/empty"
expect_pass "backup ok"                  guard_backup_ok "$tmp/full"

# --- end-to-end db-reset.sh with a fake docker; must never reach DROP unless all pass
export FAKE_LOG="$tmp/log" FAKE_BACKUP_FILE="$tmp/b.dump"
export HG_DOCKER_COMPOSE="$here/fake-docker.sh" HG_BACKUP_CMD="$here/fake-backup-ok.sh"
export HG_DEV_PROJECT=heritagegraph DJANGO_ENV=development
unset COMPOSE_PROJECT_NAME COMPOSE_FILE
good="delete all data in heritagegraph"
run() { : > "$FAKE_LOG"; rm -f "$FAKE_BACKUP_FILE"; "$dev/db-reset.sh" >/dev/null 2>&1; echo $?; }
dropped() { grep -q "DROP DATABASE" "$FAKE_LOG"; }

HG_CONFIRM="$good" rc=$(HG_CONFIRM="$good" run)
{ [ "$rc" = 0 ] && dropped; } && ok "happy path drops after all checks" || bad "happy path (rc=$rc)"

check_abort() { # name, rc
  if [ "$2" != 0 ] && ! dropped; then ok "$1 aborts without dropping"; else bad "$1 (rc=$2)"; fi; }
rc=$(HG_CONFIRM="nope" run);                                   check_abort "wrong confirmation" "$rc"
rc=$(FAKE_PROJECT=hg_validate HG_CONFIRM="$good" run);         check_abort "wrong project" "$rc"
rc=$(DJANGO_ENV=production HG_CONFIRM="$good" run);            check_abort "production DJANGO_ENV" "$rc"
rc=$(COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml HG_CONFIRM="$good" run); check_abort "prod COMPOSE_FILE" "$rc"
rc=$(FAKE_PG_ID= HG_CONFIRM="$good" run);                      check_abort "unidentified postgres" "$rc"
rc=$(FAKE_DB=other HG_CONFIRM="$good" run);                    check_abort "wrong db name" "$rc"
rc=$(HG_BACKUP_CMD="$here/fake-backup-fail.sh" HG_CONFIRM="$good" run);  check_abort "backup failure" "$rc"
rc=$(HG_BACKUP_CMD="$here/fake-backup-empty.sh" HG_CONFIRM="$good" run); check_abort "empty backup" "$rc"

echo "$pass passed, $failn failed"; [ "$failn" = 0 ]
