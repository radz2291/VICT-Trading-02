# VICT Trading

Open **Simulation** and choose **Replay simulation** for historical practice or **Paper simulation** for a separate generated-fixture account. To start a new simulated replay at a specific candle, choose the candle and start replay before opening Simulation. In either simulation, set quantity, stop and target for a manual ticket, take or decline a detected opportunity, record an observation, or run a bounded mechanical rule. Save rule text or select a saved Scripts draft and choose whether to run it on demand or after each deliberate candle advance. Finish a session to start another and reopen completed sessions from the session selector. Replay and paper retain their own clocks and history.

Run from `apps/trading` on Node 22.23.5 and npm 10.9.9.

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run build
npm.cmd run preview -- --port 4279 --strictPort
```

Open the loopback URL printed by Vite. The chart opens with XAUUSD. Choose EURUSD from the instrument selector or use the 15m, 1h and 4h controls. Add a level at the most recent visible close, or create and move levels on the chart. **Drawings** opens the price and note editor. In **Replay**, use **Pick a candle** and click the chart, or choose a date and candle time from the lists. **Start replay** starts at the selected candle’s close. Drawings and undo/redo work during replay. **Scripts** includes editable indicators, saved plots and signals, and bounded backtests with fills, unfilled orders and an equity curve.

Use **View settings** to change the theme or position of the tool panel, or copy the current chart’s market, timeframe and visible range as a link. Your chart viewport restores after reload. **Primary workspace** and **Comparison workspace** each have their own settings, drawings, scripts and sessions. The consumer injects generated data and Web Storage. The packages handle chart coordination, time aggregation, replay visibility, script/run identity and simulation persistence.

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
