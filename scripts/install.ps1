#requires -Version 7
param([switch]$StageOnly)
$ErrorActionPreference = 'Stop'
$source = Split-Path $PSScriptRoot -Parent
$dest = Join-Path $env:LOCALAPPDATA 'Programs\blockbench-mcp'
$node = (Get-Command node.exe).Source
if (Test-Path -LiteralPath $dest) { throw "Already installed: $dest (not replacing existing files)" }
if (!(Test-Path -LiteralPath (Join-Path $source '.runtime\dist\bundle.js'))) { throw 'Run npm run setup first' }
if (!$StageOnly) {
    $known = codex mcp get blockbench --json 2>$null
    if ($LASTEXITCODE -eq 0) { throw 'The blockbench MCP name is already in use.' }
}
New-Item -Type Directory -Path $dest | Out-Null
foreach ($item in @('package.json','package-lock.json','engine.mjs','files.mjs','model.mjs','server.mjs','.runtime')) {
    Copy-Item -LiteralPath (Join-Path $source $item) -Destination $dest -Recurse
}
Push-Location -LiteralPath $dest
try {
    npm ci --omit=dev --prefer-offline --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'npm ci failed' }
    & $node --check server.mjs
    if ($LASTEXITCODE) { throw 'Invalid server' }
} finally { Pop-Location }
$entry = Join-Path $dest 'server.mjs'
if (!$StageOnly) {
    codex mcp add blockbench -- $node $entry
    if ($LASTEXITCODE) { throw 'MCP registration failed' }
    codex mcp get blockbench
}
Write-Output "Installed: $entry"
