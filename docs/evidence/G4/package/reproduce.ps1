$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$kit = Join-Path $repo 'packages/trading-kit'
$consumer = Join-Path $env:TEMP ("vtrade-g4-consumer-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path "$consumer/vendor" -Force | Out-Null
Copy-Item -Path "$PSScriptRoot/consumer/*.json" -Destination $consumer
Copy-Item -LiteralPath "$PSScriptRoot/verify.mjs","$PSScriptRoot/types.mts" -Destination $consumer
Copy-Item -LiteralPath "$repo/docs/evidence/G3/fixtures/hand-calculated-fixture.json" -Destination $consumer
Copy-Item -LiteralPath "$kit/vict-trading-trading-kit-0.3.0.tgz","$kit/vict-trading-trading-kit-0.4.0.tgz" -Destination "$consumer/vendor"

Push-Location $consumer
try {
    npm.cmd ci --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Locked package installation failed' }
    node node_modules/typescript/lib/tsc.js --strict --skipLibCheck --noEmit --module nodenext types.mts
    if ($LASTEXITCODE) { throw 'Public package declarations failed' }
    node verify.mjs
    if ($LASTEXITCODE) { throw 'Installed execution and recovery proof failed' }
    Write-Output "Verified installed consumer at $consumer"
} finally {
    Pop-Location
}
