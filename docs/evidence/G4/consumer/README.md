# VTRADE-009 · installed simulation desk

Product candidate `988661ccae2072968229b48cd6790d58714a7c49` connects the reusable simulation controller to the qualified stock VICT controls and the chart in `apps/trading`. The application injects a generated XAUUSD/EURUSD dataset and local storage. The W4 and W6 proofs below exercise the installed packages through the product's ordinary UI.

| Installed archive | Version | SHA-256 |
| --- | --- | --- |
| `@vict-trading/workspace-svelte` | 0.3.0 | `ca7484318b7354345e7c0213b625d47b02eb66226ca069c5d8400bf4010eeb22` |
| `@vict-trading/trading-kit` | 0.4.0 | `353b5a321b5f03c968610e991a7d163511316fe2c77bf3e28dc431eadab00592` |

The application lock pins the SHA-512 integrity of both archives, chart-workspace 0.2.0 and the Foundry packages from the qualified `55d64f1` source. The local host checks compiled resource, operation, grant and string-contract bindings before calling the real controller. Mutations pass the displayed mode, account, source revision, execution identity and clock through a scope check. The kit acknowledges the durable journal. Fixtures assume one writer per storage context.

| Product path | Browser observation |
| --- | --- |
| Historical replay | Declined a current direction detector, advanced one complete candle, took the next detector's buy with stop and target, and observed two queued chart lines. The next complete candle produced one entry and a stop-first exit, with original intent, fills, position and costs visible. |
| Decision evidence | Wrote a separate manual observation. Recorded a detector-backed expired opportunity. On returning from paper and on reload, four replay decisions restored at epoch `1767574800`. |
| Paper fixture | The separate clock started at `1770081300` with zero orders and decisions. The bounded QuickJS rule queued an order, then the next completed candle filled it. Its account, receipt, chart viewport and marker followed paper independently from replay. |
| Refusal and recovery | Quantity zero preserved all storage bytes. A deliberately damaged paper seed was refused and preserved while the healthy replay account remained directly selectable. |
| Pointer and keyboard | Chrome exercised native controls at 1440, 768 and 375 px. Keyboard candle advance updated the selected account clock. The narrow layouts fitted the viewport. The existing G3-R browser suite exercised all 21 market, drawing, replay, script and comparison checks on the same build. |

The [browser receipt](smoke.json) identifies the browser and observations. The [queued replay bracket](replay-bracket.png), [paper rule](paper-rule.png), [tablet](paper-768.png), and [phone](paper-375.png) captures show those interactions. See the [controller failure and restart tests](../workspace-simulation-controller/README.md) for same-ID recovery, exact fills and isolated presentation faults.

## Reproduce

Use Node 22.23.5, npm 10.9.9, Chrome and Puppeteer Core 24.43.1. Set `CHROME_BIN` to Chrome's executable and `PUPPETEER_MODULE` to Puppeteer's ESM entry point when it is installed outside this checkout.

```powershell
cd apps/trading
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
npm.cmd run build
npm.cmd run preview -- --port 4291 --strictPort
```

From the repository root in a second terminal, run the probes in fresh browser profiles. An offline install uses the populated npm cache.

```powershell
node docs/evidence/G4/consumer/smoke.mjs http://127.0.0.1:4291 "$env:TEMP/vtrade-g4-browser"
node docs/evidence/G3-R/consumer/smoke.mjs http://127.0.0.1:4291 "$env:TEMP/vtrade-g3-regression"
```

The 1.34 MB uncompressed main JavaScript chunk triggers Vite's existing advisory. This is builder evidence. Gate disposition and owner acceptance are recorded separately.
