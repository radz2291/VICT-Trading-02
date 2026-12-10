# VTRADE-002 · G3-R baseline

The old host returns four incomplete candles on the generated XAUUSD fixture. The installed Trading Kit supports 15m, 1h and 4h. G3-R should unify the existing intervals under its required-slot rule and display an explicit unavailable state for unsupported choices.

| Check | Result on 10 December 2026 |
| --- | --- |
| Provenance | Clean trading base `02cd34d9ae6c2d65351e9bd525feb7d0fc67de68`, matching `origin/main` at intake on DESKTOP-5HC7EQV. Last independently verified G3 candidate `842122b03ccb5d923ce810689ab3ba37d3fff32b`. |
| Same-input red proof | Generated 2,023 native 15m bars, clock at last close. Host/kit H1 counts 506/505, H4 counts 127/124. Full output matched the [preserved audit result](../ownership-audit/results.json) field for field. The harness labels its October source baseline. Git diff confirmed the fixture generator and the kit clock, data and types were unchanged from that baseline. |
| Public trading packages | Installed the two checked-in archives outside this checkout with npm 10.9.9, Node 22.23.5 and lifecycle scripts disabled. Checked the consumer lock integrity against each archive, then imported the root entry point. [Observed exports and digests](installed.json). |
| Selected replacement | Owner selected `apps/trading` and Foundry source `55d64f119dfd694bbd4c5031fc4a97862c7e5c8b` for qualification. The old host’s five direct VICT dependencies are on `0.4.0-rc.1`. The selected source needs its own installed catalog, package closure, native-action and lock evidence from the orchestrator. This report covers the trading baseline. |

## Reproduce

Run from the trading checkout. The temporary consumer installs the archived packages by absolute path. The script validates the npm integrity values and exercises the runtime boundary. A first exploratory probe passed an empty source to the kit and hit its non-empty-source validation before the timeframe test. The checked probe uses a single closed bar as a positive control.

```powershell
node docs/evidence/G3-R/ownership-audit/reproduce.mjs
$auditDir = Join-Path $env:TEMP ("vtrade-baseline-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $auditDir | Out-Null
Set-Content -LiteralPath (Join-Path $auditDir 'package.json') -Value '{"name":"baseline-inspection","private":true,"type":"module"}'
$chartPack = (Resolve-Path packages/chart-workspace/vict-trading-chart-workspace-0.1.2.tgz).Path
$kitPack = (Resolve-Path packages/trading-kit/vict-trading-trading-kit-0.2.2.tgz).Path
npm.cmd install --prefix $auditDir --ignore-scripts --no-audit --no-fund $chartPack $kitPack quickjs-emscripten@0.32.0
if ($LASTEXITCODE) { throw 'Baseline install failed' }
node docs/evidence/G3-R/baseline-2026-12-10/inspect-installed.mjs (Join-Path $auditDir 'package.json')
```

At 04:00 UTC on 5 January, the old host includes a 3/4-slot H1 candle and a 15/16-slot H4 candle. At 00:00 and 04:00 UTC on 8 January it includes two 12/16-slot H4 candles. The kit excludes all four. These are gaps in a generated fixture, independent of any broker history.

## Ownership and storage

| Surface | Existing public behavior and next owner |
| --- | --- |
| `@vict-trading/chart-workspace@0.1.2` | Chart controller and overlays, drawing workspaces, validation, storage port. Chart theme/format/viewport and lifecycle belong here or in reusable workspace bindings. Chart package depends on lightweight-charts 5.0.8. |
| `@vict-trading/trading-kit@0.2.2` | Capped clock/data queries, replay session, provenance, hashing, script sandbox and bounded backtest. The legacy install used QuickJS 0.32.0. Kit owns time semantics, immutable run identity and durable draft/run rules. |
| Reusable presentation | Baseline contains neither a workspace-presentation package nor an installed consumer of one. Package the trading compositions, instance-scoped chart/replay/script coordination and supported coarse VICT actions here. |
| Fresh consumer | `apps/trading` supplies config, routes, fixture selection and a separately named storage namespace. Keep the legacy host available as a behavior oracle. Its keys are `g1.levels.v1`, `g1.workspace.v1`, `g2.replay.v1`, `g3.scripts.v1` and `g3.runs.v1`. Seed synthetic legacy bytes for preservation checks; keep actual user records outside this work. Migration/import would require a separate decision. |

## TradeX interaction reference

Source inspection of the desktop working tree at head `28535b63c35143d3d64e994ca6c2e117db0c259e`. Several relevant files had local edits. The observations cover that working tree. No browser, server, live feed, broker or account was opened for this comparison.

| Interaction | Observation and implication for G3-R |
| --- | --- |
| Symbol | Typing on the chart opens search; results show instrument and available source, arrow keys move selection, Enter opens, Escape dismisses. The shell carries instrument, source ticker and timeframe to the chart and covers stale candles during a switch. In the consumer, preserve the active timeframe when supported and label load/empty/failure against the selected symbol. |
| Timeframe | The picker separates favorites and available intervals by source, and closes when a user clicks the adjacent chart. Desktop MT5 lists D1/W1, non-MT5 defaults include D1 and omit W1. A source switch may normalize an unsupported interval to M1 in TradeX. The VICT consumer must expose its restricted supported list and report unsupported requests explicitly. |
| Chart context | The Vela adapter switches drawing context with the symbol. The Lightweight adapter cancels stale history responses and replaces series when the selected market changes; its load path clears drawings. VICT’s own W1 walkthrough requires saved price-anchored drawings to survive switching away and back. Preserve per-symbol ownership, overlay identity and visible time through compatible changes. |

Local reference paths: `hub/hub.html`, `hub/symbol_search.js`, `hub/timeframes.js`, `hub/timeframes.py`, `hub/vela.html`, `hub/lightweight.html`. No TradeX assets, code or data are dependencies.

## Calendar boundary

Installed `TF_SECONDS` is exactly 900, 3,600 and 14,400 seconds for the three existing intervals. An actual kit data session accepts the 15m control and refuses both `1d` and `1w`. The baseline kit aligns its intraday buckets on UTC boundaries and requires every base slot by the clock. TradeX’s labels and estimated seconds do not establish a historical provider session calendar. FTMO/MT5 parity is unverified.

If a separate scope later admits day/week bars, its data contract needs a named provider/instrument calendar and revision, timezone with DST, session open/close and trading-date ownership, explicit first weekly session, scheduled closures and breaks, required base slots, and bar availability at close. A weekly Unix-epoch multiple begins Thursday UTC and cannot establish a provider week. Verify a non-UTC close, scheduled closure versus genuinely missing slot, unfinished daily and weekly buckets, and a poisoned future bar against an independent synthetic oracle before claiming support.

This baseline establishes the regression to correct and the package interfaces that already ship. G3-R implementation and independent gate verdict are pending.
