param(
    [string]$Chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$foundry = Join-Path $repo 'docs/evidence/G3-R/foundry/fixture'
$consumer = Join-Path $env:TEMP ("vtrade-chart-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $consumer | Out-Null

Copy-Item -LiteralPath "$foundry/vendor" -Destination $consumer -Recurse
Copy-Item -LiteralPath "$foundry/main.js","$foundry/index.html","$foundry/vite.config.mjs" -Destination $consumer
Copy-Item -Path "$PSScriptRoot/fixture/*" -Destination $consumer
Copy-Item -LiteralPath "$repo/packages/chart-workspace/vict-trading-chart-workspace-0.2.0.tgz","$repo/packages/workspace-svelte/vict-trading-workspace-svelte-0.1.0.tgz" -Destination "$consumer/vendor"

Push-Location $consumer
try {
    npm.cmd ci --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Installed-consumer lock failed' }
    npm.cmd run build
    if ($LASTEXITCODE) { throw 'Consumer build failed' }
    $env:CHROME_BIN = $Chrome
    node browser.mjs
    if ($LASTEXITCODE) { throw 'Browser check failed' }
    Write-Output "Consumer and screenshot in $consumer"
} finally {
    Pop-Location
}
