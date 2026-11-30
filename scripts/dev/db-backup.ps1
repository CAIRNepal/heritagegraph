# Custom-format pg_dump of the dev postgres service into backups\ (gitignored). Returns the path.
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force backups | Out-Null
$out = "backups/hg-$(Get-Date -Format 'yyyyMMdd-HHmmss').dump"
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -f /tmp/hg-backup.dump "$POSTGRES_DB"'
if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed' }
docker compose cp postgres:/tmp/hg-backup.dump $out
docker compose exec -T postgres rm -f /tmp/hg-backup.dump
if (-not (Test-Path $out) -or (Get-Item $out).Length -eq 0) { Remove-Item $out -ErrorAction SilentlyContinue; throw "backup is empty: $out" }
$out
