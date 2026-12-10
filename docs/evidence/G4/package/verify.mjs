import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createQuickJsScriptRuntime,
  readMarketFrame,
  runBacktest,
} from '@vict-trading/trading-kit';
import * as previous from 'trading-kit-g3';
import { createSimulation } from '@vict-trading/trading-kit/simulation';
import { createDecisionEvidenceStore } from '@vict-trading/trading-kit/decision-evidence';

// Two generated 15m candles with the middle slot missing. The second candle
// touches both protective levels. All price arithmetic is checked independently.
const first = Date.UTC(2026, 0, 5) / 1000;
const bars = [
  { time: first, open: 100, high: 102, low: 99, close: 101 },
  { time: first + 1800, open: 103, high: 110, low: 95, close: 105 },
];
const start = first + 900;
const horizon = first + 2700;
const replay = {
  mode: 'replay',
  accountId: 'fixture-replay-account',
  streamId: 'fixture-replay-stream',
  symbol: 'XAUUSD',
  timeframe: '15m',
  baseTimeframe: '15m',
  sourceId: 'generated-gap-fixture',
  sourceRevision: 'v1',
};
const paper = {
  ...replay,
  mode: 'paper',
  accountId: 'fixture-paper-account',
  streamId: 'fixture-paper-stream',
};
const fill = {
  model: 'next-bar-open',
  spread: 0.1,
  slippage: 0.05,
  commission: 1,
  startingCash: 10000,
};
const capture = (state) => ({
  bars: readMarketFrame({
    source: { bars },
    rules: {
      symbol: state.scope.symbol,
      baseTimeframe: state.scope.baseTimeframe,
    },
    asOf: state.asOf,
    granularity: state.scope.timeframe,
  }).bars,
});

function assertOutcome(outcome) {
  assert(outcome.ok, JSON.stringify(outcome));
  return outcome.value;
}

const engine = createSimulation({
  scope: replay,
  sourceBars: bars,
  start,
  horizon,
  fill,
});
const other = createSimulation({
  scope: paper,
  sourceBars: bars,
  start,
  horizon,
  fill,
});
const order = {
  id: 'take-1',
  scope: replay,
  clock: start,
  kind: 'submit',
  order: { side: 'buy', size: 2, stop: 98, target: 108 },
};
assert.equal(
  engine.apply(engine.initialState(), { ...order, scope: paper }).ok,
  false
);
assert.equal(other.apply(other.initialState(), order).ok, false);

let bytes = null;
let failCommit = false;
const port = {
  read() {
    return bytes;
  },
  compareAndSwap(expected, next) {
    if (bytes !== expected) return false;
    if (failCommit && JSON.parse(next).ledger.pending == null) {
      throw new Error('Simulated interruption before atomic commit');
    }
    bytes = next;
    return true;
  },
};
const store = () =>
  createDecisionEvidenceStore({
    port,
    initialState: engine.initialState(),
    capture,
    apply: (state, command) => engine.apply(state, command),
  });
const incomplete = createDecisionEvidenceStore({
  port,
  initialState: engine.initialState(),
  capture: () => ({ bars: [] }),
  apply: (state, command) => engine.apply(state, command),
});
assert.equal((await incomplete.execute(order, { kind: 'taken' })).ok, false);
assert.equal(bytes, null);

let writer = store();
let admission = assertOutcome(await writer.execute(order, { kind: 'taken' }));
assert.equal(admission.receipt.reason, 'order-queued');
assert.equal(admission.receipt.fills.length, 0);
let snapshot = assertOutcome(await writer.load());
assert.equal(snapshot.decisions.length, 1);
assert.equal(snapshot.state.fills.length, 0);
assert.deepEqual(snapshot.decisions[0].context.bars, [bars[0]]);

const gap = {
  id: 'advance-gap',
  scope: replay,
  kind: 'advance',
  clock: first + 1800,
};
assert.equal(assertOutcome(await writer.execute(gap)).receipt.fills.length, 0);
const advance = {
  id: 'advance-next-closed',
  scope: replay,
  kind: 'advance',
  clock: horizon,
};
failCommit = true;
assert.equal((await writer.execute(advance)).ok, false);
const pendingBytes = bytes;
writer = store();
const recovery = assertOutcome(await writer.load());
assert(recovery.pending);
assert.equal(recovery.state.fills.length, 0);
assert.equal(bytes, pendingBytes);

failCommit = false;
const result = assertOutcome(await writer.execute(advance)).receipt;
assert.deepEqual(
  result.fills.map((entry) => entry.reason),
  ['entry', 'stop-first']
);
assert.deepEqual(
  result.fills.map((entry) => entry.fillBarTime),
  [bars[1].time, bars[1].time]
);
for (const [index, expected] of [103.1, 97.9].entries()) {
  assert(Math.abs(result.fills[index].fillPrice - expected) < 1e-9);
  assert.equal(result.fills[index].commission, 1);
}
const saved = bytes;
const restarted = store();
const again = assertOutcome(await restarted.execute(advance)).receipt;
assert.deepEqual(again, result);
assert.equal(bytes, saved);

snapshot = assertOutcome(await restarted.load());
assert.equal(snapshot.pending, null);
assert.equal(snapshot.decisions.length, 1);
assert.equal(snapshot.state.fills.length, 2);
assert.equal(snapshot.state.position, 0);
assert(Math.abs(snapshot.state.cash - 9987.6) < 1e-9);

const runtime = createQuickJsScriptRuntime();
const rule = {
  id: 'paper-rule-1',
  scope: paper,
  clock: start,
  kind: 'rule',
  scriptSource:
    "function onBar(bar, api) { if (api.bars().bars.length === 1) api.order('buy', 1); }",
  inputs: {},
  runtime: { kind: runtime.kind, version: runtime.version },
};
let paperBytes = null;
let ruleCalls = 0;
const paperStore = () =>
  createDecisionEvidenceStore({
    initialState: other.initialState(),
    capture,
    port: {
      read: () => paperBytes,
      compareAndSwap(previous, next) {
        if (previous !== paperBytes) return false;
        paperBytes = next;
        return true;
      },
    },
    apply(state, command) {
      if (command.kind === 'rule') {
        ruleCalls += 1;
        return other.applyRuleCommand(state, command, runtime);
      }
      return other.apply(state, command);
    },
  });
const queuedRule = assertOutcome(await paperStore().execute(rule)).receipt;
assert.equal(queuedRule.orders[0].origin, 'rule');
assert(queuedRule.ruleRevision?.id);
assert.equal(queuedRule.fills.length, 0);
assert.deepEqual(
  assertOutcome(await paperStore().execute(rule)).receipt,
  queuedRule
);
assert.equal(ruleCalls, 1);
const paperAdvance = {
  id: 'paper-advance',
  scope: paper,
  kind: 'advance',
  clock: horizon,
};
const paperReceipt = assertOutcome(
  await paperStore().execute(paperAdvance)
).receipt;
assert.equal(paperReceipt.fills.length, 1);
assert.equal(paperReceipt.fills[0].fillBarTime, bars[1].time);
assert.equal(bytes, saved);

const hand = JSON.parse(
  readFileSync(
    new URL('./hand-calculated-fixture.json', import.meta.url),
    'utf8'
  )
);
const options = {
  symbol: hand.symbol,
  baseTimeframe: hand.baseTimeframe,
  timeframe: hand.timeframe,
  fromTime: hand.fromTime,
  toTime: hand.toTime,
  scriptSource: hand.scriptSource,
  inputs: hand.inputs,
  fill: hand.fill,
  sourceBars: hand.bars,
};
const before = await previous.runBacktest({
  ...options,
  runtime: previous.createQuickJsScriptRuntime(),
});
const after = await runBacktest({
  ...options,
  runtime: createQuickJsScriptRuntime(),
});
assert.deepEqual(after, before);
assert.equal(after.trades.length, 6);

console.log(
  JSON.stringify(
    {
      modeIsolation: 'replay and paper refuse each other’s commands',
      durableDecisionCount: snapshot.decisions.length,
      gapFillCount: 0,
      recovery:
        'read-only restart; same command resumes pending commit and later replay is byte-idempotent',
      simulatedFills: result.fills.map(({ reason, fillPrice, commission }) => ({
        reason,
        fillPrice,
        commission,
      })),
      finalCash: snapshot.state.cash,
      mechanicalPaper: {
        ruleCalls,
        ruleId: queuedRule.ruleRevision.id,
        fills: paperReceipt.fills.length,
      },
      retainedBacktest: {
        identity: after.identity.id,
        fills: after.trades.length,
        exactResult: true,
      },
    },
    null,
    2
  )
);
