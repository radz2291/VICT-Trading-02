import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dataRevision } from '@vict-trading/trading-kit';
import { decisionEvidenceKey } from '@vict-trading/trading-kit/decision-evidence';
import { createSimulationController } from '../src/simulation-controller.js';

const bar = (time, open, high, low, close) => ({
  time,
  open,
  high,
  low,
  close,
});
const instrument = {
  symbol: 'XAUUSD',
  sourceId: 'generated-proof-v1',
  precision: 2,
  minMove: 0.01,
  bars: [
    bar(0, 100, 106, 99, 104),
    bar(1800, 103, 111, 97, 108),
    bar(2700, 108, 112, 101, 110),
    bar(3600, 110, 114, 102, 112),
  ],
};
const take = { side: 'buy', size: 2, stop: 98, target: 110 };

function fixture() {
  const records = new Map();
  let nextId = 0;
  let refuseFinal = false;
  const storage = {
    getItem(key) {
      return records.get(key) ?? null;
    },
    setItem(key, raw) {
      const next = JSON.parse(raw);
      if (refuseFinal && next.ledger?.pending === null) {
        refuseFinal = false;
        throw Error('Fixture interrupted final write');
      }
      records.set(key, raw);
    },
    removeItem(key) {
      records.delete(key);
    },
  };
  return {
    storage,
    open(overrides = {}) {
      return createSimulationController({
        instrument,
        storage,
        namespace: 'scope-id',
        replayStart: 900,
        paperStart: 2700,
        id: () => 'command-' + ++nextId,
        ...overrides,
      });
    },
    refuseNextFinal() {
      refuseFinal = true;
    },
  };
}

async function passes(result) {
  const outcome = await result;
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  return outcome.value;
}

test('replay shows only closed bars, accepted bracket and hand-calculated stop-first fills', async () => {
  const { open, storage } = fixture();
  const controller = open();
  await passes(controller.ready);
  const first = controller.snapshot();
  assert.equal(first.mode, 'replay');
  assert.equal(first.state.asOf, 900);
  assert.equal(
    first.state.scope.sourceRevision,
    await dataRevision(instrument.bars)
  );
  assert.deepEqual(first.frame.bars, [instrument.bars[0]]);
  assert.equal(first.opportunity.detector.id, 'fixture-candle-direction');
  assert.equal(first.opportunity.side, 'buy');
  assert.equal(first.opportunity.detectedAt, 900);
  await passes(controller.setMode('paper'));
  const paperStart = controller.snapshot().state;
  const paperKey = decisionEvidenceKey('scope-id', paperStart.scope);
  const paperBytes = storage.getItem(paperKey);
  assert.equal(paperStart.asOf, 2700);
  assert.notEqual(paperStart.scope.accountId, first.state.scope.accountId);
  await passes(controller.setMode('replay'));
  await passes(controller.take(take));
  const pending = controller.snapshot();
  assert.equal(pending.decisions[0].kind, 'taken');
  assert.equal(pending.decisions[0].opportunity.id, first.opportunity.id);
  assert.equal(pending.state.orders[0].status, 'pending');
  assert.equal(pending.state.fills.length, 0);
  assert.deepEqual(
    pending.frame.levels.map((item) => item.price),
    [98, 110]
  );
  assert.equal(pending.frame.overlays[0].markers[0].text, 'Order queued');
  await passes(controller.advance());
  const after = controller.snapshot();
  assert.equal(after.state.asOf, 2700);
  assert(Math.abs(after.state.cash - 9987.6) < 1e-9);
  assert.deepEqual(
    after.state.fills.map((fill) => [
      fill.fillBarTime,
      fill.fillPrice,
      fill.reason,
    ]),
    [
      [1800, 103.1, 'entry'],
      [1800, 97.9, 'stop-first'],
    ]
  );
  assert(
    after.frame.overlays[0].markers.some(
      (marker) => marker.text === 'stop-first'
    )
  );
  assert.equal(after.frame.levels.length, 0);
  assert.deepEqual(after.frame.bars, instrument.bars.slice(0, 2));
  assert.equal(storage.getItem(paperKey), paperBytes);
  controller.dispose();
  const restored = open({ replayStart: 2700 });
  await passes(restored.ready);
  assert.deepEqual(restored.snapshot().state, after.state);
  assert.deepEqual(restored.snapshot().decisions, after.decisions);
  await passes(restored.setMode('paper'));
  assert.deepEqual(restored.snapshot().state, paperStart);
  restored.dispose();
});

test('actual detector decline, manual note and expired mark never invoke simulator effects', async () => {
  const controller = fixture().open();
  await passes(controller.ready);
  await passes(controller.decline());
  await passes(controller.note('Observed near the fixture open'));
  assert.equal((await controller.decline()).code, 'OPPORTUNITY_UNAVAILABLE');
  await passes(controller.advance());
  await passes(controller.advance());
  await passes(controller.missed());
  const snapshot = controller.snapshot();
  assert.deepEqual(
    snapshot.decisions.map((item) => item.kind),
    ['declined', 'manual-note', 'missed']
  );
  assert.equal(snapshot.decisions[2].opportunity.detectedAt, 2700);
  assert(snapshot.decisions[2].opportunity.expiresAt <= snapshot.state.asOf);
  assert.equal(snapshot.state.orders.length, 0);
  assert.equal(snapshot.state.fills.length, 0);
  controller.dispose();
});

test('paper mechanical decision survives reload and stale queued replay action cannot cross the mode boundary', async () => {
  const { open, storage } = fixture();
  const controller = open();
  await passes(controller.ready);
  const replayKey = decisionEvidenceKey(
    'scope-id',
    controller.snapshot().state.scope
  );
  const original = storage.getItem(replayKey);
  const switchMode = controller.setMode('paper');
  const stale = controller.take(take);
  await passes(switchMode);
  assert.equal((await stale).code, 'SIMULATION_SCOPE_CHANGED');
  await passes(
    controller.runRule({
      scriptSource:
        'function onBar(bar, api) { api.order("buy", api.input("size", 1)); }',
      inputs: { size: 1 },
    })
  );
  const queued = controller.snapshot();
  assert.equal(queued.state.scope.mode, 'paper');
  assert.equal(queued.decisions[0].origin, 'mechanical');
  assert.equal(
    queued.decisions[0].context.run.id,
    queued.receipts[0].ruleRevision.id
  );
  await passes(controller.advance());
  const paper = controller.snapshot();
  assert.equal(paper.state.fills.length, 1);
  assert.equal(paper.state.fills[0].fillPrice, 108.1);
  assert.equal(storage.getItem(replayKey), original);
  controller.dispose();
  const restored = open();
  await passes(restored.ready);
  assert.equal(restored.snapshot().state.fills.length, 0);
  await passes(restored.setMode('paper'));
  assert.deepEqual(restored.snapshot().state, paper.state);
  restored.dispose();
});

test('interrupted final storage leaves known pending command and retries the same ID exactly once', async () => {
  const { open, refuseNextFinal } = fixture();
  const controller = open();
  await passes(controller.ready);
  refuseNextFinal();
  assert.equal((await controller.take(take)).code, 'WRITE_UNCONFIRMED');
  const prepared = controller.snapshot();
  assert.equal(prepared.state.orders.length, 0);
  assert.equal(prepared.decisions.length, 0);
  assert.equal(prepared.pending.command.kind, 'submit');
  const pendingId = prepared.pending.id;
  const restored = open();
  await passes(restored.ready);
  assert.equal(restored.snapshot().pending.id, pendingId);
  await passes(restored.retryPending());
  const committed = restored.snapshot();
  assert.equal(committed.pending, null);
  assert.equal(committed.state.orders[0].commandId, pendingId);
  assert.equal(committed.decisions.length, 1);
  assert.equal((await restored.retryPending()).code, 'SIMULATION_NO_PENDING');
  await passes(restored.advance());
  assert.equal(restored.snapshot().state.fills.length, 2);
  restored.dispose();
  controller.dispose();
});

test('restoring a damaged replay ledger fails closed and leaves the paper ledger usable', async () => {
  const { open, storage } = fixture();
  const controller = open({ replayStart: 1800 });
  await passes(controller.ready);
  assert.equal(controller.snapshot().canSubmit, false);
  assert.equal((await controller.take(take)).code, 'INVALID_CONTEXT');
  const replayKey = decisionEvidenceKey(
    'scope-id',
    controller.snapshot().state.scope
  );
  assert.equal(storage.getItem(replayKey), null);
  await passes(controller.note('Fixture gap'));
  const malformed = '{ "ledger": null }';
  storage.setItem(replayKey, malformed);
  controller.dispose();
  const restored = open();
  assert.equal((await restored.ready).code, 'CORRUPT_LEDGER');
  assert.equal(restored.snapshot().state, null);
  assert.equal(storage.getItem(replayKey), malformed);
  await passes(restored.setMode('paper'));
  assert.equal(restored.snapshot().state.scope.mode, 'paper');
  assert.equal(restored.snapshot().state.asOf, 2700);
  restored.dispose();
});

test('opening paper only never reads or writes replay keys until a deliberate mode switch', async () => {
  const { open, storage } = fixture();
  const accesses = [];
  const traced = {
    getItem(key) {
      accesses.push(key);
      return storage.getItem(key);
    },
    setItem(key, bytes) {
      accesses.push(key);
      storage.setItem(key, bytes);
    },
    removeItem(key) {
      accesses.push(key);
      storage.removeItem(key);
    },
  };
  const controller = open({ initialMode: 'paper', storage: traced });
  await passes(controller.ready);
  assert.equal(controller.snapshot().state.scope.mode, 'paper');
  assert(accesses.length > 0);
  const scopeOf = (key) => JSON.parse(key.replace(/:start$/, ''))[2].mode;
  assert(accesses.every((key) => scopeOf(key) === 'paper'));
  await passes(controller.note('Paper account only'));
  assert(accesses.every((key) => scopeOf(key) === 'paper'));
  accesses.length = 0;
  await passes(controller.setMode('replay'));
  assert.equal(controller.snapshot().state.scope.mode, 'replay');
  assert(accesses.length > 0);
  assert(accesses.every((key) => scopeOf(key) === 'replay'));
  controller.dispose();
});

test('status-only changes reuse the frame and a failed chart observer cannot prevent or duplicate fills', async () => {
  const { open } = fixture();
  const controller = open();
  await passes(controller.ready);
  const frames = [];
  const statuses = [];
  const stopThrowing = controller.view.subscribe((frame) => {
    if (frame.overlays?.length) throw Error('Value is null');
  });
  controller.view.subscribe((frame) => frames.push(frame));
  const stopStatusFailure = controller.subscribe(() => {
    throw Error('Injected status observer failure');
  });
  controller.subscribe((snapshot) => statuses.push(snapshot.status));
  assert.equal(
    controller.snapshot().presentationProblem.code,
    'SIMULATION_OBSERVER_FAILED'
  );
  const first = frames[0];
  await passes(controller.note('Note-only transaction'));
  assert.deepEqual(frames, [first]);
  await passes(controller.take(take));
  assert.equal(frames.length, 2);
  assert.equal(
    controller.snapshot().presentationProblem.code,
    'SIMULATION_CHART_RENDER_FAILED'
  );
  assert.match(
    controller.snapshot().presentationProblem.message,
    /Value is null/
  );
  assert.equal(controller.snapshot().state.orders.length, 1);
  assert.equal(controller.snapshot().pending, null);
  await passes(controller.advance());
  assert.equal(frames.length, 3);
  assert.equal(controller.snapshot().state.fills.length, 2);
  assert.equal(controller.snapshot().pending, null);
  assert(statuses.includes('saving') && statuses.at(-1) === 'ready');
  stopThrowing();
  stopStatusFailure();
  await passes(controller.advance());
  assert.equal(frames.length, 4);
  assert.equal(controller.snapshot().presentationProblem, null);
  assert.equal(controller.snapshot().state.fills.length, 2);
  const restarted = open();
  await passes(restarted.ready);
  assert.equal(restarted.snapshot().state.fills.length, 2);
  assert.equal(restarted.snapshot().state.orders.length, 1);
  restarted.dispose();
  controller.dispose();
});
