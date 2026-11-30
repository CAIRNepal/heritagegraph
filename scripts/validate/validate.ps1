<#
.SYNOPSIS  Isolated hg_validate compose stack: up | status | smoke | down.
.EXAMPLE   .\scripts\validate\validate.ps1 up
           .\scripts\validate\validate.ps1 down
Only the project name 'hg_validate' is accepted. Never touches other projects.
#>
param(
    [Parameter(Position = 0)][ValidateSet('up', 'status', 'smoke', 'down')][string]$Action = 'status',
    [string]$Project = 'hg_validate'
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/lib.ps1"
Assert-ValidateProject $Project

$compose = Join-Path $PSScriptRoot 'docker-compose.validate.yml'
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
    'up' {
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
    'down' {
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
