#!/usr/bin/env bash
# Fake `docker compose` stand-in: records every call to $FAKE_LOG; no Docker needed.
echo "$*" >> "$FAKE_LOG"
case "$*" in
  config*) printf '{\n  "name": "%s",\n  "services": {}\n}\n' "${FAKE_PROJECT:-heritagegraph}" ;;
  "ps -q postgres") printf '%s\n' "${FAKE_PG_ID-abc123def456}" ;;
  *printf*POSTGRES_DB*) printf %s "${FAKE_DB-heritage_db}" ;;
  *printf*POSTGRES_USER*) printf %s "heritage_user" ;;
esac
exit 0
