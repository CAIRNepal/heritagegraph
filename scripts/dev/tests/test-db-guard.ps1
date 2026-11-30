# Docker-free tests of the PowerShell guards. Run: powershell -File scripts\dev\tests\test-db-guard.ps1
. (Join-Path $PSScriptRoot '..\db-guard.ps1')
$script:fail = 0
function Check($name, $reason, [bool]$expectAbort) {
  $aborted = [bool]$reason
  if ($aborted -eq $expectAbort) { "ok   - $name" } else { "FAIL - $name"; $script:fail++ }
}
Check 'project matches'        (Test-GuardProject 'heritagegraph' 'heritagegraph') $false
Check 'wrong project'          (Test-GuardProject 'hg_validate' 'heritagegraph') $true
Check 'empty project'          (Test-GuardProject '' 'heritagegraph') $true
Check 'DJANGO_ENV=production'  (Test-GuardNotProduction 'production' '') $true
Check 'prod compose file'      (Test-GuardNotProduction 'development' 'docker-compose.yml;docker-compose.prod.yml') $true
Check 'development env'        (Test-GuardNotProduction 'development' 'docker-compose.yml') $false
Check 'postgres unidentified'  (Test-GuardPostgresIdentified '  ') $true
Check 'container id ok'        (Test-GuardPostgresIdentified 'abc123') $false
Check 'wrong db name'          (Test-GuardDbName 'other' 'heritage_db') $true
Check 'system db name'         (Test-GuardDbName 'postgres' 'postgres') $true
Check 'wrong confirmation'     (Test-GuardConfirmation 'yes' 'delete all data in heritagegraph') $true
Check 'confirmation case'      (Test-GuardConfirmation 'DELETE ALL DATA IN heritagegraph' 'delete all data in heritagegraph') $true
Check 'exact confirmation'     (Test-GuardConfirmation 'a b' 'a b') $false
$d = New-Item -ItemType Directory -Force (Join-Path ([IO.Path]::GetTempPath()) "hgguard$PID")
New-Item "$d\empty" -ItemType File -Force | Out-Null; 'x' | Set-Content "$d\full"
Check 'backup missing'         (Test-GuardBackupOk "$d\none") $true
Check 'backup empty (aborts)'  (Test-GuardBackupOk "$d\empty") $true
Check 'backup ok'              (Test-GuardBackupOk "$d\full") $false
Remove-Item $d -Recurse -Force
if ($script:fail) { "$script:fail FAILED"; exit 1 } else { 'all passed' }
