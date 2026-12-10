import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceController } from '../src/workspace-controller.js';

test('overlay origin, empty-source truth, unsupported granularity and namespace isolation', async () => {
  const rows = new Map();
  const storage = {
    getItem: (k) => rows.get(k) ?? null,
    setItem: (k, v) => rows.set(k, v),
    removeItem: (k) => rows.delete(k),
  };
  const sample = [
    { time: 0, open: 10, high: 12, low: 9, close: 11 },
    { time: 900, open: 11, high: 13, low: 9, close: 12 },
  ];
  const c = createWorkspaceController({
    namespace: 'frame-fixture',
    storage,
    instruments: [
      { symbol: 'A', sourceId: 'revision1', bars: sample },
      { symbol: 'B', sourceId: 'revision2', bars: [] },
      { symbol: 'C', sourceId: 'hourly', baseTimeframe: '1h', bars: [] },
    ],
  });
  assert((await c.ready).ok);
  assert.equal((await c.setTimeframe(['1h'])).code, 'UNSUPPORTED_TIMEFRAME');
  assert.equal((await c.setSymbol('C')).code, 'UNSUPPORTED_TIMEFRAME');
  assert.equal(c.snapshot().symbol, 'A');
  const { symbol, timeframe, contextId } = c.snapshot().frame;
  const overlay = {
    context: { symbol, timeframe, contextId },
    spec: { id: 'run', kind: 'line', pane: 'price' },
    points: [{ time: 0, value: 3 }],
  };
  c.setOverlays([overlay]);
  assert.equal(c.snapshot().frame.overlays.length, 1);
  assert((await c.startReplay(900)).ok);
  assert.equal(c.snapshot().frame.overlays.length, 0);
  assert((await c.returnToCurrent()).ok);
  assert.equal(c.snapshot().frame.overlays.length, 1);
  assert((await c.setSymbol('B')).ok);
  assert.equal(c.snapshot().frame.overlays.length, 0);
  assert.equal(c.getScriptContext().asOf, null);
  assert.deepEqual(c.snapshot().frame.bars, []);
  assert.equal((await c.startReplay()).code, 'OUT_OF_RANGE');
  assert.equal((await c.addLevel()).code, 'INVALID_INPUT');
  c.dispose();
});
