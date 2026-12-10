# VTRADE-003 · Chart workspace

The worker candidate is [`f4e30bdb42b64a6adf992c1c05fbeffdc2d2c45a`](https://github.com/radz2291/VICT-Trading-02/commit/f4e30bdb42b64a6adf992c1c05fbeffdc2d2c45a), built from accepted G3-R baseline `c52713a2c220ab245a25a4c0fd239793d1d25008`. Chrome ran the installed consumer against generated bars and consumer-owned in-memory drawings on 10 December 2026. The [interaction receipt](receipt.json) and [375 px view](two-charts-375.png) accompany the source and lock. G3-R awaits candidate integration and its separate VTRADE-006 verifier.

| Artifact | SHA-256 |
| --- | --- |
| [chart-workspace 0.2.0](../../../../packages/chart-workspace/vict-trading-chart-workspace-0.2.0.tgz) | `3dec8afc86572e8039810c8aef20344a0e79e454b407e4ee846302b89a2e9fed` |
| [workspace-svelte 0.1.0](../../../../packages/workspace-svelte/vict-trading-workspace-svelte-0.1.0.tgz) | `0a3f3740e0aad227744161517157aff545e63613f5d223bb01871f1c6fe49d00` |
| [Installed consumer lock](fixture/package-lock.json) | `8b1ea98c7e84ae9a22e13753f63c53945ce799fbe5ffd7fd900ce29bc510b5ed` |

## Observable behavior

| Requirement | Check and outcome |
| --- | --- |
| Render and control ownership | The standalone Vite consumer imported the packed public exports. The chart engine depends on lightweight-charts 5.0.8. The presentation package exported a specialist descriptor and implementation plus stock `vict.catalog.button@1` fragments. VICT compiled the UI document and dispatched a button click and a chart pointer intent through its declared action. The injected fixture handler called `DrawingWorkspace` through its persistence port. |
| Theme, format and context | Two separately mounted charts displayed generated XAUUSD and EURUSD data. A CSS scope token change produced the exact RGB background `#284563` in the actual canvas. The explicit overlay color survived the change, disappeared when the replay identity differed and returned after restoring its identity. A real EURUSD crosshair displayed the UTC label and five fractional price digits. |
| Drawing lifecycle and refusal | Pointer and stock-button creation both produced levels. Editing a note and price, moving, removing, undoing and redoing preserved the original stored record. A string-array price and a different instrument context returned `INVALID_INPUT` and preserved the level. The host supplies authorization before the package command and applies the persistence operation. Production storage and replay-provenance checks belong to integration. |
| Linked chart context | A link captured source/context, instrument, timeframe and visible UTC bounds. Reopening the zoomed interval selected 1700014400 through 1700036000. A frame refresh and theme update preserved it. The other instrument refused the link. Persisted levels continue to live in the caller's drawing store and can be shared across its views. |
| Independent teardown | Unmounting the first chart removed its canvas and detached its link handle. The second kept its viewport and accepted a further drawing. Remounting the first view at 375 px produced a working chart with its previous records. Chrome reported zero page errors. |
| Limits | The chart supports horizontal price levels and bounded line/area/histogram overlays with optional markers. Levels span market time at their price and retain optional symbol and creation metadata. The TradeX reference includes additional drawing objects, a per-timeframe visibility editor and journal card insertion. Trading's starting repository had no journal implementation. This package exposes a chart context for the consumer's entry. The comparison workflow belongs to G5. |

The canvas internals are opaque to VICT selection. The adapter forwards its root and plot style/ownership targets. The comparison fixture exercises the chart core and layout at two widths. The integrated consumer must still prove its own dialog focus, replay capping, permissions, durable operations, chart-linked run identity and complete product walkthroughs. See the [reference mapping](../baseline-2026-12-10/README.md) for the remaining TradeX UX gaps.

## Reproduce

From this checkout, run `pwsh -NoProfile -File docs/evidence/G3-R/chart/reproduce.ps1`. It creates a fresh external project, installs the lock against local trading and Foundry archives, builds and exercises its production output in Chrome, and prints the temporary project path. Use `-Chrome <path>` for another installed Chrome binary. The Foundry package set is pinned to `55d64f119dfd694bbd4c5031fc4a97862c7e5c8b`. The fixture's trade data and storage are synthetic.

The chart core also passed `npm ci --ignore-scripts`, `npm run check` and `npm run build` in `packages/chart-workspace`. Both packages packed with `npm pack --ignore-scripts`. The checked-in tarballs retain the complete assets used by the external consumer. The working [integration guide](../../../../packages/workspace-svelte/README.md) describes the API and its owner boundaries.
