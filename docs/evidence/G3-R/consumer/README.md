# G3-R consumer build and product checks

Source and package candidate [22d0675c6d971e8eb6cb5cfef0f101caebc4ec99](https://github.com/radz2291/VICT-Trading-02/commit/22d0675c6d971e8eb6cb5cfef0f101caebc4ec99) includes the chart controller at `c326b5570f1896089fb57dae9c834797e3e63597` and script controller at `25ba069d76e386621c3536a49146d6410e7a72fe`. The installed workspace-svelte 0.2.0 tarball SHA-256 is `3244cb6d38995c242b80c7f99f8e2a1e51657a1399b900b31e5dfa29d018f8f5`. Its npm integrity is `sha512-1LGnzEDYzERkaloHMfM/ylc9aO2TEARVH2HUZWRi5E24XlYYngnEXudNeIliI3zByh8Lc725KowI+B/zxevKFQ==`. The [app lock](../../../../apps/trading/package-lock.json) pins the chart-workspace 0.2.0, trading-kit 0.3.0 and Foundry package artifacts. The [external consumer report](https://github.com/radz2291/VICT-Trading-02/blob/7417c1a63b1a0936d646e3756d65f5b18137f6e8/docs/evidence/G3-R/external-consumer/README.md) pins a second clean installation of these bytes.

## Reproduce

Build and serve the [consumer](../../../../apps/trading/README.md). Start the browser proof in this evidence directory using a separately installed Puppeteer Core 24.43.1 and Chrome. Set `CHROME_BIN` to Chrome's executable and `PUPPETEER_MODULE` to the absolute path of Puppeteer's ESM entry, or resolve `puppeteer-core` from this script's package search path.

```powershell
node smoke.mjs http://127.0.0.1:4279 .
```

Node 22.23.5 and npm 10.9.9 installed the app with a clean offline `npm ci` from the populated dependency cache. Vite 6.4.3 produced a production build. Its entry bundle was 1,290.73 kB before compression and 346.94 kB gzipped, with a chunk-size advisory. Sandbox WASM assets are bundled for local loading. There are 2,023 generated base bars per instrument. The [recorded Chrome run](smoke.json) contains 21 product checks and zero page errors.

| Journey | Observations |
| --- | --- |
| Workspace | Opening chart showed individual recent candles. Market switched from XAUUSD to EURUSD and the stock 1h toggle exposed its pressed state. The saved drawing note and selected market survived reload. Invalid price input produced a visible refusal and left the stored bytes identical. [Desktop chart](chart-desktop.png) |
| Blind replay | A chosen UTC start entered historical mode. Stepping advanced the clock, play advanced it again, pause and return-to-current controls worked. Underlying isolation and aggregation use the separately tested kit. |
| Script development | Added an SMA, saved its name, ran it, edited the source, hid the editor, and recovered the saved changes on reopening. The edited script emitted a signal and a simulated fill. Changed inputs generated a second persisted run and the comparison displayed. [Desktop script workspace](scripts-desktop.png) |
| Narrow layout | Exercised Scripts and Close panel, checked document width after responsive chart resizing, and verified that the chart precedes the scrollable script tools at [768 px](scripts-768.png) and [375 px](scripts-375.png). |

The initial October host and earlier evidence remain intact. An interim consumer built but exposed a Svelte render loop on a blank frame. The final package isolates the synchronous chart subscription and no longer reads its own label while initializing it. External testing also repeated the original failed-write scenario and the recovery path. Browser captures demonstrate synthetic local single-user data. This is builder and integration evidence. VTRADE-006 owns the independent gate verdict.
