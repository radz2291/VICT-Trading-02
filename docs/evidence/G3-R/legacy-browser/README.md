# Legacy trading browser baseline

At `c52713a2c220ab245a25a4c0fd239793d1d25008` on 10 December 2026, the steward ran the historical [16-step browser walkthrough](../../G3/browser-verify.mjs) against the legacy host with a fresh Chrome profile and generated fixtures. All steps reported success. The [results](browser-results.json) include the actual observed values.

| Journey | Result |
| --- | --- |
| W1 chart | Created and persisted one price level. |
| W2 exploration | Added the SMA, hid and reopened a draft with byte-identical content, and recovered the draft after reload. |
| W3 historical replay | A simulated corrupt record refused the step; after restoration the next step reached 00:30 UTC and cleared the stale refusal. |
| W5 backtest | The reference run produced 36 fills and net −67.80. Identical inputs preserved the run identity. Changing the period changed the identity, editing the draft left saved run bytes intact, and the comparison displayed both identities. The invalid and asynchronous scripts produced explicit refusals. |
| Widths | Both 375 and 768 CSS-pixel viewports had zero horizontal overflow. [Desktop](br-01-desktop-w5.png), [375 px](br-02-narrow-375.png), [768 px](br-03-narrow-768.png). |

The two package builds, host check and production build passed. The legacy Svelte check reported the existing initial-props capture warning on the chart island. The browser recorded one HTTP 404 and the server logged `/favicon.ico`. Browser storage writes were confined to the disposable profile.

To reproduce, install with `npm ci --ignore-scripts` in `packages/chart-workspace`, `packages/trading-kit` and `host`. Build both packages, run `npm run check` and `npm run build` in the host, and serve its built adapter on loopback. Run the linked historical script from a scratch copy, setting its Puppeteer package root to the qualified fixture install, the output directory to an empty scratch directory, and the URL to the running host. This run used port 26319 and automatic browser debugging-port allocation. The walkthrough assertions and user interactions were unchanged.

These captures establish the legacy behavior for comparison. The G3-R replacement requires its own installed-consumer interactions and independent verdict.

## Holding the legacy package versions fixed

The previous host lock resolved both trading packages to editable sibling directories. Installing the new G3-R packages in those directories would also change the legacy comparison app. The legacy host now installs the two archived packages that VTRADE-002 checked, `chart-workspace@0.1.2` and `trading-kit@0.2.2`. Their integrity values are recorded in the host lock. QuickJS remains at 0.32.0.

A fresh offline `npm ci --ignore-scripts` installed both as ordinary package directories. The host check and production build passed. A second fresh-profile walkthrough produced a byte-identical `browser-results.json` to the sibling-directory build, including the overlay pixel count and both run identities. SHA-256 for both files was `570cfb0be6d848f01d2d6b2a4a47990739b6ee562781ad7b37995910be42d9f6`.
