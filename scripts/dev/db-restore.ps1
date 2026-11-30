# Restore a custom-format dump over the dev database. Usage: .\db-restore.ps1 -File backups\x.dump
param([Parameter(Mandatory)][string]$File, [switch]$Yes)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'db-guard.ps1')
function Stop-Restore($why) { Write-Host "ABORT: $why" -ForegroundColor Red; exit 1 }
if (-not (Test-Path $File -PathType Leaf)) { Stop-Restore "file not found: $File" }
$r = Test-GuardNotProduction (Get-GuardDjangoEnv) $env:COMPOSE_FILE; if ($r) { Stop-Restore $r }
$r = Test-GuardPostgresIdentified ((docker compose ps -q postgres) -join ''); if ($r) { Stop-Restore $r }
if (-not $Yes -and (Read-Host "Restore $File OVER existing dev data? Type 'restore'") -cne 'restore') { Stop-Restore 'not confirmed' }
try { $backup = (& (Join-Path $PSScriptRoot 'db-backup.ps1') | Select-Object -Last 1) } catch { Stop-Restore "safety backup failed ($_)" }
$r = Test-GuardBackupOk $backup; if ($r) { Stop-Restore $r }
Write-Host "Safety backup: $backup"
docker compose cp $File postgres:/tmp/hg-restore.dump
docker compose exec -T postgres sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB" /tmp/hg-restore.dump; rc=$?; rm -f /tmp/hg-restore.dump; exit $rc'
