# TypeScript consumer check

An external strict NodeNext consumer importing the workspace package's documented subpaths failed on the archive at `29a97cd970a02ba3e6887f659d3dbcad44212159`. TypeScript reported `TS7016` because it could resolve `@vict-trading/workspace-svelte/controllers` only as JavaScript. The root and `/document` resolved in the same check.

The repair adds a declarations entry for `/controllers`. It re-exports the controllers' existing declarations. Comparing extracted archive members showed byte-for-byte equality for all old members except `package.json`. The only manifest difference is the new types target and its existing JavaScript target.

The rebuilt workspace archive SHA-256 is `34d63208649a95018b48632d5b816ce340356a7ba61d4862d4db3ccfa68ebdb1`. Both the product and external fixture locks pin its npm integrity. A fresh external `npm ci --offline --ignore-scripts` succeeded. Copy [the probe](probe.mts) to that consumer's root and run TypeScript 5.9.3 with `--strict --skipLibCheck --noEmit --module nodenext probe.mts`. The check passed without a local alias. It exercises consumer import resolution while skipping type checking inside the installed declaration files.
