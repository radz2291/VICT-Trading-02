import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkspaceController } from '../src/workspace-controller.js';
import { createSimulationController } from '../src/simulation-controller.js';
import { decisionEvidenceKey } from '@vict-trading/trading-kit/decision-evidence';

const bars = Array.from({ length: 40 }, (_, i) => ({
  time: i * 900,
  open: i + 2,
  high: i + 4,
  low: i + 1,
  close: i + 3,
}));
const instruments = [
  { symbol: 'A', bars, sourceId: 'synthetic-a', precision: 2, minMove: 0.01 },
  {
    symbol: 'B',
    bars: bars.map((b) => ({ ...b, high: b.high + 1 })),
    sourceId: 'synthetic-b',
    precision: 3,
    minMove: 0.001,
  },
];
function setup() {
  const bytes = new Map(),
    tasks = new Map();
  let seq = 0,
    refuseWrites = false,
    refuseReads = false;
  const storage = {
    getItem(key) {
      if (refuseReads) throw Error('fixture read refused');
      return bytes.get(key) ?? null;
    },
    setItem(key, value) {
      if (refuseWrites) throw Error('fixture write refused');
      bytes.set(key, value);
    },
    removeItem(key) {
      if (refuseWrites) throw Error('fixture removal refused');
      bytes.delete(key);
    },
  };
  const scheduler = {
    setTimeout(fn) {
      tasks.set(++seq, fn);
      return seq;
    },
    clearTimeout(id) {
      tasks.delete(id);
    },
  };
  return {
    bytes,
    storage,
    tasks,
    open: (namespace = 'test') =>
      createWorkspaceController({ instruments, storage, namespace, scheduler }),
    writes: (value) => {
      refuseWrites = !value;
    },
    reads: (value) => {
      refuseReads = !value;
    },
    async tick() {
      const [id, fn] = tasks.entries().next().value;
      tasks.delete(id);
      await fn();
    },
  };
}
function check(r) {
  assert.equal(r.ok, true, JSON.stringify(r));
}
const frameOf = (c) => c.snapshot().frame;
const draftIntent = (c, kind, fields) =>
  JSON.stringify({
    ...Object.fromEntries(
      ['symbol', 'timeframe', 'contextId'].map((k) => [k, frameOf(c)[k]])
    ),
    kind,
    ...fields,
  });

test('two namespaces, persisted instrument/timeframe, guarded drawing operations and undo/redo', async () => {
  const f = setup(),
    a = f.open('one'),
    b = f.open('two');
  check(await a.ready);
  check(await b.ready);
  check(await a.addLevel(5));
  const id = a.snapshot().selectedId;
  check(await a.editLevel(5.75, 'marked'));
  check(await a.draw(draftIntent(a, 'move', { id, price: 6.25 })));
  assert.equal(a.snapshot().selectedLevel.note, 'marked');
  assert.equal(b.snapshot().levels.length, 0);
  const old = draftIntent(a, 'remove', { id });
  check(await a.setSymbol('B'));
  assert.equal(a.snapshot().levels.length, 0);
  assert.equal((await a.draw(old)).code, 'INVALID_INPUT');
  check(await a.addLevel());
  check(await a.setTimeframe('4h'));
  assert.equal((await a.setTimeframe('1d')).code, 'UNSUPPORTED_TIMEFRAME');
  const fresh = f.open('one');
  check(await fresh.ready);
  assert.equal(fresh.snapshot().symbol, 'B');
  assert.equal(fresh.snapshot().timeframe, '4h');
  assert.equal(fresh.snapshot().levels.length, 1);
  check(await a.setSymbol('A'));
  check(await a.draw(draftIntent(a, 'select', { id })));
  check(await a.removeLevel());
  assert.equal(a.snapshot().levels.length, 0);
  check(await a.undo());
  assert.equal(a.snapshot().levels[0].price, 6.25);
  check(await a.redo());
  assert.equal(a.snapshot().levels.length, 0);
  assert.equal((await fresh.addLevel(100)).code, 'STALE_RECORD');
  a.dispose();
  b.dispose();
  fresh.dispose();
});

test('replay stays clock-capped through interval changes, playback, refusal, restart and explicit return', async () => {
  const f = setup(),
    c = f.open();
  check(await c.ready);
  check(await c.addLevel(12));
  const currentCtx = c.getScriptContext();
  check(await c.startReplay(7200));
  assert.equal(c.snapshot().levels.length, 0);
  assert.equal(c.getScriptContext().sourceBars.length, bars.length);
  assert.notEqual(c.getScriptContext().contextId, currentCtx.contextId);
  assert.equal(frameOf(c).bars.at(-1).time, 6300);
  check(await c.addLevel(10));
  assert.equal(c.snapshot().selectedLevel.creationInstant, 7200);
  check(await c.setTimeframe('1h'));
  assert.equal(frameOf(c).bars.length, 2);
  check(await c.playReplay());
  assert.equal(f.tasks.size, 1);
  await f.tick();
  assert.equal(c.snapshot().instant, 10800);
  assert.equal(frameOf(c).bars.length, 3);
  check(await c.pauseReplay());
  assert.equal(f.tasks.size, 0);
  f.writes(false);
  const before = [...f.bytes];
  assert.equal((await c.stepReplay()).ok, false);
  assert.equal(c.snapshot().instant, 10800);
  assert.deepEqual([...f.bytes], before);
  f.writes(true);
  c.dispose();
  const restarted = f.open();
  assert.equal(frameOf(restarted).bars.length, 0);
  check(await restarted.ready);
  assert.equal(restarted.snapshot().instant, 10800);
  assert.equal(restarted.snapshot().mode, 'replay');
  assert.equal(restarted.snapshot().levels[0].price, 10);
  assert.equal(restarted.snapshot().playing, false);
  check(await restarted.returnToCurrent());
  assert.equal(restarted.snapshot().mode, 'current');
  assert.equal(restarted.snapshot().levels[0].price, 12);
  check(await restarted.resetReplay());
  assert.equal((await restarted.restoreReplay()).code, 'NO_SESSION');
  restarted.dispose();
});

test('failed initialization cannot reveal current bars or overwrite unreadable storage; recovery is explicit', async () => {
  const f = setup();
  f.bytes.set(JSON.stringify(['test', 'workspace', 1]), 'corrupt');
  const c = f.open();
  assert.equal((await c.ready).code, 'READ_FAILED');
  assert.equal(frameOf(c).bars.length, 0);
  assert.equal((await c.addLevel(20)).ok, false);
  assert.equal([...f.bytes.values()][0], 'corrupt');
  f.bytes.clear();
  check(await c.restoreReplay());
  assert(frameOf(c).bars.length > 0);
  f.reads(false);
  assert.equal((await c.addLevel(20)).code, 'READ_FAILED');
  assert.equal(c.snapshot().levels.length, 0);
  assert.equal(f.bytes.size, 0);
  f.reads(true);
  f.writes(false);
  assert.equal((await c.addLevel(20)).code, 'WRITE_REFUSED');
  assert.equal(c.snapshot().canUndo, false);
  c.dispose();
});

test('ordered overlapping writes and timer disposal preserve frame and drawing ownership', async () => {
  const f = setup(),
    c = f.open();
  check(await c.ready);
  const outcomes = await Promise.all([
    c.addLevel(10),
    c.addLevel(12),
    c.undo(),
    c.redo(),
  ]);
  outcomes.forEach(check);
  assert.deepEqual(
    c
      .snapshot()
      .levels.map((x) => x.price)
      .sort((a, b) => a - b),
    [10, 12]
  );
  check(await c.startReplay(900));
  check(await c.playReplay());
  f.writes(false);
  await f.tick();
  assert.equal(c.snapshot().status, 'failed');
  assert.equal(c.snapshot().playing, false);
  assert.equal(c.snapshot().instant, 900);
  assert.equal(f.tasks.size, 0);
  f.writes(true);
  check(await c.playReplay());
  assert.equal(f.tasks.size, 1);
  c.dispose();
  assert.equal(f.tasks.size, 0);
  assert.equal((await c.stepReplay()).code, 'DISPOSED');
});

test('candle start uses the selected aggregate close and preserves account records', async () => {
  const f = setup(),
    c = f.open();
  const simulation = createSimulationController({
    instrument: instruments[0],
    storage: f.storage,
    namespace: 'test',
    replayStart: 900,
    paperStart: 2700,
    id: () => 'first-decision',
  });
  check(await simulation.ready);
  check(await simulation.take({ side: 'buy', size: 1 }));
  assert.equal(simulation.snapshot().decisions[0].kind, 'taken');
  const ledger = decisionEvidenceKey('test', simulation.snapshot().state.scope);
  const ledgerBytes = f.bytes.get(ledger);
  assert.ok(ledgerBytes);
  check(await c.ready);
  const switching = c.setTimeframe('1h');
  const staleClick = c.startReplayFromCandle(0);
  check(await switching);
  assert.equal((await staleClick).code, 'CANDLE_UNAVAILABLE');
  const before = [...f.bytes];
  for (const time of [null, NaN, '0', 900, 36000]) {
    assert.equal(
      (await c.startReplayFromCandle(time)).code,
      'CANDLE_UNAVAILABLE'
    );
  }
  assert.deepEqual([...f.bytes], before);
  check(await c.startReplayFromCandle(3600));
  assert.equal(c.snapshot().instant, 7200);
  assert.deepEqual(
    frameOf(c).bars.map((b) => b.time),
    [0, 3600]
  );
  const activeBytes = [...f.bytes];
  assert.equal((await c.startReplayFromCandle(0)).code, 'ACTIVE_REPLAY');
  assert.deepEqual([...f.bytes], activeBytes);
  assert.equal(f.bytes.get(ledger), ledgerBytes);
  simulation.dispose();
  c.dispose();
});

test('replay edits, chart moves, deleting and persistent undo/redo retain their own context', async () => {
  const f = setup(),
    c = f.open();
  check(await c.ready);
  check(await c.addLevel(22));
  check(await c.startReplayFromCandle(900));
  check(await c.addLevel(9));
  const id = c.snapshot().selectedId;
  check(await c.stepReplay());
  check(await c.editLevel(10, 'observation'));
  check(await c.draw(draftIntent(c, 'move', { id, price: 11 })));
  assert.equal(c.snapshot().selectedLevel.note, 'observation');
  check(await c.removeLevel());
  f.writes(false);
  assert.equal((await c.undo()).ok, false);
  assert.deepEqual(c.snapshot().levels, []);
  f.writes(true);
  check(await c.undo());
  assert.equal(c.snapshot().canRedo, true);
  c.dispose();
  const reopened = f.open();
  check(await reopened.ready);
  const restored = reopened.snapshot().levels[0];
  assert.deepEqual(
    [
      restored.price,
      restored.note,
      restored.creationInstant,
      restored.creationStep,
    ],
    [11, 'observation', 1800, 1]
  );
  check(await reopened.redo());
  assert.deepEqual(reopened.snapshot().levels, []);
  check(await reopened.undo());
  check(await reopened.undo());
  assert.equal(reopened.snapshot().levels[0].price, 10);
  check(await reopened.returnToCurrent());
  assert.deepEqual(
    reopened.snapshot().levels.map((l) => l.price),
    [22]
  );
  reopened.dispose();
});

test('a candle cannot be selected inside a gap or a partially formed aggregate', async () => {
  const f = setup();
  const c = createWorkspaceController({
    storage: f.storage,
    namespace: 'gap',
    initialTimeframe: '1h',
    instruments: [
      {
        ...instruments[0],
        bars: bars.slice(0, 11).filter((b) => b.time !== 4500),
      },
    ],
  });
  check(await c.ready);
  assert.deepEqual(
    frameOf(c).bars.map((b) => b.time),
    [0]
  );
  for (const openTime of [3600, 7200])
    assert.equal(
      (await c.startReplayFromCandle(openTime)).code,
      'CANDLE_UNAVAILABLE'
    );
  assert.equal(f.bytes.size, 0);
  check(await c.startReplayFromCandle(0));
  assert.equal(c.snapshot().instant, 3600);
  c.dispose();
});
