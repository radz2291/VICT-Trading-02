# G3-R independent verification · VTRADE-006

**PASS WITH NON-BLOCKING FINDINGS** at `3834ae1570d6deadc7d98ff2585ef25cc039a20d`, on 10 December 2026. Independent checkout `codex/vtrade-006-verification` on DESKTOP-5HC7EQV. GitHub `origin/codex/vtrade-001-g3r` resolved to that exact candidate. Node 22.23.5, npm 10.9.9, Vite 6.4.3, TypeScript 5.9.3 and fresh Chrome 158.0.8127.108 profiles.

The owner accepted VTRADE-005 before this run. The prior checkout `29a97cd970a02ba3e6887f659d3dbcad44212159` passed the browser exercise but the public `workspace-svelte/controllers` subpath could not resolve declarations in a strict NodeNext consumer. The new archive adds its declaration entry and updates both lock integrities. The strict installed consumer import probe now passes for the root, controllers and document entries. The latest package install and affected interaction receipts below exercise the repaired bytes. [Type repair and probe](../public-types/README.md)

## D-007 ownership dispositions

| Finding | Owner and evidence |
| --- | --- |
| R-01 market time | **Trading Kit.** The installed required-slot oracle compared all OHLC values and timestamps from the same 2,023-bar XAUUSD source. Current, replay and backtest agreed at 2,023, 505 and 124 actual bars for 15m, 1h and 4h. The 1 incomplete hourly and 3 incomplete four-hour legacy buckets were excluded. Poison changed the unrestricted results while historical observations stayed equal. [Market-time proof](../market-time/README.md) |
| R-02 drafts, scripts and run persistence | **Trading Kit and Workspace Svelte.** Verified storage ownership, ordered writes and refusal in installed package tests and bounded script UX in Chrome. The historical/current run-context checks hid inaccessible results while preserving saved records. |
| R-03 replay scheduling and context | **Trading Kit and Workspace Svelte.** An explicit historical start at 12:00 UTC stepped to 13:00 UTC after switching to hourly bars. Reload restored the instant and bytes exactly. Active playback stopped writing when the mount was removed for 1.45 seconds. Remount restored historical mode and the other mount retained its own bytes. [Keyboard receipt](keyboard.json) · [Lifecycle receipt](scoped-theme-playback.json) |
| R-04 chart drawing and controls | **Chart Workspace and Workspace Svelte.** A real canvas pointer/crosshair reported UTC with two-place quote formatting. A pointer click created an anchored price level. Edited and reopened bytes matched. Stock controls handled keyboard timeframes, instrument selection and invalid input. |
| R-05 overlays, runs and chart isolation | **Workspace Svelte coordinates Chart Workspace.** An actual script plot added a canvas subpane. Moving to earlier replay removed that subpane and hid the current run. Installed controller tests exercised plot-origin and session comparison. Two external instances retained separate settings, drawings and namespaces. |
| R-06 host role | **Product identity and injected transport only.** `apps/trading/src/main.js` supplies fixture instruments, precision, title, initial selection and browser-backed get/set/remove transports. The generator creates raw 15m inputs without aggregating them. Workspace Svelte ships panels, command handlers, scheduling and drawing behavior. The legacy package references remain fixed to the archived versions. |
| R-07 native boundary | **Workspace Svelte's compiled document and public application ports.** Repeated a canonical label edit against the actual renderer. Its renamed control still wrote the requested drawing. Denied grant, invalid price and storage refusal left existing bytes unchanged. The exact Foundry qualification repeated catalog, authoring and allowed/refused action checks. Mutation handling and single-user authorization are scoped to the local `ApplicationDataAdapter`. Composite YAML authoring qualified capability calls and refused its unsupported resource declaration form. [Foundry qualification](../foundry/README.md) |

## Exit and UI coherence matrix

| Criterion | Verdict and direct observations |
| --- | --- |
| G3-R ownership | PASS. The ownership table accounts for all seven findings. The thin app consumes public exports. The legacy comparison remains unchanged and passed a fresh check, build and 16 browser steps with a byte-identical receipt SHA-256 of `570cfb0be6d848f01d2d6b2a4a47990739b6ee562781ad7b37995910be42d9f6`. |
| G3-R reuse | PASS. Chart Workspace, Trading Kit and Workspace Svelte repacked byte-identically. The external npm project installed 152 locked packages and built by stock Vite in an empty directory outside both source repositories. Its two generated metals, theme/layout and injected Web Storage exercise public mount/configuration. |
| G3-R isolation | PASS. Active playback unmount and reload, dual mounts, overlay lifecycle and independent scheduler/namespace tests passed. |
| G3-R market consistency | PASS. Required slots, missing intervals, cap and both historical perturbations passed. Daily and weekly remain unavailable under the accepted intraday fixture scope. |
| G3-R persistence | PASS. Delayed commit, throwing or refused write, overlapping actions, unreadable records, recovery and reload were exercised by installed unit tests and actual browser actions. Five synthetic legacy keys stayed byte-identical. The original app loaded the fixed old archives. The scopes do not imply a data migration or browser multi-writer atomicity. |
| G3-R experience | PASS. All 21 fresh product browser steps passed, plus seven adversarial pointer/keyboard/replay/overlay scenarios. At 375 and 768 px the chart remained usable while the script pane was visible. [Product](product-browser.json) · [Keyboard](keyboard.json) · [375 px](keyboard-375.png) · [768 px](keyboard-768.png) |
| G3-R VICT seam | PASS within the accepted public-port scope. Tested permission, contract and domain refusal with preserved bytes. Package-owned drawing/replay/backtest mechanics stay outside the per-bar VICT dispatch. |
| G3-R proportional verification | PASS. 26/26 kit tests and 8/8 installed workspace controller tests. New and legacy production builds succeeded. Fresh Foundry fixture confirmed 80 catalog components, stock browser control, native mutation denial and installed composite capability authoring. |
| D-008 C1 single foundation | PASS. Public VICT controls, canonical compilation and shared theme surfaced in the real app. The only specialist chart rendered via the documented VICT descriptor, scoped canvas and declared drawing intent. |
| D-008 C2 theming | PASS. The two external themes reported distinct surfaces. A live scoped palette and typography mutation set the actual canvas pixel to `#f9baf4` and the plot to 22px monospace. The stock portal remained inside its workspace with the same altered surface and font, sibling styling and saved drawing bytes preserved. Dark drawing button contrast measured 13.30:1. |
| D-008 C3 format and context | PASS. XAUUSD and EURUSD rendered two- and five-place quotes. Real crosshair output used UTC. Overlay pane disappeared from the earlier replay, and current run details were hidden there. |
| D-008 C4 layout | PASS. The external fixture mounted side and below arrangements. On the product at 375 and 768 px the chart preceded the panel and there was no horizontal overflow. The stock select opened and closed in its own workspace. |
| D-008 C5 interactions | PASS. Pointer create/crosshair, keyboard select, Enter actions, Escape draft save and close, restart, mobile Add level and denial were exercised with actual DOM interactions. |
| D-008 C6 canonical continuity | PASS. The changed source label reached a normally rendered, functional stock control. The exact runtime exposed truthful permission/input and write refusals. |
| D-008 C7 reuse and isolation | PASS. External Vite consumer uses only public package imports and supplied data/storage/settings. One replay continued until unmount, left its bytes unchanged while absent and resumed the saved context when remounted. |
| D-008 C8 core regression | PASS. Market oracle, crosshair/precision, pointer price level, visible overlay addition and removal under replay, exact run comparison and deterministic results passed. |

## Artifacts and reproduction

| Artifact | SHA-256 |
| --- | --- |
| `@vict-trading/chart-workspace@0.2.0` | `3dec8afc86572e8039810c8aef20344a0e79e454b407e4ee846302b89a2e9fed` |
| `@vict-trading/trading-kit@0.3.0` | `d28ab112b381ca4eafbbf8839288d91dc93c7d67e853a549bd91ac5ac1f5e5b7` |
| `@vict-trading/workspace-svelte@0.2.0` | `34d63208649a95018b48632d5b816ce340356a7ba61d4862d4db3ccfa68ebdb1` |
| External consumer lock | `e7ba1f2d416d0e01ff4dd9c52fac57f2ca4c6acd98e1285e35f037023e87f72a` |

- New product. Run `npm ci --offline --ignore-scripts`, `npm run build` and `npm run preview -- --port 4278 --strictPort` in `apps/trading`, with a warmed cache. Set `CHROME_BIN` and `PUPPETEER_MODULE` to Chrome and the absolute Puppeteer Core 24.43.1 ESM entry. From the repository root run `node docs/evidence/G3-R/consumer/smoke.mjs http://127.0.0.1:4278 <scratch>` and `node docs/evidence/G3-R/independent/keyboard.mjs http://127.0.0.1:4278 <scratch>`.
- External fixture. Run [the replayable PowerShell setup](../external-consumer/reproduce.ps1). Copy [the additional scoped browser probe](scoped-theme-playback.mjs) to its printed temporary consumer path and run it there with `CHROME_BIN` set. [External receipt](external-consumer.json)
- Archive checks. In each of the chart and kit packages run `npm ci --offline --ignore-scripts`, `npm run check` and `npm run build`, then run `npm pack --pack-destination <scratch> --ignore-scripts` in each of the three package directories. Compare the delivered SHA-256 values. Run `node --test test/g3.test.mjs` from the kit package and [the installed market check](../market-time/README.md). Copy the three workspace test files under the fresh external install's `node_modules/@vict-trading/workspace-svelte/test/` and pass those explicit files to `node --test`.
- Type resolution. Copy the [probe](../public-types/probe.mts) to the external npm root and run TypeScript 5.9.3 with `--strict --skipLibCheck --module nodenext --noEmit`. All three imports resolved in the archive install. Installed dependency implementation declarations were out of scope for this import probe.
- Foundry and legacy. Repeat [the pinned Foundry fixture](../foundry/README.md) and [the archival legacy baseline](../legacy-browser/README.md) with their own installs and warmed caches. For legacy use a scratch copy of its harness with current Puppeteer location, a unique temporary output directory and loopback port 4288.

## Findings carried forward

- Vite emitted the chunk-size advisory on the product and the external fixture. Both builds and fresh browser checks succeeded. The external entry is approximately 347 kB gzip plus lazy script assets. No loading-performance budget was accepted for this slice.
- The legacy reference carries its known Svelte initial-props warning and favicon 404. Its 16-step JSON matched the previous legacy result byte for byte. The new browser runs reported zero page errors.
- Dark and light workspace layouts passed the targeted theme checks. Several small buttons and readouts retain explicit UI font sizes, and chart accessibility is bounded to the visible stock alternatives and readout. Canvas internals remain outside canonical document authoring.
- The tested permissions are local browser adapter grants. The supplied Web Storage uses one writer per key. Broker or multi-user authority, real orders, package publication, data migrations and live market data remain outside this accepted stage.

No G4 work or authority is inferred from this verdict. G4 requires the accepted next-stage handoff.
