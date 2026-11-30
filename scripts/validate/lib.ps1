# Pure helpers for validate.ps1 (no docker calls, unit-testable).
$script:HgValidateProject = 'hg_validate'

function Assert-ValidateProject {
    param([string]$Name)
    if ($Name -cne $script:HgValidateProject) {
        throw "Refusing project name '$Name'. Only '$($script:HgValidateProject)' is allowed."
    }
}

# Returns names that do NOT belong to hg_validate (prefix hg_validate- or hg_validate_).
function Get-ForeignNames {
    param([string[]]$Names)
    @($Names | Where-Object { $_ -and -not ($_ -cmatch '^hg_validate[-_]') })
}

# Databases the restore rehearsal may create/drop. Anything else is refused.
function Assert-RehearsalDb {
    param([string]$Name)
    if ($Name -cne 'hg_validate_restore') {
        throw "Refusing database name '$Name'. Only 'hg_validate_restore' may be dropped/created."
    }
}
