import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const entry = process.env.VTRADE_SCRIPT_ENTRY
  ? pathToFileURL(process.env.VTRADE_SCRIPT_ENTRY)
  : new URL('../src/script-controller.js', import.meta.url);
const { createScriptController } = await import(entry.href);
const bars = Array.from({ length: 60 }, (_, i) => ({
  time: i * 900,
  open: 10 + i,
  close: 11 + i,
  high: 12 + i,
  low: 9 + i,
}));

function transport() {
  const values = new Map();
  let reject = false;
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (reject) throw Error('Synthetic write refusal');
      values.set(key, value);
    },
    fail(on) {
      reject = on;
    },
  };
}
function mounted(storage, namespace = 'test') {
  const listeners = new Set();
  let market = {
    symbol: 'X',
    timeframe: '15m',
    asOf: 54000,
    mode: 'current',
    contextId: 'sourceA-current-54000',
    sourceBars: bars,
    baseTimeframe: '15m',
  };
  let overlays = [];
  const workspace = {
    getScriptContext: () => market,
    snapshot: () => ({
      frame: {
        ...market,
        bars: market.sourceBars.filter((b) => b.time + 900 <= market.asOf),
        overlays,
      },
    }),
    setOverlays(items) {
      overlays = items;
      for (const fn of listeners) fn(workspace.snapshot());
    },
    subscribe(fn) {
      listeners.add(fn);
      fn(workspace.snapshot());
      return () => listeners.delete(fn);
    },
  };
  let seq = 0,
    time = 1000;
  const controller = createScriptController({
    workspace,
    storage,
    namespace,
    id: () => 'd' + ++seq,
    now: () => ++time,
  });
  return {
    controller,
    workspace,
    change(patch) {
      market = { ...market, ...patch };
      for (const fn of listeners) fn(workspace.snapshot());
    },
    overlay: () => overlays,
    subscriptions: () => listeners.size,
  };
}
function ok(outcome) {
  assert(outcome.ok, JSON.stringify(outcome));
  return outcome.value;
}

test('draft storage, pending editor failure, reopen, and isolated mounts', async () => {
  const storage = transport(),
    a = mounted(storage);
  const c = a.controller;
  ok(await c.ready);
  ok(await c.add('SMA'));
  const first = c.snapshot().buffer;
  assert.equal(first.name, 'SMA 1');
  assert.equal(c.snapshot().dirty, false);
  ok(c.edit({ name: 'Edited' }));
  assert.equal(c.snapshot().drafts[0].name, 'SMA 1');
  storage.fail(true);
  assert.equal((await c.hide()).code, 'PORT_ERROR');
  assert(c.snapshot().dirty && c.snapshot().editorOpen);
  storage.fail(false);
  ok(await c.hide());
  assert.equal(c.snapshot().editorOpen, false);
  ok(c.open());
  assert.equal(c.snapshot().buffer.name, 'Edited');
  const b = mounted(storage, 'other');
  ok(await b.controller.ready);
  assert.equal(b.controller.snapshot().drafts.length, 0);
  const restored = mounted(storage);
  ok(await restored.controller.ready);
  assert.equal(restored.controller.snapshot().buffer.name, 'Edited');
  ok(await c.add('EMA'));
  ok(await c.remove());
  assert.equal(c.snapshot().drafts.length, 1);
  c.dispose();
  assert.equal(a.subscriptions(), 0);
  assert.equal((await c.save()).code, 'DISPOSED');
  b.controller.dispose();
  restored.controller.dispose();
});

test('saved indicator runs, exact comparison, signals and refused inputs', async () => {
  const a = mounted(transport()),
    c = a.controller;
  ok(await c.ready);
  ok(await c.add('RSI'));
  ok(await c.run({ inputs: '{"period":3}', rangeBars: 24 }));
  const first = c.snapshot().selectedRun;
  assert.equal(first.status, 'succeeded');
  assert.deepEqual(first.plots.rsi3.slice(0, 3), [null, null, null]);
  assert.equal(first.plots.rsi3.at(-1), 100);
  assert.equal(a.overlay()[0].spec.pane, 'sub');
  const otherId = ok(await c.run({ inputs: { period: 6 }, rangeBars: 24 }));
  assert.notEqual(first.id, otherId);
  const comparison = ok(c.compare(first.id, otherId));
  assert(comparison.changedFields.includes('inputs'));
  const ledger = JSON.stringify(c.snapshot().runs);
  assert.equal((await c.run({ inputs: '{' })).code, 'INVALID_INPUT');
  assert.equal(
    (await c.run({ inputs: { period: [3] } })).code,
    'INVALID_INPUT'
  );
  assert.equal(JSON.stringify(c.snapshot().runs), ledger);
  ok(await c.add('Script'));
  ok(
    c.edit({
      source:
        "function onBar(b,a){a.plot('price',b.close);a.plotSignal('high',b.close>=60);}",
    })
  );
  ok(await c.run({ rangeBars: 5 }));
  assert.equal(a.overlay()[0].markers.length, 5);
  assert.equal(a.overlay()[0].points.length, 5);
  const archive = c.snapshot().selectedRun.id;
  ok(c.edit({ source: 'function onBar() { throw Error("invalid idea"); }' }));
  const failed = await c.run();
  assert.equal(failed.ok, false);
  assert.equal(c.snapshot().selectedRun.status, 'failed');
  assert.deepEqual(a.overlay(), []);
  ok(c.selectRun(archive));
  assert.equal(a.overlay()[0].points.length, 5);
  c.dispose();
  assert.deepEqual(a.overlay(), []);
});

test('earlier chart never exposes future/current results, comparisons or overlays', async () => {
  const storage = transport(),
    a = mounted(storage),
    c = a.controller;
  ok(await c.ready);
  ok(await c.add('Script'));
  const current = ok(await c.run({ rangeBars: 12 }));
  ok(c.compare(current, current));
  const full = c.snapshot().selectedRun;
  assert.equal(full.barTimes.at(-1), 53100);
  const actualReplay = {
    mode: 'replay',
    asOf: 9000,
    contextId: 'sourceA-replay-9000',
  };
  a.change(actualReplay);
  assert.deepEqual(c.snapshot().runs, []);
  assert.equal(c.snapshot().selectedRun, null);
  assert.equal(c.snapshot().comparison, null);
  assert.deepEqual(a.overlay(), []);
  assert.equal(c.selectRun(current).ok, false);
  const replay = ok(await c.run({ rangeBars: 5 }));
  const old = c.snapshot().selectedRun;
  assert.equal(old.toTime, 9000);
  assert.equal(old.barTimes.at(-1), 8100);
  assert(a.overlay()[0].points.every((pt) => pt.time < 9000));
  const poisoned = bars.map((b) =>
    b.time >= 9000 ? { ...b, high: 99999, close: 99999 } : b
  );
  a.change({ sourceBars: poisoned, contextId: 'sourceB-replay-9000' });
  assert.deepEqual(c.snapshot().runs, []);
  assert.deepEqual(a.overlay(), []);
  const replayWithDifferentFuture = ok(await c.run({ rangeBars: 5 }));
  assert.equal(replayWithDifferentFuture, replay);
  a.change({ asOf: 4500, contextId: 'sourceB-replay-4500' });
  assert(!c.snapshot().selectedRun);
  assert.deepEqual(c.snapshot().runs, []);
  assert.deepEqual(a.overlay(), []);
  a.change({
    mode: 'current',
    asOf: 54000,
    contextId: 'sourceB-current-54000',
  });
  ok(c.selectRun(current));
  assert.deepEqual(a.overlay(), []);
  const fresh = mounted(storage);
  ok(await fresh.controller.ready);
  fresh.change(actualReplay);
  assert.deepEqual(fresh.controller.snapshot().runs, []);
  await fresh.controller.whenPlotsRestored();
  assert.equal(fresh.controller.snapshot().selectedRun.id, replay);
  assert.equal(fresh.controller.snapshot().runs.length, 1);
  assert(fresh.overlay()[0].points.every((pt) => pt.time < actualReplay.asOf));
  a.change({ symbol: 'EURUSD', contextId: 'eur-current' });
  assert.deepEqual(c.snapshot().runs, []);
  c.dispose();
  fresh.controller.dispose();
});

test('last selected numeric plot survives a fresh mount with exact source, mode and cursor', async () => {
  const storage = transport();
  const first = mounted(storage);
  const scripts = first.controller;
  ok(await scripts.ready);
  ok(await scripts.add('Script'));
  ok(
    scripts.edit({
      source: `function onBar(b,a) {
    a.plot('opening',b.open); a.plot('closing',b.close); a.plotSignal('marked', true);
    if (b.time === 53100) a.order('buy', 2);
  }`,
    })
  );
  const id = ok(await scripts.run({ rangeBars: 4 }));
  ok(scripts.selectPlot('closing'));
  const run = scripts.snapshot().selectedRun;
  assert.equal(run.equity.length, 4);
  assert.deepEqual(run.unfilledOrders, [
    { side: 'buy', size: 2, signalBarTime: 53100, reason: 'range-ended' },
  ]);
  const expectedOverlay = first.overlay();
  assert.equal(expectedOverlay.length, 1);
  assert.equal(expectedOverlay[0].markers.length, 4);
  scripts.dispose();
  const fresh = mounted(storage);
  const reopened = fresh.controller;
  ok(await reopened.ready);
  assert.equal(reopened.snapshot().selectedRun.id, id);
  assert.equal(reopened.snapshot().activePlot, 'closing');
  assert.deepEqual(fresh.overlay(), expectedOverlay);

  for (const patch of [
    { mode: 'replay' },
    { contextId: 'another-source' },
    { asOf: 53999 },
    { symbol: 'Y' },
    { timeframe: '1h' },
    { baseTimeframe: '1h' },
    { sourceBars: bars.map((b, i) => (i === 2 ? { ...b, close: b.open } : b)) },
  ]) {
    const other = mounted(storage);
    other.change(patch);
    ok(await other.controller.ready);
    await other.controller.whenPlotsRestored();
    assert.equal(
      other.controller.snapshot().selectedRun,
      null,
      JSON.stringify(patch)
    );
    assert.deepEqual(other.overlay(), []);
    if (patch.mode === 'replay')
      assert.deepEqual(other.controller.snapshot().runs, []);
    other.controller.dispose();
  }
  reopened.dispose();
});

test('signal-only overlays use actual signal candle prices and restore at the exact replay cutoff', async () => {
  const storage = transport();
  const a = mounted(storage);
  const replay = {
    mode: 'replay',
    contextId: 'sourceA-replay-9000',
    asOf: 9000,
  };
  a.change(replay);
  ok(await a.controller.ready);
  ok(await a.controller.add('Script'));
  ok(
    a.controller.edit({
      source: "function onBar(b,a){a.plotSignal('even', b.time % 1800 === 0)}",
    })
  );
  const id = ok(await a.controller.run({ rangeBars: 4 }));
  assert.equal(a.controller.snapshot().plotNames.length, 0);
  assert.equal(a.overlay().length, 1);
  const [{ spec, points, markers }] = a.overlay();
  assert.equal(spec.markersOnly, true);
  assert.deepEqual(points, [
    { time: 5400, value: 17 },
    { time: 7200, value: 19 },
  ]);
  assert.deepEqual(
    markers.map((m) => [m.time, m.text]),
    [
      [5400, 'even'],
      [7200, 'even'],
    ]
  );
  a.controller.dispose();

  const b = mounted(storage);
  b.change({
    ...replay,
    sourceBars: bars.map((bar) =>
      bar.time >= 9000 ? { ...bar, close: 1e6, high: 1e6 } : bar
    ),
  });
  ok(await b.controller.ready);
  assert.equal(b.controller.snapshot().selectedRun.id, id);
  assert.deepEqual(b.overlay()[0].points, points);
  b.change({ asOf: 8100, contextId: 'sourceA-replay-8100' });
  await b.controller.whenPlotsRestored();
  assert.deepEqual(b.controller.snapshot().runs, []);
  assert.deepEqual(b.overlay(), []);
  b.controller.dispose();
});

test('legacy and damaged provenance stay inspectable in current mode and outside replay', async () => {
  const storage = transport();
  const first = mounted(storage);
  ok(await first.controller.ready);
  ok(await first.controller.add('Script'));
  first.change({
    mode: 'replay',
    contextId: 'sourceA-replay-9000',
    asOf: 9000,
  });
  const id = ok(await first.controller.run({ rangeBars: 4 }));
  first.controller.dispose();
  const key = 'test.runs.v1';
  const original = storage.getItem(key);
  for (const mutate of [
    (r) => {
      delete r.chartOrigin;
    },
    (r) => {
      r.chartOrigin.dataRevision = 'stale';
    },
    (r) => {
      r.identity.canonical = r.identity.canonical.replace(
        'run-identity-v1',
        'run-identity-v2'
      );
    },
    (r) => {
      r.barTimes[r.barTimes.length - 1] = 54000;
    },
    (r) => {
      r.unfilledOrders = [{ signalBarTime: 54000 }];
    },
  ]) {
    const record = JSON.parse(original);
    mutate(record.runs[0]);
    storage.setItem(key, JSON.stringify(record));
    const fresh = mounted(storage);
    ok(await fresh.controller.ready);
    ok(fresh.controller.selectRun(id));
    assert.equal(fresh.controller.snapshot().selectedRun.id, id);
    assert.deepEqual(fresh.overlay(), []);
    fresh.change({
      mode: 'replay',
      contextId: 'sourceA-replay-9000',
      asOf: 9000,
    });
    await fresh.controller.whenPlotsRestored();
    assert.deepEqual(fresh.controller.snapshot().runs, []);
    assert.deepEqual(fresh.overlay(), []);
    fresh.controller.dispose();
  }
});

test('switching the cursor during asynchronous verification cannot restore the previous run', async () => {
  const storage = transport();
  const a = mounted(storage);
  const original = {
    mode: 'replay',
    contextId: 'sourceA-replay-9000',
    asOf: 9000,
  };
  a.change(original);
  ok(await a.controller.ready);
  ok(await a.controller.add('Script'));
  ok(await a.controller.run({ rangeBars: 4 }));
  a.controller.dispose();
  const b = mounted(storage);
  ok(await b.controller.ready);
  b.change(original);
  const pending = b.controller.whenPlotsRestored();
  b.change({ asOf: 4500, contextId: 'sourceA-replay-4500' });
  await Promise.all([pending, b.controller.whenPlotsRestored()]);
  assert.deepEqual(b.controller.snapshot().runs, []);
  assert.equal(b.controller.snapshot().selectedRun, null);
  assert.deepEqual(b.overlay(), []);
  b.controller.dispose();
});
