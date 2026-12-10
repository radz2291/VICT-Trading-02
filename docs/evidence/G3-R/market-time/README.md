# VTRADE-004 · Trading Kit market time and durable script workspaces

Trading Kit `0.3.0` builds from source revision `8176793b12b7eb176067ec03d7ecbceb0ad8c7d9` on the qualified Trading base `c52713a2c220ab245a25a4c0fd239793d1d25008`. The package has a headless root and an injected Web Storage adapter at `/storage`. The [archive receipt](artifact.json) records SHA-512, contents of the public API and dependency identity. The 59,771-byte archive packed twice with SHA-256 `d28ab112b381ca4eafbbf8839288d91dc93c7d67e853a549bd91ac5ac1f5e5b7`. Node 22.23.5 and npm 10.9.9 installed it in a clean external consumer alongside 0.2.2 under a separate alias.

| Tested claim | Result |
| --- | --- |
| Required base slots | Independent UTC bucket enumeration on all 2,023 original generated XAUUSD bars matched every current, replay and backtest OHLC and timestamp. Counts were 2,023 at 15m, 505 at 1h, and 124 at 4h. The legacy host included one additional hourly bucket and three additional four-hour buckets. [Original red proof](../ownership-audit/results.json) · [New measurements](observed.json) |
| Missing and unfinished data | A completed slot gap had exact bounds once its resumption was visible. Until then the end remained open. A forming H1 with no missing base slot stayed absent without a fabricated gap. Backtest terminal gap evidence uses the requested cutoff even when the last complete H1 ended earlier. |
| Poisoned future | The prior G3 independent oracle reran from the installed archive. All three supported timeframes matched every checked bar on the committed poison pair and variant C, stayed isolated before the variant D mutation, and matched the required-slot counts for the gapped fixture. The naive full-history calculation responded to future changes. The harness checks the individual rows because its historical summary omits a derived potency field. [Nine oracle rows](poison.json) |
| Identity | The complete old/new hand-calculated run compared equal, including identity `50fc18824d6693e7437b041fed0f2419759c07791866bedefd4ca1fc52cfff05`, trades, plots, statistics and evidence. On an additional historical query with a cutoff one second after a candle opened, 0.2.2 returned counts `[1,2]` and 0.3.0 returned `[0,1]`. Explicit earlier guest requests now go through the recorded closed-bar query. Runs using that changed path, or whose final gap evidence changes, receive the deterministic engine suffix `+closed-cutoff.1` and corresponding run and fill IDs. Legacy records load with their original contents. [Identity pair](observed.json) |
| Durable state | A delayed draft write exposed only the prior snapshot. A queued change after an exception rebased on committed bytes. An intervening external write caused a CAS refusal and survived. Explicit reload recovered. A refused run append created no visible result, a pending append stayed invisible until commit, and deleting the draft preserved exact run bytes. An independent instance restored the last successful records, including the legacy v1 shape. Delayed/refused replay restoration, symbol and step persistence, corruption refusal and reset were checked. [Harness](verify.mjs) |
| Package boundary | No UI imports or framework dispatch per bar. The consumer supplies the market cutoff, runtime, namespaced storage, draft IDs and edit/finish timestamps. Built-in moving-average template source is preserved. Package check/build passed and 17 selected legacy domain regressions passed. |

The included adapters target standard Web Storage with one writer context per key. Atomics across tabs or processes require a suitable port or a shared lock. Persisted draws and replay transports remain scoped to a symbol-bound port. The legacy host stays available as the reference; the new consumer can use the corrected APIs when VTRADE-005 assembles it. Browser UX and an independent G3-R gate verdict belong to the integration and verification tickets.

## Daily and weekly readiness

Both `1d` and `1w` explicitly refused. The source provides synthetic UTC intraday bars and has no approved historical provider calendar. There is no verified FTMO/MT5 daily or weekly parity. Admitting these periods requires a pinned session/calendar revision, timezone and DST, trading-date ownership, weekly first session, scheduled closures and breaks, and distinct missing versus unfinished slot evidence. [Accepted baseline and counterexamples](../baseline-2026-12-10/README.md)

## Reproduce

From the Trading checkout in PowerShell, use the delivered archives and the external consumer's [lock](consumer/package-lock.json).

```powershell
$proof = (Resolve-Path 'docs/evidence/G3-R/market-time').Path
$pkg = (Resolve-Path 'packages/trading-kit').Path
$outside = Join-Path $env:TEMP ('vtrade-004-' + [guid]::NewGuid())
New-Item -Path "$outside/vendor" -Type Directory -Force | Out-Null
Copy-Item -Path "$proof/consumer/*.json" -Destination $outside
Copy-Item -LiteralPath "$pkg/vict-trading-trading-kit-0.3.0.tgz","$pkg/vict-trading-trading-kit-0.2.2.tgz" -Destination "$outside/vendor"
npm.cmd ci --prefix $outside --ignore-scripts --no-fund --no-audit
node "$proof/verify.mjs" $outside
node "$proof/poison.mjs" $outside
```

To repack, run `npm ci --ignore-scripts`, `npm run check`, `npm run build` and `npm pack --pack-destination <empty-directory>` in `packages/trading-kit` and compare the archive with the receipt.
