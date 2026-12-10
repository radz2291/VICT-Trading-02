# VICT Trading

Open **Simulation** and choose **Replay simulation** for historical practice or **Paper simulation** for a separate generated-fixture account. Each account advances one complete candle at a time. Set quantity, stop and target for a manual ticket, take or decline a detected opportunity, record an observation, or run a bounded mechanical rule. Account activity shows the actual simulated orders, fills, costs and decision history. The two clocks and accounts restore separately on reload.

Run from `apps/trading` on Node 22.23.5 and npm 10.9.9.

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run build
npm.cmd run preview -- --port 4279 --strictPort
```

Open the loopback URL printed by Vite. The chart opens with XAUUSD. Choose EURUSD from the instrument selector or use the 15m, 1h and 4h controls. Add a level at the most recent visible close, or create and move levels on the chart. Drawings opens the price and note editor. Replay accepts an optional UTC start, followed by step, play, pause, reset and return-to-current controls. Scripts includes indicator templates, editable JavaScript drafts, bounded backtests, plots, fills, assumptions and run comparison.

The consumer injects two generated datasets, local Web Storage, a namespace, labels and default market. It persists fresh workspace data under `vict.trading.workspace.v1`. It does not load, rewrite or migrate the older host's storage keys. The package-owned chart and trading-kit controllers handle rendering, time aggregation, replay visibility, script/run identity and persistence semantics.

To mount the installed presentation in another Svelte app:

```svelte
<script>
  import { TradingWorkspace } from '@vict-trading/workspace-svelte';
  // instruments contains immutable sourceId, symbol, chronological 15m OHLC bars and price precision.
  let { instruments, storage, namespace } = $props();
</script>

<TradingWorkspace config={{ instruments, storage, namespace, initialSymbol: instruments[0].symbol, initialTimeframe: '15m' }} />
```

Each instance needs its own namespace for isolated persistence. `storage` implements `getItem`, `setItem` and `removeItem`. Optional configuration includes `theme` (`light` or `dark`), `layout` (`side` or `below`), `title`, `sourceLabel`, `permissions`, `configureDocuments`, and `onActionResult`. The declaration transform runs before compilation and can adjust stock labels and compositions. An explicit empty permission list denies all declared operations. The default local configuration grants the known fixture operations. The local host's adapter owns those grants, while VICT compiles the public action-to-resource bindings. This single-user model does not provide remote authentication. See the [product checks](../../docs/evidence/G3-R/consumer/README.md) and [trading UI contract](../../docs/TRADING-UI-COHERENCE-2026-10-31.md).
