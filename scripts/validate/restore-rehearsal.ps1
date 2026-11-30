<#
.SYNOPSIS  Backup/restore rehearsal on the isolated hg_validate stack ONLY.
.EXAMPLE   .\scripts\validate\restore-rehearsal.ps1 -OutDir C:\temp\hg-rehearsal
Steps: inventory(before) -> pg_dump of hg_validate_db -> restore into a FRESH
database hg_validate_restore (same postgres container) -> inventory(after, pointed
at the restored DB) -> compare. The source DB is only read. Requires the stack to
be up (validate.ps1 up). Artifacts go to -OutDir (default: temp dir, never the repo).
#>
param(
    [string]$Project = 'hg_validate',
    [string]$OutDir = (Join-Path ([IO.Path]::GetTempPath()) 'hg_validate_rehearsal')
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/lib.ps1"
Assert-ValidateProject $Project
$restoreDb = 'hg_validate_restore'
Assert-RehearsalDb $restoreDb
$srcDb = 'hg_validate_db'
$dbUser = 'hg_validate_user'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
New-Item -ItemType Directory -Force $OutDir | Out-Null
$outFull = (Resolve-Path $OutDir).Path
if ($outFull.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing -OutDir inside the repository ($repo)."
}

$compose = Join-Path $PSScriptRoot 'docker-compose.validate.yml'
$dc = @('compose', '-p', $Project, '-f', $compose)

function Invoke-Dc { docker @dc @args; if ($LASTEXITCODE) { throw "docker compose $($args -join ' ') failed" } }

# Guard: the stack's containers must all be hg_validate*.
$names = @(docker @dc ps -a --format '{{.Name}}')
if (-not $names.Count) { throw "Stack '$Project' is not up. Run validate.ps1 up first." }
$bad = Get-ForeignNames $names
if ($bad.Count) { throw "Aborting: foreign containers: $($bad -join ', ')" }

Write-Host '1/5 inventory (source)'
$before = docker @dc exec -T backend python manage.py data_inventory --json
if ($LASTEXITCODE) { throw 'inventory (source) failed' }
$before | Set-Content -Encoding utf8 (Join-Path $outFull 'inventory_before.json')

Write-Host '2/5 pg_dump of source DB'
Invoke-Dc exec -T postgres pg_dump -U $dbUser -d $srcDb -Fc -f /tmp/rehearsal.dump
Invoke-Dc cp postgres:/tmp/rehearsal.dump (Join-Path $outFull 'rehearsal.dump')

Write-Host "3/5 restore into fresh database $restoreDb"
Invoke-Dc exec -T postgres psql -U $dbUser -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $restoreDb"
Invoke-Dc exec -T postgres psql -U $dbUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $restoreDb"
Invoke-Dc exec -T postgres pg_restore -U $dbUser -d $restoreDb --no-owner /tmp/rehearsal.dump

Write-Host '4/5 inventory (restored DB)'
$after = docker @dc exec -T -e "DB_NAME=$restoreDb" backend python manage.py data_inventory --json
if ($LASTEXITCODE) { throw 'inventory (restored) failed' }
$after | Set-Content -Encoding utf8 (Join-Path $outFull 'inventory_after.json')

Write-Host '5/5 compare'
$diff = Compare-Object @($before) @($after)
if ($diff) {
    $diff | Out-String | Write-Host
    throw 'REHEARSAL FAILED: restored inventory differs from source.'
}
Write-Host "REHEARSAL OK: inventories identical. Artifacts: $outFull"
Write-Host "Cleanup: 'validate.ps1 down' removes the stack and the restored DB volume."
