# Dev Workflow: Docker lifecycle and safe database operations

All targets wrap plain `docker compose` using the main `docker-compose.yml`. Windows users without `make` can run the commands in the PowerShell column directly. No target runs `down -v`. `make clean` (existing) does, and deletes the database volume; avoid it.

| Target | Raw equivalent (PowerShell / docker compose) | Effect | Destroys users/sessions? |
|---|---|---|---|
| `make dev-up` | `docker compose up -d --build` | Build and start the stack | no |
| `make dev-down` | `docker compose down` | Stop and remove containers; volumes kept | no |
| `make dev-restart SERVICE=backend` | `docker compose restart backend` | Restart one service | no |
| `make dev-rebuild SERVICE=backend` | `docker compose up -d --build --no-deps backend` | Rebuild and recreate backend or frontend only (other values refused) | no |
| `make dev-logs SERVICE=backend` | `docker compose logs -f --tail=200 backend` | Tail logs (omit SERVICE for all) | no |
| `make dev-migrate` | `docker compose exec backend python manage.py migrate` | Apply migrations | no |
| `make dev-superuser` | `docker compose exec backend python manage.py createsuperuser` | Create admin user | no |
| `make dev-health` | `docker compose ps; docker compose exec -T backend curl -fsS http://localhost:8000/health/` | Container status and DB-backed health | no |
| `make db-backup` | `powershell -File scripts\dev\db-backup.ps1` | `pg_dump -Fc` into `backups/hg-<timestamp>.dump` (gitignored), using the container's `POSTGRES_*` | no |
| `make db-restore FILE=backups/x.dump` | `powershell -File scripts\dev\db-restore.ps1 -File backups\x.dump` | Confirms, takes a safety backup, then `pg_restore --clean --if-exists` | **yes** (replaced by the dump's contents) |
| `make db-reset` | `powershell -File scripts\dev\db-reset.ps1` | Guarded `DROP DATABASE` + `CREATE DATABASE` | **yes, all** |

After `db-reset`, run `make dev-migrate` and `make dev-restart SERVICE=backend`.

## db-reset guardrails

It prints a DESTRUCTIVE warning and aborts, deleting nothing, if any check fails:

1. Compose project name (`COMPOSE_PROJECT_NAME`, else `docker compose config`) must equal `HG_DEV_PROJECT` (default `heritagegraph`). Set `HG_DEV_PROJECT` to your project name if your checkout directory differs (e.g. `hg_validate`).
2. `DJANGO_ENV` (environment or `.env`) must not be `prod`/`production`, and `COMPOSE_FILE` must not reference a prod compose file.
3. `docker compose ps -q postgres` must return a container id.
4. The container's `POSTGRES_DB` must equal `HG_DEV_DB` (default `heritage_db`) and not be a system database.
5. You must type the exact phrase `delete all data in <project>`.
6. An automatic backup must succeed and be non-empty.

Why drop/create instead of removing the volume: it touches only the one verified database inside the running postgres, so the volume, init scripts and other databases are untouched and a mistaken target is limited to a database that was just backed up. Removing a volume is broader and irreversible.

## Tests

Docker-free (fake `docker compose`): `make test-db-guard` or `bash scripts/dev/tests/test-db-guard.sh`; PowerShell guards: `powershell -File scripts\dev\tests\test-db-guard.ps1`.

## Not verified at runtime (for ticket #58)

The Docker daemon was unavailable, so these were only checked with `make -n`, `docker compose config -q` and the fake-docker tests: real `pg_dump`/`docker compose cp` round trip, `pg_restore --clean` on a populated DB, `DROP DATABASE ... WITH (FORCE)` while the backend is connected, parsing of `docker compose config --format json` for the project name, `dev-health` curl inside the container, and the `.ps1` scripts end to end.
