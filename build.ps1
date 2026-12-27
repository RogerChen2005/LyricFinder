$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    pnpm run package:web
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}
