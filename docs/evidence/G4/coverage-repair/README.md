# G0–G4 app coverage repair

The repaired app was independently tested from [14ee7638c59199fe3e8ef88cc8a3d856e04879a8](https://github.com/radz2291/VICT-Trading-02/commit/14ee7638c59199fe3e8ef88cc8a3d856e04879a8). It installs the following local archives, with the existing Foundry artifacts from `55d64f119dfd694bbd4c5031fc4a97862c7e5c8b`.

The [source follow-up](https://github.com/radz2291/VICT-Trading-02/commit/246bb97ec4f8b1634978fba50f0e9deb2540f80d) aligns the Workspace Svelte README and manifest formatting with the tested archive. It also fixes Vite development dependency optimization. The development server passed all 21 G3-R walkthrough checks. All 10 rebuilt production files matched the independently tested preview byte for byte.

| Package | Version | SHA-256 |
| --- | --- | --- |
| Chart Workspace | 0.2.1 | `fbdd7284b737150ca005152ed4152126290c2586d4c887c3b041a9cc74561e88` |
| Trading Kit | 0.4.1 | `61e694ea49b62dd2b3efe7d3655858da9835f31db8c88628bee7eed47eac4119` |
| Workspace Svelte | 0.3.1 | `c832555bc8949a16c89e71d23f11511980fe883fae81482ec64ffc9649cfe7a9` |

## Try the repaired workflows

- **Replay.** Choose **Pick a candle**, click the chart, then **Start replay**. The replay clock begins at the selected candle’s close. The date and candle-time menus provide a keyboard route. Add a level, drag it, edit its note, and use Undo and Redo during replay. Earlier saved drawings retain their recorded values and gain undo history from the first new change.
- **View settings.** Pan or zoom, reload, and confirm the viewport restores. Change the theme or tool panel position. Use **Get chart link** to open the same market, timeframe and range in another window. Switch to **Comparison workspace** to try a second independent workspace.
- **Scripts.** Run an indicator or a script that emits signals. A valid saved chart overlay restores on its matching chart. Earlier runs without chart provenance remain inspectable. Rerun those scripts to produce restorable overlays. Run details show per-bar simulated equity and unfilled orders.
- **Simulation.** Choose a saved Scripts draft under **Mechanical rule** and save the rule. The session keeps the saved source and inputs. Choose **After each candle advance** to run on a deliberately advanced closed candle. After finishing the session, **Start new session** opens a fresh ledger. Reopen completed ledgers with the session selector. Replay and paper use independent ledgers and clocks.

## Steward verification

The exact archives installed and built in a clean directory with Node 22.23.5 and npm 10.9.9. All 46 Trading Kit tests and 26 installed workspace tests passed. Chrome 158.0.8127.108 passed the G3-R walkthrough, both prior G4 browser suites and the new coverage checks.

| Check | Evidence |
| --- | --- |
| Chart viewport, standalone link, independent workspace state, candle picker and replay drawing history | [Script](chart-browser.mjs) · [Receipt](chart-browser.json) |
| Saved RSI, signal-only markers, equity and unfilled orders, exact replay cutoff | [Script](scripts-browser.mjs) · [Receipt](scripts-browser.json) |
| Saved rule source, automatic execution and recovery, new and archived sessions | [Browser check](../../../../packages/workspace-svelte/test/simulation-sessions.browser.mjs) · [Controller tests](../../../../packages/workspace-svelte/test/simulation-controller.test.mjs) |
| G3-R walkthrough | [Receipt](g3-regression.json) |
| G4 order, fill and detector walkthrough | [Receipt](g4-regression.json) |
| G4 interruption, mode isolation, corrupt storage and keyboard checks | [Receipt](g4-adversarial.json) |

Run from the repository root with a built preview, `CHROME_BIN` and `PUPPETEER_MODULE` set. Each browser script accepts the preview URL and optional evidence output directory.

```powershell
node docs/evidence/G4/coverage-repair/chart-browser.mjs http://127.0.0.1:4283/ <output-dir>
node docs/evidence/G4/coverage-repair/scripts-browser.mjs http://127.0.0.1:4283/ <output-dir>
node packages/workspace-svelte/test/simulation-sessions.browser.mjs http://127.0.0.1:4283/
```

## Independent G4 technical rerun

A separate verifier installed the locked app in a fresh worktree and built it in a separate directory. All six Chrome suites passed, including G3-R, both established G4 suites and chart, script and simulation session coverage. At 375 px, the verifier also started 1h and 4h replays from the date and time menus, checked the selected candles’ close times, and stepped without exposing a future candle. The verifier passed 46 Trading Kit tests, 26 tests against installed workspace sources and strict public TypeScript consumption. All three archives repacked byte for byte after the source follow-up.

The [independent scope probe](independent-scope.mjs) refused stale actions and swapped ledgers in both directions. It interrupted an automatic replay rule after the advance had committed. Restarting in paper left replay bytes intact. Retry without rule permission preserved bytes. An authorized retry applied the original command once, with one fill at the opening price of the next complete candle after the gap, including spread and slippage. Paper bytes stayed identical. [Probe receipt](independent-scope.json).

```powershell
node docs/evidence/G4/coverage-repair/independent-scope.mjs apps/trading
```
