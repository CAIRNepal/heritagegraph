# DESTRUCTIVE: drop and recreate the dev database inside the running postgres.
# Aborts (deleting nothing) if any guard fails.
param([string]$Confirm = $env:HG_CONFIRM)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'db-guard.ps1')
$expProject = if ($env:HG_DEV_PROJECT) { $env:HG_DEV_PROJECT } else { 'heritagegraph' }
$expDb = if ($env:HG_DEV_DB) { $env:HG_DEV_DB } else { 'heritage_db' }
function Stop-Reset($why) { Write-Host "ABORT: $why" -ForegroundColor Red; exit 1 }

$project = $env:COMPOSE_PROJECT_NAME
if (-not $project) { try { $project = ((docker compose config --format json | ConvertFrom-Json).name) } catch { $project = '' } }
Write-Host '############################################################' -ForegroundColor Red
Write-Host "# DESTRUCTIVE: this DELETES ALL USERS, SESSIONS AND DATA in" -ForegroundColor Red
Write-Host "# the dev database '$expDb' of compose project '$project'." -ForegroundColor Red
Write-Host '############################################################' -ForegroundColor Red

$r = Test-GuardProject $project $expProject; if ($r) { Stop-Reset $r }
$r = Test-GuardNotProduction (Get-GuardDjangoEnv) $env:COMPOSE_FILE; if ($r) { Stop-Reset $r }
$r = Test-GuardPostgresIdentified ((docker compose ps -q postgres) -join ''); if ($r) { Stop-Reset $r }
$dbname = (docker compose exec -T postgres sh -c 'printf %s "$POSTGRES_DB"') -join ''
$dbuser = (docker compose exec -T postgres sh -c 'printf %s "$POSTGRES_USER"') -join ''
$r = Test-GuardDbName $dbname $expDb; if ($r) { Stop-Reset $r }
if (-not $dbuser) { Stop-Reset 'POSTGRES_USER unavailable' }

$phrase = "delete all data in $project"
if (-not $Confirm) { $Confirm = Read-Host "Type exactly '$phrase' to continue" }
$r = Test-GuardConfirmation $Confirm $phrase; if ($r) { Stop-Reset $r }

Write-Host 'Taking automatic backup first...'
try { $backup = (& (Join-Path $PSScriptRoot 'db-backup.ps1') | Select-Object -Last 1) } catch { Stop-Reset "backup failed ($_); nothing deleted" }
$r = Test-GuardBackupOk $backup; if ($r) { Stop-Reset $r }
Write-Host "Backup saved: $backup"

docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U $dbuser -d postgres -c "DROP DATABASE `"$dbname`" WITH (FORCE)" -c "CREATE DATABASE `"$dbname`" OWNER `"$dbuser`""
if ($LASTEXITCODE -ne 0) { Stop-Reset 'drop/create failed' }
Write-Host "Database '$dbname' recreated empty. Next: docker compose exec backend python manage.py migrate; docker compose restart backend"
