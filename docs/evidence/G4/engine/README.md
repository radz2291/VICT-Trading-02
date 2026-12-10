# VTRADE-007 simulated execution

The kit exposes a deterministic replay or paper simulation scoped to an account, stream, symbol, timeframe and immutable source revision. Each branch uses the same explicit market-time input and holds its own snapshot, commands and receipts. The generated fixtures and the local QuickJS rule runner establish the supported behavior. The app supplies immutable, licensed or generated candles and a version identifier that changes when those candle bytes change.

| Claim | Evidence |
| --- | --- |
| Pending decisions use the next complete candle | Decision after the first 15-minute close queues two units. A missing 15-minute slot and the following unfinished bar produce zero fills. Once the next available bar closes, the engine records its opening fill. |
| Stops and targets | A gap through the stop uses the opening price. An opening quote through a target establishes that the target qualified first and the fill uses the target price. If both levels are reached later in one candle with no observed order, the stop wins. Long and short cases are tested. |
| Exact simulation costs | Entry open 103 yields a two-unit buy at 103.10. Stop 98 yields a two-unit sale at 97.90. Two flat commissions of 1 produce starting cash 10,000 → 9,987.60 and a flat position. |
| Clock and mode authority | Replay and paper reject each other's commands and persisted accounts in both directions. A paper tick leaves replay time unchanged. A decision requires the committed clock and a complete candle at that clock. |
| Restart and retries | JSON-round-tripped snapshots accept identical retries by returning the prior receipt and current state. A conflicting reuse of the command identifier is refused. Explicit finish at the horizon marks a still-pending order unfilled. |
| Mechanical replay | A real kit QuickJS rule receives a closed-prefix view and the as-of ledger position. Buy and sell fills agree exactly with the existing backtest on overlapping inputs. Mutating future candles preserves the earlier rule receipt and identity. The serializable rule command pins the runtime version and retries its idle receipt idempotently. |

## Boundary

The simulated engine records occupancy and cost in price units, using finite numbers as the existing backtest does. It allows one pending order and one protected net position at a time. Attach protection when opening a flat position. Subsequent intent can reduce or close a protected position. At the next candle's open, a previously queued order is applied before that candle is examined for protective exits. Tick order inside the candle is unknown, and this proof models fills only after the complete candle is visible.

Use one engine scope and snapshot stream in each mode. A paper clock advances through explicit fixture commands. The rule adapter replays the deterministic guest over the closed prefix for computation, supplies the committed local book at each close, and submits only the newest complete candle's intent. The immutable receipt pins rule inputs, runtime and closed data identity. The source revision identifier is supplied by the dataset owner, and the engine privately copies the supplied candle sequence.

VTRADE-008 owns durable command reconciliation. This report covers VTRADE-007's headless engine and preserves the existing G3 backtest identity for unchanged inputs. Product presentation is outside this checkpoint.

## Reproduce

From `packages/trading-kit`:

```powershell
npm.cmd ci --offline --ignore-scripts --no-audit
npm.cmd run check
npm.cmd run build
node --test test/g3.test.mjs test/g4-simulation.test.mjs
```

The warmed npm cache contains the locked G3 build dependencies. Use a regular `npm ci` where a fresh online install is needed.
