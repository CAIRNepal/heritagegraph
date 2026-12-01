<#
.SYNOPSIS  Isolated hg_validate compose stack: up | status | smoke | down.
.EXAMPLE   .\scripts\validate\validate.ps1 up
           .\scripts\validate\validate.ps1 down
Only the project name 'hg_validate' is accepted. Never touches other projects.
#>
param(
    [Parameter(Position = 0)][ValidateSet('up', 'status', 'smoke', 'bare-up', 'bare-smoke', 'down', 'bare-down')][string]$Action = 'status',
    [string]$Project = 'hg_validate'
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/lib.ps1"
Assert-ValidateProject $Project

$composeName = if ($Action -like 'bare-*') { 'docker-compose.validate-bare.yml' } else { 'docker-compose.validate.yml' }
$compose = Join-Path $PSScriptRoot $composeName
$dc = @('compose', '-p', $Project, '-f', $compose)
$label = "com.docker.compose.project=$Project"

function Show-Resources {
    Write-Host "Project:    $Project"
    Write-Host 'Containers:'
    $c = @(docker @dc ps -a --format '{{.Name}}')
    $c | ForEach-Object { Write-Host "  $_" }
    Write-Host 'Volumes:'
    $v = @(docker volume ls --filter "label=$label" --format '{{.Name}}')
    $v | ForEach-Object { Write-Host "  $_" }
    Write-Host 'Networks:'
    docker network ls --filter "label=$label" --format '  {{.Name}}' | ForEach-Object { Write-Host $_ }
    return @{ Containers = $c; Volumes = $v }
}

switch ($Action) {
    { $_ -in 'up', 'bare-up' } {
        Write-Host "Starting isolated stack '$Project' (dummy secrets, own volumes/DB)"
        docker @dc up -d --build --wait --wait-timeout 300
        if ($LASTEXITCODE) { throw 'compose up failed' }
        [void](Show-Resources)
        Write-Host 'Backend: http://127.0.0.1:18000/health/'
    }
    'status' { [void](Show-Resources) }
    'smoke' {
        $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:18000/health/' -TimeoutSec 20
        if ($r.StatusCode -ne 200) { throw "health returned $($r.StatusCode)" }
        Write-Host "SMOKE OK: /health/ -> $($r.StatusCode)"
    }
    'bare-smoke' {
        # UNVERIFIED (written while Docker was unavailable): core without redis/oxigraph/worker.
        $base = 'http://127.0.0.1:18000'
        foreach ($p in '/health/', '/health/ready/', '/api/v1/cidoc/discovery/') {
            $r = Invoke-WebRequest -UseBasicParsing -Uri "$base$p" -TimeoutSec 20
            if ($r.StatusCode -ne 200) { throw "$p returned $($r.StatusCode)" }
            Write-Host "ok  $p 200"
        }
        foreach ($p in '/api/v1/cidoc/kg/stats/', '/sparql/?query=SELECT%20*%20WHERE%20%7B%3Fs%20%3Fp%20%3Fo%7D') {
            try { $code = (Invoke-WebRequest -UseBasicParsing -Uri "$base$p" -TimeoutSec 20).StatusCode }
            catch { $code = [int]$_.Exception.Response.StatusCode }
            if ($code -ne 503) { throw "$p returned $code (want 503)" }
            Write-Host "ok  $p -> 503 (optional service not configured)"
        }
        $svcs = @(docker @dc ps -a --format '{{.Service}}')
        foreach ($s in 'redis', 'oxigraph', 'celery') { if ($svcs -contains $s) { throw "optional service '$s' present" } }
        docker @dc exec -T backend python manage.py test apps.graph.test_core_without_optional_services
        if ($LASTEXITCODE) { throw 'core-without-optional-services tests failed in container' }
        Write-Host 'BARE SMOKE OK'
    }
    { $_ -in 'down', 'bare-down' } {
        $res = Show-Resources
        $bad = Get-ForeignNames ($res.Containers + $res.Volumes)
        if ($bad.Count) { throw "Aborting: non-hg_validate resources matched: $($bad -join ', ')" }
        Write-Host "Removing ONLY the resources listed above (project '$Project')."
        docker @dc down -v --remove-orphans
        if ($LASTEXITCODE) { throw 'compose down failed' }
        Write-Host 'Remaining volumes with project label (expect none):'
        docker volume ls --filter "label=$label" --format '  {{.Name}}'
    }
}
