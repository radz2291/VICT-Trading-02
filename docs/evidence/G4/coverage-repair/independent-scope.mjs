import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const fromApp = createRequire(resolve(process.argv[2] ?? 'apps/trading', 'package.json'));
const importPublic = name => import(pathToFileURL(fromApp.resolve(name)).href);
const { createSimulationController } = await importPublic('@vict-trading/workspace-svelte/controllers');
const { decisionEvidenceKey } = await importPublic('@vict-trading/trading-kit/decision-evidence');

const time = 1767571200;
const instrument = {
  symbol: 'XAUUSD',
  sourceId: 'independent-verifier-gap-v1',
  bars: [0, 900, 2700, 3600, 4500].map((offset, i) => ({
    time: time + offset, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i,
  })),
};
const bytes = new Map();
let refuseRuleFinal = false;
let refusals = 0;
let sequence = 0;
const storage = {
  getItem(key) { return bytes.get(key) ?? null; },
  setItem(key, value) {
    const old = JSON.parse(bytes.get(key) ?? 'null');
    const next = JSON.parse(value);
    if (refuseRuleFinal && old?.ledger?.pending?.command?.kind === 'rule' && next.ledger?.pending === null) {
      refusals++;
      refuseRuleFinal = false;
      throw Error('Injected post-rule/pre-final-write interruption');
    }
    bytes.set(key, value);
  },
  removeItem(key) { bytes.delete(key); },
};
const namespace = 'g4-independent-verifier';
const open = (initialMode = 'replay') => createSimulationController({
  instrument, namespace, storage, initialMode, replayStart: time + 900, paperStart: time + 3600,
  id: () => 'independent-' + (++sequence),
});
const ok = async (result) => {
  const outcome = await result;
  assert(outcome.ok, JSON.stringify(outcome));
  return outcome.value;
};
const c = open();
await ok(c.ready);
await ok(c.note('Replay witness'));
const replayKey = decisionEvidenceKey(namespace, c.snapshot().state.scope);
const paperOpening = c.setMode('paper');
const staleReplay = c.note('STALE FROM REPLAY');
await ok(paperOpening);
assert.equal((await staleReplay).code, 'SIMULATION_SCOPE_CHANGED');
assert.equal(c.snapshot().decisions.length, 0);
await ok(c.note('Paper witness'));
const paperKey = decisionEvidenceKey(namespace, c.snapshot().state.scope);
const paperBytes = bytes.get(paperKey);
const replayOpening = c.setMode('replay');
const stalePaper = c.note('STALE FROM PAPER');
await ok(replayOpening);
assert.equal((await stalePaper).code, 'SIMULATION_SCOPE_CHANGED');
assert.deepEqual(c.snapshot().decisions.map(d => d.note), ['Replay witness']);
assert.equal(bytes.get(paperKey), paperBytes);
const replayBytes = bytes.get(replayKey);
c.dispose();

for (const [mode, key, imposed, unchangedKey, expectedOther] of [
  ['replay', replayKey, paperBytes, paperKey, paperBytes],
  ['paper', paperKey, replayBytes, replayKey, replayBytes],
]) {
  bytes.set(key, imposed);
  const crossed = open(mode);
  const refused = await crossed.ready;
  assert.equal(refused.ok, false);
  assert.equal(crossed.snapshot().state, null);
  assert.equal((await crossed.take({side:'buy', size:1})).ok, false);
  assert.equal(bytes.get(key), imposed);
  assert.equal(bytes.get(unchangedKey), expectedOther);
  crossed.dispose();
  bytes.set(replayKey, replayBytes);
  bytes.set(paperKey, paperBytes);
}

const auto = open();
await ok(auto.ready);
await ok(auto.saveRule({
  name: 'Auto after market close', draftId: 'independent', automatic: true, inputs: {},
  scriptSource: 'function onBar(bar, api) { if (api.state().position === 0) api.order("buy",1); }',
}));
refuseRuleFinal = true;
const partial = await auto.advance();
assert.equal(partial.ok, false);
assert.equal(refusals, 1);
const held = auto.snapshot();
assert.equal(held.state.asOf, time + 1800);
assert.equal(held.state.orders.length, 0);
assert(held.pendingRuleStep);
assert.equal(held.pending.command.kind, 'rule');
const pendingId = held.pending.command.id;
const frozen = bytes.get(replayKey);
auto.dispose();

const paperAfterRestart = open('paper');
await ok(paperAfterRestart.ready);
assert.equal(paperAfterRestart.snapshot().state.asOf, time + 3600);
assert.equal(paperAfterRestart.snapshot().state.orders.length, 0);
assert.equal((await paperAfterRestart.retryPending()).code, 'SIMULATION_NO_PENDING');
assert.equal(bytes.get(replayKey), frozen);
assert.equal(bytes.get(paperKey), paperBytes);
await ok(paperAfterRestart.setMode('replay'));
assert.equal(paperAfterRestart.snapshot().pending.command.id, pendingId);
assert.equal((await paperAfterRestart.retryPending({allowRule:false})).code, 'DATA_UNAUTHORIZED');
assert.equal(bytes.get(replayKey), frozen);
await ok(paperAfterRestart.retryPending());
assert.equal((await paperAfterRestart.retryPending()).code, 'SIMULATION_NO_PENDING');
let snapshot = paperAfterRestart.snapshot();
assert.equal(snapshot.state.orders.length, 1);
assert.equal(snapshot.state.orders[0].commandId, pendingId);
assert.equal(snapshot.state.receipts.filter(r=>r.commandId === pendingId).length, 1);
assert.equal(snapshot.state.fills.length, 0);
assert.equal(snapshot.frame.bars.at(-1).time, time + 900);
await ok(paperAfterRestart.advance());
snapshot = paperAfterRestart.snapshot();
assert.equal(snapshot.state.asOf, time + 3600);
assert.equal(snapshot.state.fills.length, 1);
assert.equal(snapshot.state.fills[0].fillBarTime, time + 2700);
assert.equal(snapshot.state.fills[0].fillPrice, 102.1);
assert.equal(bytes.get(paperKey), paperBytes);
paperAfterRestart.dispose();
console.log(JSON.stringify({ staleAcrossModes: 2, swappedLedgersRejected: 2, writeInterruptionsInjected: refusals, unauthorizedRecoveryPreservedBytes: true, sameIdRecoveredOnce: true, nextClosedAfterGap: snapshot.state.fills[0].fillBarTime, paperByteIdentity: true }, null, 2));
