# External Trading Workspace consumer

This fixture installs the same published-in-repository archives as `apps/trading` in a separate npm project. It mounts the workspace through its public Svelte export and supplies two generated metals, different quote precision, injected Web Storage adapters, two layout options, separate themes and independent namespaces. It changes the silver drawing button through the reusable VICT declaration before compilation.

The Chrome harness checks that the custom instruments render with prices, and that the renamed stock control still saves a drawing. It challenges isolation with an injected failed write and a separate missing-grant attempt. It compares saved bytes, retries the failed operation, unmounts one workspace while exercising the other and verifies reload plus preservation of five synthetic legacy keys. It switches timeframes and steps the replay clock before returning to current fixtures. It also checks horizontal overflow at 375 and 768 pixels and contrast on the dark drawing action.

On the interim consumer at `09694daa7c17ad4d8dfb8cad372e10a0930dcaaa`, the refused write preserved storage but the chart produced a Svelte update-depth error and the warning did not paint. The chart subscription fix was first retested on archive SHA-256 `31e9fe3565972d917eb90516d2593888887e7930040121d137f782a209fe1066`. That build rendered the storage refusal with the chart intact and recovered on retry. Its dark stock drawing button measured 2.01:1 contrast against its fill. The final harness requires at least 4.5:1.

## Reproduce

The final run used source `22d0675c6d971e8eb6cb5cfef0f101caebc4ec99` and workspace archive SHA-256 `3244cb6d38995c242b80c7f99f8e2a1e51657a1399b900b31e5dfa29d018f8f5`. A fresh `npm ci --offline --ignore-scripts` installed 152 packages using [lock SHA-256 `12e3239f`](fixture/package-lock.json). Chrome passed every assertion and reported zero page errors. The dark drawing action measured 13.30:1. [Browser receipt](browser-receipt.json) · [Desktop](external-desktop.png) · [375 px](external-phone.png).

Run `./reproduce.ps1` from this directory with Node 22.23.5, npm 10.9.9 and Chrome. It copies only the fixture files and the app's pinned package archives to a fresh directory outside the repository. It installs with the fixture lock, builds and runs the Chrome harness against a loopback preview.
