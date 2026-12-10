# VTRADE-008 decision evidence

Base `1495a252f3d55aeac286b5de37052dbb9b83e56c` records the accepted G4 assumptions. This lane adds Trading Kit storage and evidence for the headless simulation.

| Check | Observed in the focused test |
| --- | --- |
| Taken versus observed | A taken record links one accepted pending order. Admission has an empty fill list. A later receipt can fill that order. Decline, detector-backed miss and manual note never invoke the reducer. A refused command keeps its refusal and produces no taken record. |
| Exact decision context | Entries bind account, replay/paper mode, instrument, source ID/revision, timeframe, committed clock, execution/model and captured closed bars. The store refuses incomplete, unordered, out-of-grid and malformed bars. A command that can place an order needs the candle closed at the command clock, and the accepted order must match that candle. Mechanical admission pins the engine run ID, exact script revision, runtime and run inputs. An idle rule preserves its run receipt without a taken decision. |
| Detector authority | A declined or missed opportunity requires a same-scope detector witness and affirmative verification from the consumer's enabled-detector callback. Decline and take require an active opportunity, while missed requires a reached expiry. Settled opportunities refuse a second disposition. |
| Interrupted work | Prepare stores the command and context without changing the committed state. Restart reads pending work without evaluating it. Explicit same-ID retry can recompute an interrupted pure transition. The final compare-and-swap commits its state, receipt and decision as one record. Same-ID retry after success returns the existing result. |
| Storage integrity | Tests inject a throw before prepare, a throw before final persistence, a write whose response is lost, overlapping writers, malformed bytes and deletion while a store is open. Recovered commands produce one fill. Changed data for the same ID refuses. The canonical request preserves own JSON keys. |
| Isolation | Replay and paper use separate keys and exact binding. Both cross-mode commands and opening a ledger under the other scope are refused. A matching command ID can execute once in each independent scope. |

## Reproduce

Run from `packages/trading-kit` with Node 22.23.5 and npm 10.9.9.

```powershell
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
npm.cmd run build
node --test test/g4-decision-evidence.test.mjs
```

The ten focused groups use an injected deterministic reducer and synthetic evidence. Combined integration verifies those storage contracts against the actual simulation engine. The store uses the kit's existing compare-and-swap interface. Use `decisionEvidenceKey(namespace, scope)` to bind a key and `createDecisionEvidenceStore({ port, initialState, capture, apply, verifyOpportunity })` to open it. The consumer's `capture(state)` supplies the visible closed bars. A mechanical rule command carries source text, scalar inputs and the pinned runtime identity. Its `apply` adapter supplies the matching runtime when executing that command.

The storage record includes a SHA-256 integrity check for accidental corruption. Detector verification and selection of the storage port stay with the trusted consumer. Same-context Web Storage supplies synchronous single-writer compare-and-swap. Independent tabs or processes require a backend that guarantees atomic compare-and-swap. A newly opened key with no bytes starts at the supplied initial state. Recovering a ledger deleted before process startup requires restoration of that key. Pending operations are safe to recompute only with a pure, deterministic reducer. The evidence proves local, fixture-based simulation.
