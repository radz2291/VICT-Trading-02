import assert from 'node:assert/strict';
import test from 'node:test';
import { createReplayClock, ReplaySession } from '../dist/index.js';
import { createStorageReplayPort } from '../dist/storage.js';

function fixture(initial = null) {
  let saved = structuredClone(initial);
  let write = async (record) => {
    saved = structuredClone(record);
    return { ok: true };
  };
  const port = { read: () => saved, write: (record) => write(record) };
  return {
    open() {
      const session = new ReplaySession(
        {
          clock: createReplayClock({ start: 10, horizon: 100 }),
          persistence: port,
        },
        { symbol: 'TEST', genId: () => 'line' }
      );
      session.acknowledgeState(port.read());
      return session;
    },
    record: () => saved,
    setWrite(fn) {
      write = fn;
    },
    commit(record) {
      saved = structuredClone(record);
    },
  };
}
const check = (result) => assert.equal(result.ok, true, JSON.stringify(result));
const values = (session, instant, step) =>
  session
    .drawingsAt(instant, step)
    .levels.map((l) => [
      l.price,
      l.note ?? '',
      l.creationInstant,
      l.creationStep,
    ]);

test('drawings replay the effective close and step of edits, removal, undo and redo across reload', async () => {
  const f = fixture(),
    s = f.open();
  check(await s.start(10));
  check(await s.createLevel(5, 'first'));
  check(await s.step(10));
  check(await s.editLevel('line', 7, 'edit'));
  check(await s.editLevel('line', 9));
  check(await s.step(10));
  check(await s.removeLevel('line'));
  check(await s.step(10));
  check(await s.undoDrawing());
  check(await s.step(10));
  check(await s.redoDrawing());
  assert.deepEqual(values(s, 10, 1), [[5, 'first', 10, 1]]);
  assert.deepEqual(values(s, 20, 1), [[5, 'first', 10, 1]]);
  assert.deepEqual(values(s, 20, 2), [[9, 'edit', 10, 1]]);
  assert.deepEqual(values(s, 30, 3), []);
  assert.deepEqual(values(s, 40, 4), [[9, 'edit', 10, 1]]);
  assert.deepEqual(values(s, 50, 5), []);
  const restored = f.open(),
    result = await restored.restore();
  check(result);
  result.record.drawingHistory.changes[0].level.price = 999;
  assert.deepEqual(values(restored, 10, 1), [[5, 'first', 10, 1]]);
  check(await restored.undoDrawing());
  check(await restored.undoDrawing());
  assert.deepEqual(values(restored), [[7, 'edit', 10, 1]]);
  check(await restored.editLevel('line', 11));
  assert.equal((await restored.redoDrawing()).code, 'EMPTY_STACK');
  assert.deepEqual(values(restored, 40, 4), [[9, 'edit', 10, 1]]);
  const next = f.open();
  check(await next.restore());
  assert.deepEqual(values(next), [[11, 'edit', 10, 1]]);
  assert.equal(next.drawingsAt().canRedo, false);
});

test('pending edits and refused writes leave bytes, visible values and history stacks at the last commit', async () => {
  const f = fixture(),
    s = f.open();
  check(await s.start(10));
  check(await s.createLevel(2, 'committed'));
  let release, notify;
  const started = new Promise((resolve) => {
    notify = resolve;
  });
  f.setWrite(
    (record) =>
      new Promise((resolve) => {
        record.levels[0].price = 888;
        record.drawingHistory.changes[0].level.price = 888;
        release = () => resolve({ ok: false, code: 'READ_ONLY' });
        notify();
      })
  );
  const pending = s.editLevel('line', 6, 'rejected');
  await started;
  assert.deepEqual(values(s), [[2, 'committed', 10, 1]]);
  assert.equal(f.record().levels[0].price, 2);
  const queued = s.undoDrawing();
  f.setWrite(async (record) => {
    f.commit(record);
    return { ok: true };
  });
  release();
  assert.equal((await pending).code, 'WRITE_REFUSED');
  check(await queued);
  assert.deepEqual(values(s), []);
  assert.equal(s.drawingsAt().canUndo, false);
  check(await s.redoDrawing());
  assert.deepEqual(values(s), [[2, 'committed', 10, 1]]);
});

test('version-one levels retain their creation stamp and gain history from the first new edit', async () => {
  const old = {
    id: 'line',
    symbol: 'TEST',
    price: 8,
    creationStep: 2,
    creationInstant: 20,
  };
  const f = fixture({
    version: 1,
    symbol: 'TEST',
    instant: 30,
    stepIndex: 3,
    levels: [old],
    playing: false,
    returnedToCurrent: false,
  });
  const s = f.open();
  check(await s.restore());
  assert.equal(s.drawingsAt().canUndo, false);
  check(await s.editLevel('line', 12));
  assert.deepEqual(values(s, 10, 1), []);
  assert.deepEqual(values(s, 20, 2), [[8, '', 20, 2]]);
  assert.deepEqual(values(s, 30, 3), [[12, '', 20, 2]]);
  check(await s.undoDrawing());
  const next = f.open();
  check(await next.restore());
  assert.deepEqual(values(next), [[8, '', 20, 2]]);
  check(await next.redoDrawing());
  assert.deepEqual(values(next), [[12, '', 20, 2]]);
});

test('inconsistent drawing history refuses storage reads and further writes', async () => {
  const f = fixture(),
    s = f.open();
  check(await s.start(10));
  check(await s.createLevel(2));
  f.record().drawingHistory.changes[0].step = 0;
  const original = JSON.stringify(f.record());
  const port = createStorageReplayPort(
    {
      getItem: () => original,
      setItem: () => assert.fail('write'),
      removeItem: () => assert.fail('remove'),
    },
    'test'
  );
  assert.throws(() => port.read(), /Invalid/);
  assert.equal((await s.undoDrawing()).code, 'READ_FAILED');
  assert.equal(JSON.stringify(f.record()), original);
  assert.deepEqual(values(s), [[2, '', 10, 1]]);
});
