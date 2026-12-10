param([string]$Chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe')
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../../../..')).Path
$foundry = Join-Path $repo 'docs/evidence/G3-R/foundry/fixture'
$chart = Join-Path $repo 'docs/evidence/G3-R/chart/fixture'
$consumer = Join-Path $env:TEMP ("vtrade-integrated-packages-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $consumer | Out-Null
Copy-Item -LiteralPath "$foundry/vendor" -Destination $consumer -Recurse
Copy-Item -LiteralPath "$foundry/main.js","$foundry/index.html","$foundry/vite.config.mjs" -Destination $consumer
Copy-Item -Path "$chart/*" -Destination $consumer
Copy-Item -LiteralPath "$PSScriptRoot/consumer/package.json","$PSScriptRoot/consumer/package-lock.json" -Destination $consumer
$archives = @(
    'packages/chart-workspace/vict-trading-chart-workspace-0.2.0.tgz'
    'packages/workspace-svelte/vict-trading-workspace-svelte-0.1.0.tgz'
    'packages/trading-kit/vict-trading-trading-kit-0.3.0.tgz'
)
foreach ($archive in $archives) {
    Copy-Item -LiteralPath (Join-Path $repo $archive) -Destination "$consumer/vendor"
}

# Reuse the chart fixture's controls, storage and browser assertions with a kit-served frame.
$modelPath = Join-Path $consumer 'simulation.js'
$model = [IO.File]::ReadAllText($modelPath)
$old = 'const bars = Array.from({ length: 90 }'
if (!$model.Contains($old)) { throw 'Chart fixture generator changed' }
$model = $model.Replace($old, 'const sourceBars = Array.from({ length: 91 }')
$marker = '  const context = { symbol,'
if (!$model.Contains($marker)) { throw 'Chart frame construction changed' }
$kitFrame = @'
  const asOf = sourceBars[90].time;
  const frameAtCutoff = readMarketFrame({
    source: { bars: sourceBars }, rules: { symbol, baseTimeframe: '15m' },
    asOf, granularity: '15m'
  });
  const { bars } = frameAtCutoff;
  if (bars.length !== 90 || bars.at(-1).time + 900 !== asOf ||
      frameAtCutoff.status !== 'available' || frameAtCutoff.symbol !== symbol) {
    throw new Error('Kit cutoff or market identity changed');
  }
'@
$model = "import { readMarketFrame } from '@vict-trading/trading-kit';`n" + $model.Replace($marker, "$kitFrame`n$marker")
[IO.File]::WriteAllText($modelPath, $model)
Push-Location $consumer
try {
    npm.cmd ci --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Combined installation failed' }
    npm.cmd run build
    if ($LASTEXITCODE) { throw 'Combined build failed' }
    $env:CHROME_BIN = $Chrome
    node browser.mjs
    if ($LASTEXITCODE) { throw 'Combined browser checks failed' }
    Write-Output "Integration fixture retained in $consumer"
} finally { Pop-Location }
