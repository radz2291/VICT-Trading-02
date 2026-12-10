import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dataRevision } from '@vict-trading/trading-kit';
import { decisionEvidenceKey } from '@vict-trading/trading-kit/decision-evidence';
import { createSimulationController } from '../src/simulation-controller.js';

test('new replay session preserves its finished ledger and paper, restores latest and reopens history read-only', async () => {
  const { open, storage } = fixture();
  const c = open();
  await passes(c.ready);
  await passes(c.note('First replay note'));
  await passes(c.finish());
  const first = c.snapshot();
  const key = decisionEvidenceKey('scope-id', first.state.scope),
    ledger = storage.getItem(key);
  await passes(c.setMode('paper'));
  await passes(c.note('Paper note'));
  const paper = c.snapshot();
  await passes(c.setMode('replay'));
  await passes(c.newSession({ replayStart: 2700 }));
  const fresh = c.snapshot();
  assert.equal(fresh.session, 2);
  assert.equal(fresh.state.asOf, 2700);
  assert.equal(fresh.state.scope.accountId, first.state.scope.accountId);
  assert.notEqual(fresh.state.executionId, first.state.executionId);
  assert.equal(fresh.decisions.length, 0);
  assert.equal(fresh.state.receipts.length, 0);
  assert.equal((await c.newSession()).ok, false);
  await passes(c.note('Second replay note'));
  await passes(c.selectSession(1));
  assert.equal(c.snapshot().decisions[0].note, 'First replay note');
  assert.equal((await c.note('Cannot mutate archive')).code, 'SESSION_CLOSED');
  assert.equal((await c.newSession()).code, 'SESSION_CLOSED');
  assert.equal(storage.getItem(key), ledger);
  c.dispose();
  const restored = open();
  await passes(restored.ready);
  assert.equal(restored.snapshot().session, 2);
  assert.equal(restored.snapshot().decisions[0].note, 'Second replay note');
  await passes(restored.setMode('paper'));
  assert.deepEqual(restored.snapshot().state, paper.state);
  assert.equal(restored.snapshot().decisions[0].note, 'Paper note');
  restored.dispose();
});

test('failed fresh-session initialization reopens exactly the selected new seed without touching finished evidence', async () => {
  const { open, storage } = fixture();
  const c = open();
  await passes(c.ready);
  await passes(c.finish());
  const key = decisionEvidenceKey('scope-id', c.snapshot().state.scope);
  const old = storage.getItem(key);
  const write = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (key.endsWith(':start')) {
      storage.setItem = write;
      throw Error('Synthetic initialization refusal');
    }
    write(key, value);
  };
  assert.equal((await c.newSession({ replayStart: 2700 })).ok, false);
  c.dispose();
  const next = open({ replayStart: 3600 });
  await passes(next.ready);
  assert.equal(next.snapshot().session, 2);
  assert.equal(next.snapshot().state.asOf, 2700);
  assert.equal(next.snapshot().state.fills.length, 0);
  assert.equal(storage.getItem(key), old);
  next.dispose();
});

test('saved automatic rule survives input mutation, restart, and an interrupted two-phase advance', async () => {
  const { open, refuseNextFinal } = fixture();
  const c = open();
  await passes(c.ready);
  const rule = {
    name: 'Saved entry',
    draftId: 'draft-A',
    scriptSource:
      'function onBar(bar,api){if(!api.state().position) api.order("buy",api.input("units",1));}',
    inputs: { units: 2 },
    automatic: true,
  };
  await passes(c.saveRule(rule));
  rule.name = 'Edited later';
  rule.inputs.units = 10;
  rule.scriptSource = '';
  const denied = await c.advance({ allowRule: false });
  assert.equal(denied.code, 'DATA_UNAUTHORIZED');
  assert.equal(c.snapshot().state.asOf, 900);
  refuseNextFinal();
  assert.equal((await c.advance()).ok, false);
  assert(c.snapshot().pendingRuleStep);
  assert.equal(c.snapshot().state.asOf, 900);
  const stepId = c.snapshot().pending.command.id;
  c.dispose();
  const reopened = open();
  await passes(reopened.ready);
  assert.equal(reopened.snapshot().rule.name, 'Saved entry');
  assert.equal(reopened.snapshot().rule.inputs.units, 2);
  assert.equal(
    (await reopened.retryPending({ allowRule: false })).code,
    'DATA_UNAUTHORIZED',
  );
  await passes(reopened.retryPending());
  const done = reopened.snapshot();
  assert.equal(done.pendingRuleStep, false);
  assert.equal(done.state.asOf, 2700);
  assert.equal(done.state.orders.length, 1);
  assert.equal(done.state.orders[0].size, 2);
  const receiptPin = done.state.orders[0].commandId.split(':')[1];
  assert.equal(done.rulePins[receiptPin].name, 'Saved entry');
  assert.equal(
    done.state.receipts.filter((r) => r.commandId === stepId).length,
    1,
  );
  await passes(reopened.runRule());
  assert.equal(reopened.snapshot().state.orders.length, 1);
  assert.deepEqual(reopened.snapshot().state.receipts, done.state.receipts);
  await passes(reopened.advance());
  assert.equal(reopened.snapshot().state.fills.length, 1);
  assert.equal(reopened.snapshot().state.receipts.at(-1).kind, 'rule-idle');
  await passes(reopened.setMode('paper'));
  assert.equal(reopened.snapshot().rule.automatic, false);
  reopened.dispose();
});

test('interruption after advance before rule admission resumes the same closed candle and durable outcome', async () => {
  const { open, storage } = fixture();
  const c = open();
  await passes(c.ready);
  await passes(
    c.saveRule({
      name: 'Broken guest',
      draftId: null,
      scriptSource:
        'function onBar(bar,api){throw Error("fixture rejection");}',
      inputs: {},
      automatic: true,
    }),
  );
  const original = storage.setItem.bind(storage);
  let failOnce = true;
  storage.setItem = (k, v) => {
    const journal = JSON.parse(v);
    if (failOnce && journal.ledger?.pending?.command.kind === 'rule') {
      failOnce = false;
      throw Error('Synthetic rule admission interruption');
    }
    original(k, v);
  };
  assert.equal((await c.advance()).ok, false);
  assert.equal(c.snapshot().state.asOf, 2700);
  assert.equal(c.snapshot().state.receipts.length, 1);
  assert(c.snapshot().pendingRuleStep);
  c.dispose();
  const restored = open();
  await passes(restored.ready);
  const result = await restored.retryPending();
  assert.equal(result.ok, false);
  assert.match(result.message, /Automatic rule stopped/);
  assert.equal(restored.snapshot().state.asOf, 2700);
  assert.equal(restored.snapshot().state.receipts.length, 1);
  assert.equal(restored.snapshot().rule.automatic, false);
  assert.equal(restored.snapshot().pendingRuleStep, false);
  restored.dispose();
});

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
    await dataRevision(instrument.bars),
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
    [98, 110],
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
    ],
  );
  assert(
    after.frame.overlays[0].markers.some(
      (marker) => marker.text === 'stop-first',
    ),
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
    ['declined', 'manual-note', 'missed'],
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
    controller.snapshot().state.scope,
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
    }),
  );
  const queued = controller.snapshot();
  assert.equal(queued.state.scope.mode, 'paper');
  assert.equal(queued.decisions[0].origin, 'mechanical');
  assert.equal(
    queued.decisions[0].context.run.id,
    queued.receipts[0].ruleRevision.id,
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
    controller.snapshot().state.scope,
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
  const scopeOf = (key) => {
    const parts = JSON.parse(key.replace(/:(start|rule)$/, ''));
    return parts[1] === 'simulation-sessions-v1' ? parts[2] : parts[2].mode;
  };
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
    'SIMULATION_OBSERVER_FAILED',
  );
  const first = frames[0];
  await passes(controller.note('Note-only transaction'));
  assert.deepEqual(frames, [first]);
  await passes(controller.take(take));
  assert.equal(frames.length, 2);
  assert.equal(
    controller.snapshot().presentationProblem.code,
    'SIMULATION_CHART_RENDER_FAILED',
  );
  assert.match(
    controller.snapshot().presentationProblem.message,
    /Value is null/,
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
