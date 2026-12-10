# VTRADE-009 workspace simulation controller

The reusable Workspace Svelte controller opens one generated instrument and timeframe with separate replay and paper clocks, accounts, streams and evidence keys. Each first open pins the start, fixture horizon and fill assumptions. Later opens restore each ledger using that binding even if the caller's main replay cursor has moved. The source revision hashes the generated input bars. The chart consumes the kit's capped frame for the selected simulation clock.

| Installed-package check | Readout |
| --- | --- |
| Replay and bracket | A known missing slot was skipped. The next complete bar filled two units at 103.10 and hit both protection levels. Stop-first exited at 97.90. Cash rounded to 9,987.60. Chart bracket levels, pending admission marker and actual stop-first receipt agreed with engine state. Paper bytes remained unchanged. |
| Detector authority | The built-in fixture detector identifies the direction of a complete non-flat candle. Decline with active evidence, note and an explicit expired miss yielded three typed decisions and zero orders or fills. |
| Paper and stale intent | A queued replay action was refused after switching to paper. A real QuickJS rule, its pinned run identity and one fill were restored independently. Replay bytes remained unchanged. |
| Storage interruption | A refused final write left a visible pending ID and zero committed orders or decisions. After reopening, explicit retry recovered that ID, one accepted order and the subsequent two bracket fills. |
| Corrupt storage and close-only capture | Replay corruption was reported without replacing its bytes. Paper could still open. Submission during a missing closing slot was refused before writing. |
| Lazy account opening | Opening in paper and recording a note touched only paper keys. A deliberate switch opened the separate replay account. |
| Rendering fault isolation | Status-only changes reused the same frame. An injected chart subscriber reproduced the sparse-overlay error without blocking another chart subscriber, durable order admission, or the two expected bracket fills. A fresh mount restored one order and two fills. |

The fixture advances only when the selected simulation receives an advance command. Its paper seed is independent from the historical replay seed. The separate chart draws receipt-derived levels and markers. Scope and clock changes invalidate queued commands at the controller boundary. Metadata and decisions use the injected storage and retain its same-context single-writer assumptions.

## Reproduce

Use Node 22.23.5, npm 10.9.9 and a standalone folder outside the repository. Place `packages/trading-kit/vict-trading-trading-kit-0.4.0.tgz` in its `vendor/`, the workspace package's `src/simulation-controller.js` and `src/view.js` in its `src/`, and [the test](../../../../packages/workspace-svelte/test/simulation-controller.test.mjs) in its `test/`. Set `"type": "module"` and declare `@vict-trading/trading-kit` at `file:vendor/vict-trading-trading-kit-0.4.0.tgz` and `svelte` at 5.57.0. Run `npm install --ignore-scripts --no-audit --no-fund` and `node --test test/simulation-controller.test.mjs`.

The seven groups passed against the exact kit archive SHA-256 `353b5a321b5f03c968610e991a7d163511316fe2c77bf3e28dc431eadab00592`. A strict NodeNext TypeScript 5.9.3 probe checked the controller methods and snapshot. These checks cover the headless presentation controller. The native VICT action and browser evidence are recorded on the primary VTRADE-009 lane.
