# G3-R package integration

On 10 December 2026 the steward tested the integrated package sources at `8d577b9818a9750067b2e645ef17b391c0fe85c4`. The chart workstream is [20b5da9](https://github.com/radz2291/VICT-Trading-02/commit/20b5da9dc1b8bd664750b9f75f387b270509b8c2) and the market-time workstream is [b29dd95](https://github.com/radz2291/VICT-Trading-02/commit/b29dd95a55a6e5465dc550f6beea9ea91f9cd3db).

The external fixture installed `chart-workspace@0.2.0`, `workspace-svelte@0.1.0`, `trading-kit@0.3.0` and the eight qualified Foundry archives together. All three trading modules resolved to ordinary installed package directories. The [combined lock](consumer/package-lock.json) SHA-256 is `36f7c444b6466b98bf8a7e18659f2c34ab9d91d8a6d14654a96fd5e2b10e007b`.

The fixture passed two synthetic instruments through the kit's `readMarketFrame`. For each it provided 91 source bars, set market time to the opening of the 91st bar, and required 90 closed bars before mounting the chart. Chrome exercised stock-button and pointer creation, edit/move/remove/undo/redo, context and type refusals, theme changes, viewport restoration, replay overlay suppression, separate teardown and remount at 375 px. The browser reported zero page errors. [Browser receipt](browser.json) · [375 px capture](two-charts-375.png).

The separate [market-time verification](../market-time/README.md) was repeated from a clean offline install. Its observed output and all nine poison-future rows matched the worker's checked-in JSON. The fixture proved 505 complete hourly candles and 124 complete four-hour candles for the historical R-01 inputs.

Run `./reproduce.ps1` from this directory on Windows to repeat the combined install, production build and Chrome checks using the committed archives. It prints the disposable consumer path. The observed build emitted a 321.27 kB gzipped JS chunk and four WebAssembly assets from the QuickJS dependency. Initial page transfer size was not measured.

VTRADE-005 owns the product consumer in `apps/trading`. VTRADE-006 owns the independent G3-R verdict for that assembled candidate.
