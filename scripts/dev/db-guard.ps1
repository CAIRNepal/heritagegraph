# Pure guard functions (PowerShell mirror of db-guard.sh). Each returns $null when OK,
# or a string reason when the operation must abort.
function Test-GuardProject([string]$Actual, [string]$Expected) {
  if (-not $Actual) { return 'compose project name could not be determined' }
  if (-not $Expected) { return 'expected dev project name is empty' }
  if ($Actual -ne $Expected) { return "compose project is '$Actual' but expected '$Expected'" }
}
function Test-GuardNotProduction([string]$DjangoEnv, [string]$ComposeFile) {
  if ($DjangoEnv -and $DjangoEnv.ToLower() -in @('prod', 'production')) { return "DJANGO_ENV=$DjangoEnv indicates production" }
  if ($ComposeFile -and $ComposeFile -like '*prod*') { return "COMPOSE_FILE ($ComposeFile) references a production compose file" }
}
function Test-GuardPostgresIdentified([string]$PsOutput) {
  $id = ($PsOutput -replace '\s', '')
  if (-not $id) { return 'postgres container not found/running in this compose project' }
  if ($id -notmatch '^[0-9a-fA-F]+$') { return "unexpected container id '$id'" }
}
function Test-GuardDbName([string]$Actual, [string]$Expected) {
  if (-not $Actual -or $Actual -in @('postgres', 'template0', 'template1')) { return "refusing database name '$Actual'" }
  if ($Actual -ne $Expected) { return "database is '$Actual' but expected '$Expected'" }
}
function Test-GuardConfirmation([string]$Typed, [string]$Expected) {
  if ($Typed -cne $Expected) { return 'confirmation phrase did not match exactly' }
}
function Test-GuardBackupOk([string]$File) {
  if (-not $File -or -not (Test-Path -LiteralPath $File -PathType Leaf) -or (Get-Item -LiteralPath $File).Length -eq 0) { return "backup missing or empty: $File" }
}
function Get-GuardDjangoEnv([string]$EnvFile = '.env') {
  if ($env:DJANGO_ENV) { return $env:DJANGO_ENV }
  if (Test-Path $EnvFile) {
    $l = Select-String -Path $EnvFile -Pattern '^DJANGO_ENV=(.*)$' | Select-Object -Last 1
    if ($l) { return $l.Matches[0].Groups[1].Value.Trim('"', "'", ' ', "`r") }
  }
}
