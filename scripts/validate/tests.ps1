# Docker-free tests for lib.ps1. Run: powershell -File scripts/validate/tests.ps1
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/lib.ps1"
$script:fail = 0
function Check($label, [scriptblock]$body) {
    try { & $body; Write-Host "PASS $label" } catch { Write-Host "FAIL $label : $_"; $script:fail++ }
}
function MustThrow([scriptblock]$b) {
    $threw = $false
    try { & $b } catch { $threw = $true }
    if (-not $threw) { throw 'expected throw' }
}

Check 'accepts hg_validate'      { Assert-ValidateProject 'hg_validate' }
Check 'rejects heritagegraph'    { MustThrow { Assert-ValidateProject 'heritagegraph' } }
Check 'rejects empty'            { MustThrow { Assert-ValidateProject '' } }
Check 'rejects case variant'     { MustThrow { Assert-ValidateProject 'HG_VALIDATE' } }
Check 'rejects prefix variant'   { MustThrow { Assert-ValidateProject 'hg_validate2' } }
Check 'foreign: none'            { if ((Get-ForeignNames @('hg_validate_pgdata', 'hg_validate-backend-1')).Count -ne 0) { throw 'x' } }
Check 'foreign: detects dev vol' { if ((Get-ForeignNames @('hg_validate_pgdata', 'heritagegraph_postgres-data')).Count -ne 1) { throw 'x' } }
Check 'foreign: detects lookalike' { if ((Get-ForeignNames @('hg_validate2_x')).Count -ne 1) { throw 'x' } }
Check 'rehearsal db: accepts restore' { Assert-RehearsalDb 'hg_validate_restore' }
Check 'rehearsal db: rejects source db' { MustThrow { Assert-RehearsalDb 'hg_validate_db' } }
Check 'rehearsal db: rejects dev db'    { MustThrow { Assert-RehearsalDb 'heritagegraph' } }
if ($script:fail) { exit 1 }
