param([string]$Chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe')
$ErrorActionPreference = 'Stop'
# The proof directory is docs/evidence/G3-R/external-consumer.
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$target = Join-Path $env:TEMP ('vtrade-final-consumer-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path "$target/vendor" -Force | Out-Null
Copy-Item -Path "$PSScriptRoot/fixture/*" -Destination $target
$deps = (Get-Content -Raw "$target/package.json" | ConvertFrom-Json).dependencies
foreach ($package in $deps.PSObject.Properties) {
    if (!$package.Value.StartsWith('file:vendor/')) {continue}
    $filename = $package.Value.Substring('file:vendor/'.Length)
    if ($package.Name.StartsWith('@vict-trading/')) {
        $name = $package.Name.Substring('@vict-trading/'.Length)
        $archive = Join-Path "$repo/packages/$name" $filename
    } elseif ($package.Name.StartsWith('@victframework/')) {
        $archive = Join-Path "$repo/docs/evidence/G3-R/foundry/fixture/vendor" $filename
    } else {
        throw "Unexpected local dependency $($package.Name)"
    }
    Copy-Item -LiteralPath $archive -Destination "$target/vendor"
}
Push-Location $target
try {
    npm.cmd ci --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'External install failed' }
    npm.cmd run build
    if ($LASTEXITCODE) { throw 'External build failed' }
    $env:CHROME_BIN = $Chrome
    node browser.mjs
    if ($LASTEXITCODE) { throw 'External walkthrough failed' }
    Write-Output "Fixture and browser captures in $target"
} finally { Pop-Location }
