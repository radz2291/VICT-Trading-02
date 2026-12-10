# G3-R Foundry qualification

**Qualified for the first G3-R consumer slice.** On 10 December 2026, eight packages built from [Foundry `55d64f1`](https://github.com/radz2291/vict-02/tree/55d64f119dfd694bbd4c5031fc4a97862c7e5c8b) installed outside the source checkout. Repacking all eight produced byte-identical archives. A second clean consumer installed the same closure with `npm ci --offline` from a warmed npm cache. Both runs compiled the fixture and exercised the stock control in Chrome.

| Boundary | Observed |
| --- | --- |
| Source and locks | Trading base `02cd34d9ae6c2d65351e9bd525feb7d0fc67de68`. The [consumer lock](fixture/package-lock.json) SHA-256 is `e29edafb2bd0ceebe8d18c524b3487701903d30d730926b609bdf311ba6ca2d5`. The [installed manifest](installed.json) records SHA-256, npm integrity and public export keys per Foundry archive, plus stock catalog and stylesheet hashes. |
| Package set | `application`, `contracts`, `kernel`, `runtime`, `scaffolder`, `sdk`, `ui`, `ui-svelte` under `@victframework`. Each uses the upstream label `0.4.0-rc.1`. The fixture resolves every Foundry entry to a [local archive](fixture/vendor). |
| UI and action | Chrome 158 rendered two `vict.catalog.button@1` controls through the compiled VICT document and `DocumentHost`. Clicking Save stored one synthetic XAUUSD workspace. Clicking the invalid instrument produced `DATA_CONTRACT_REJECTED` and preserved the stored row. Both runs reported zero page errors. [Browser receipt](browser.json) |
| Action permissions | Calling the installed Application Data mutation with an empty grant returned `DATA_UNAUTHORIZED`. An array-valued instrument returned `DATA_CONTRACT_REJECTED`. Only the positive-control row was present afterwards. [Boundary receipt](boundary.json) |
| Catalog | The installed scaffolder listed the stock hosts and playbooks. Its composite catalog command listed the same 80 component IDs captured from the renderer. The [descriptor snapshot](fixture/stock.json) SHA-256 is `d1d0b1a3b736de8e00492cf770ce905928a3e6e529a4c068bfb9067087958d50`. |
| Build | Node 22.23.5, npm 10.9.9 and Vite 6.4.3. The full-catalog fixture produced a 1,036.27 kB JavaScript bundle (263.26 kB gzip) and a Vite chunk-size advisory. |

The fixture’s synthetic adapter supplies a fixed grant, looks up the compiled action and calls in-memory VICT Application Data. The evidence covers that route. Durable writes, the chart specialist adapter, the other stock controls, teardown, responsive layouts and the actual Trading user journeys remain for the G3-R candidate. The independent gate verdict belongs to VTRADE-006.

## Reproduce from the delivered archives

The [authoring probe](author.json) also exercised the installed composite scaffold, wire and check commands. It authored a stock button bound to `workspace.inspect` and compiled its reference to `workspace.identity@1`. A separate native runtime check accepted a valid input and refused the wrong type, with one handler invocation. An undeclared wire left the YAML untouched. The composite scaffold rejected the resource-mutation form with `UNKNOWN_RESOURCE_REFERENCE`; the directly compiled application demonstrated that mutation in the browser. Use the proven capability form for composite authoring, and qualify the Trading action's own browser-to-effect path during integration.

From this directory, copy `fixture` to an empty directory outside both repositories. Use an installed Chrome executable and a disposable browser profile (the harness creates one). Run the following in PowerShell with the absolute paths set:

```powershell
$proof = (Get-Location).Path
$audit = Join-Path $env:TEMP ("vtrade-proof-" + [guid]::NewGuid())
Copy-Item -LiteralPath "$proof/fixture" -Destination $audit -Recurse
Push-Location $audit
try {
    npm.cmd ci --ignore-scripts --no-audit --no-fund
    node "$proof/inspect-install.mjs" $audit
    npm.cmd run build
    $env:CHROME_BIN = "C:/Program Files/Google/Chrome/Application/chrome.exe"
    node browser.mjs
    node boundary.mjs
    node author.mjs
} finally {
    Pop-Location
}
```

The browser regenerates `stock.json` from the installed renderer. The boundary check passes those descriptors to the installed CLI and compares its output. An attempted secondary run with the desktop's Edge executable exited before opening a page. Rerunning the same build with the documented Chrome executable passed.

To rebuild the archives, restore the exact upstream checkout with `npm ci --ignore-scripts` and run `node pack.mjs <absolute-upstream-checkout>` in a disposable copy of this proof directory. Compare the resulting archives with [installed.json](installed.json) before use. The upstream package license is included in [vendor](fixture/vendor/LICENSE.vict).
