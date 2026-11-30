#!/usr/bin/env bash
# Isolated hg_validate stack: ./validate.sh up|status|smoke|down
set -euo pipefail
ACTION="${1:-status}"
PROJECT="${HG_VALIDATE_PROJECT:-hg_validate}"
if [ "$PROJECT" != "hg_validate" ]; then
  echo "Refusing project name '$PROJECT'. Only 'hg_validate' is allowed." >&2
  exit 2
fi
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dc=(docker compose -p hg_validate -f "$HERE/docker-compose.validate.yml")
LABEL="com.docker.compose.project=hg_validate"
show() {
  echo "Project: hg_validate"
  echo "Containers:"; "${dc[@]}" ps -a --format '  {{.Name}}'
  echo "Volumes:"; docker volume ls --filter "label=$LABEL" --format '  {{.Name}}'
}
case "$ACTION" in
  up) "${dc[@]}" up -d --build --wait --wait-timeout 300; show ;;
  status) show ;;
  smoke) curl -fsS http://127.0.0.1:18000/health/ >/dev/null && echo "SMOKE OK" ;;
  down)
    show
    bad=$( { "${dc[@]}" ps -a --format '{{.Name}}'; docker volume ls --filter "label=$LABEL" --format '{{.Name}}'; } | grep -v -E '^hg_validate[-_]' || true)
    if [ -n "$bad" ]; then echo "Aborting, foreign resources: $bad" >&2; exit 3; fi
    "${dc[@]}" down -v --remove-orphans ;;
  *) echo "usage: $0 up|status|smoke|down" >&2; exit 1 ;;
esac
