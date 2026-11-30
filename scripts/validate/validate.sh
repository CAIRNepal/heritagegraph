#!/usr/bin/env bash
# Isolated hg_validate stack: ./validate.sh up|status|smoke|bare-up|bare-smoke|down|bare-down
set -euo pipefail
ACTION="${1:-status}"
PROJECT="${HG_VALIDATE_PROJECT:-hg_validate}"
if [ "$PROJECT" != "hg_validate" ]; then
  echo "Refusing project name '$PROJECT'. Only 'hg_validate' is allowed." >&2
  exit 2
fi
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="$HERE/docker-compose.validate.yml"
case "$ACTION" in bare-*) COMPOSE_FILE="$HERE/docker-compose.validate-bare.yml" ;; esac
dc=(docker compose -p hg_validate -f "$COMPOSE_FILE")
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
  bare-up) "${dc[@]}" up -d --build --wait --wait-timeout 300; show ;;
  bare-smoke)
    # UNVERIFIED (written while Docker was unavailable). Core up without redis/oxigraph/worker.
    base=http://127.0.0.1:18000
    curl -fsS "$base/health/" >/dev/null && echo "ok  /health/ 200"
    curl -fsS "$base/health/ready/" >/dev/null && echo "ok  /health/ready/ 200"
    curl -fsS "$base/api/v1/cidoc/discovery/" >/dev/null && echo "ok  public discovery 200"
    for p in /api/v1/cidoc/kg/stats/ "/sparql/?query=SELECT%20*%20WHERE%20%7B%3Fs%20%3Fp%20%3Fo%7D"; do
      code=$(curl -s -o /dev/null -w '%{http_code}' "$base$p")
      [ "$code" = "503" ] && echo "ok  $p -> 503 (optional service not configured)" || { echo "FAIL $p -> $code (want 503)" >&2; exit 1; }
    done
    for svc in redis oxigraph celery; do
      if "${dc[@]}" ps -a --format '{{.Service}}' | grep -qx "$svc"; then echo "FAIL optional service '$svc' present" >&2; exit 1; fi
    done
    "${dc[@]}" exec -T backend python manage.py test apps.graph.test_core_without_optional_services
    echo "BARE SMOKE OK" ;;
  down|bare-down)
    show
    bad=$( { "${dc[@]}" ps -a --format '{{.Name}}'; docker volume ls --filter "label=$LABEL" --format '{{.Name}}'; } | grep -v -E '^hg_validate[-_]' || true)
    if [ -n "$bad" ]; then echo "Aborting, foreign resources: $bad" >&2; exit 3; fi
    "${dc[@]}" down -v --remove-orphans ;;
  *) echo "usage: $0 up|status|smoke|bare-up|bare-smoke|down|bare-down" >&2; exit 1 ;;
esac
