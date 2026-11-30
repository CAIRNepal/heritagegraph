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
