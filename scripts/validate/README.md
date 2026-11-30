# hg_validate harness

Isolated compose project for validating changes without touching the dev stack.

- Project name is hard-pinned to `hg_validate`; any other name is refused.
- Own compose file (`docker-compose.validate.yml`): dedicated volumes
  (`hg_validate_pgdata`, ...), separate DB `hg_validate_db`, dummy secrets, no
  fixed container names, no Traefik, backend on `127.0.0.1:18000`.
- `down` prints project/container/volume names, aborts if any is not
  `hg_validate*`, then runs `docker compose -p hg_validate down -v`.

```powershell
.\scripts\validate\validate.ps1 up      # build + start, waits for healthy
.\scripts\validate\validate.ps1 smoke   # GET /health/
.\scripts\validate\validate.ps1 status  # list project resources
.\scripts\validate\validate.ps1 down    # remove only hg_validate resources
.\scripts\validate\tests.ps1            # docker-free guard tests
```

Bash: `scripts/validate/validate.sh up|smoke|status|down`.

## Core without optional services (bare stack)

`docker-compose.validate-bare.yml` starts only postgres + backend (no redis, no
oxigraph, no celery worker) with `RDF_SYNC_ENABLED`, `ASYNC_TASKS_ENABLED` and
`OCR_ENABLED` off. `bare-smoke` checks health, public discovery, that the
optional graph endpoints answer 503, that no optional service is running, and
runs `apps.graph.test_core_without_optional_services` in the container.

```powershell
.\scripts\validate\validate.ps1 bare-up
.\scripts\validate\validate.ps1 bare-smoke
.\scripts\validate\validate.ps1 bare-down
```

(Written without Docker available; not yet run.)

## Data inventory and restore rehearsal (issue #62)

```powershell
.\scripts\validate\restore-rehearsal.ps1 -OutDir C:\temp\hg-rehearsal   # or restore-rehearsal.sh [OUT_DIR]
```

pg_dump of `hg_validate_db`, restore into a fresh `hg_validate_restore` DB in
the same stack, `data_inventory --json` before and after, then compare. Refuses
any project other than `hg_validate`, and any OutDir inside the repo.

Read-only management commands (run from `heritage_graph/`):

```
python manage.py data_inventory [--json]
python manage.py export_legacy_submissions export --output-dir <dir outside repo>
python manage.py export_legacy_submissions verify --output-dir <dir>
```

The export writes one JSONL per legacy table plus `manifest.json` (row counts,
per-file and combined sha256); `verify` compares it with files and live counts.
