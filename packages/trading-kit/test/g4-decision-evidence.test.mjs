import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecisionEvidenceStore, decisionEvidenceKey } from '../dist/decision-evidence.js';
import { runIdentity, scriptRevision } from '../dist/identity.js';
import { createStorageRecordPort } from '../dist/storage.js';

const daytime = 3_600;
const scope = {
	mode: 'replay',
	accountId: 'sim-account',
	streamId: 'fixture-session',
	symbol: 'XAUUSD',
	timeframe: '1h',
	baseTimeframe: '15m',
	sourceId: 'synthetic-market',
	sourceRevision: 'fixture-v1'
};
const bar = { time: 0, open: 10, high: 12, low: 9, close: 11 };
const take = { kind: 'taken' };
const command = (id, kind = 'submit', clock = daytime, market = scope) =>
	kind === 'submit'
		? { id, kind, clock, scope: market, order: { side: 'buy', size: 1 } }
		: { id, kind, clock, scope: market };

function fixture({
	port, market = scope, clock = daytime, capture = () => ({ bars: [bar], run: { id: 'run-a', scriptRevision: 'rev-a' } }),
	beforeApply, verifyOpportunity = (opportunity) => opportunity.detector.revision === 'enabled-r1'
}) {
	const execution = {
		scope: market, executionId: 'execution-a', modelId: 'kit-sim-v1', asOf: clock,
		cash: 10_000, pendingOrders: [], fills: []
	};
	return createDecisionEvidenceStore({
		port,
		initialState: execution,
		capture,
		verifyOpportunity,
		async apply(state, entry) {
			beforeApply?.(entry);
			if (entry.id === 'refuse') return { ok: false, code: 'ORDER_REFUSED', message: 'Fixture refusal' };
			const queued = entry.kind === 'submit' || (entry.kind === 'rule' && entry.inputs.enter);
			const orders = queued ? [
				{ id: 'order-' + entry.id, commandId: entry.id, status: 'pending',
					origin: entry.kind === 'rule' ? 'rule' : 'manual', signalBarTime: entry.clock - daytime }
			] : [];
			const fills = entry.kind === 'advance' ? state.pendingOrders.map(order => ({ orderId: order.id, price: 11 })) : [];
			return {
				ok: true,
				state: {
					...state, asOf: entry.clock,
					pendingOrders: queued ? [...state.pendingOrders, ...orders] :
						entry.kind === 'rule' ? state.pendingOrders : [],
					fills: [...state.fills, ...fills]
				},
				receipt: {
					scope: market, executionId: state.executionId, modelId: state.modelId, asOf: entry.clock,
					commandId: entry.id,
					kind: entry.kind === 'rule' ? (queued ? 'submit' : 'rule-idle') : entry.kind,
					reason: queued ? 'order-queued' : entry.kind === 'rule' ? 'no-order' : 'advanced',
					...(entry.kind === 'rule' ? { ruleRevision: await runIdentity({
						scriptSource: entry.scriptSource, dataRev: 'fixture-closed-source',
						symbol: market.symbol, timeframe: market.timeframe,
						range: { fromTime: 0, toTime: entry.clock }, inputs: entry.inputs,
						fill: { model: 'next-bar-open', spread: 0.1, slippage: 0.05, commission: 1, startingCash: 10_000 },
						runtime: entry.runtime, engine: { kind: 'fixture-engine', version: '1' }, clockPolicy: 'closed'
					}) } : {}),
					orders, fills
				}
			};
		}
	});
}

function storage() {
	const data = new Map();
	return {
		getItem: key => data.get(key) ?? null,
		setItem: (key, value) => data.set(key, value),
		removeItem: key => data.delete(key)
	};
}
function livePort(data, market = scope) {
	return createStorageRecordPort(data, decisionEvidenceKey('proof', market));
}
const detector = { id: 'fixture-detector', revision: 'enabled-r1' };
const opportunity = (id, detectedAt = 0, expiresAt = 2 * daytime, market = scope) =>
	({ id, detector, scope: market, detectedAt, expiresAt });
function ok(result) {
	assert.equal(result.ok, true, JSON.stringify(result));
	return result.value;
}

test('taken evidence pins actual order admission, closed observation, model and source; observations never fill', async () => {
	const data = storage();
	let applyCount = 0;
	const port = livePort(data);
	const store = fixture({ port, beforeApply: () => applyCount++ });
	const entered = ok(await store.execute(command('submit'), take));
	assert.equal(entered.decision.orderId, 'order-submit');
	assert.equal(entered.receipt.reason, 'order-queued');
	assert.equal(entered.receipt.fills.length, 0);
	assert.deepEqual(entered.decision.context, {
		scope, asOf: daytime, modelId: 'kit-sim-v1', executionId: 'execution-a',
		bars: [bar], run: { id: 'run-a', scriptRevision: 'rev-a' }
	});
	const declined = { kind: 'declined', opportunity: opportunity('decline') };
	const expired = { kind: 'missed', opportunity: opportunity('miss', 0, daytime) };
	const note = { kind: 'manual-note', note: 'Manually marked structure' };
	assert.equal(ok(await store.record('decline', declined)).decision.kind, 'declined');
	assert.equal(ok(await store.record('miss', expired)).decision.kind, 'missed');
	assert.equal(ok(await store.record('note', note)).decision.kind, 'manual-note');
	assert.equal(applyCount, 1);
	ok(await store.execute(command('advance', 'advance', daytime * 2)));
	const result = ok(await fixture({ port }).load());
	assert.deepEqual(result.decisions.map(item => item.kind), ['taken', 'declined', 'missed', 'manual-note']);
	assert.equal(result.receipts.length, 2);
	assert.deepEqual(result.state.fills, [{ orderId: 'order-submit', price: 11 }]);
	assert.equal(result.state.asOf, daytime * 2);
	assert.equal(result.pending, null);
	entered.decision.context.bars[0].close = 999;
	assert.equal(ok(await store.load()).decisions[0].context.bars[0].close, 11);
});

test('detector records fail closed across source, scope, expiry, trust and duplicate opportunity IDs', async () => {
	const data = storage();
	const port = livePort(data);
	const store = fixture({ port });
	const missed = input => ({ kind: 'missed', opportunity: input });
	assert.equal((await store.record('future', missed(opportunity('future', daytime + 1)))).code, 'OPPORTUNITY_UNAVAILABLE');
	assert.equal((await store.record('active', missed(opportunity('active')))).code, 'OPPORTUNITY_UNAVAILABLE');
	const wrongSource = { ...scope, sourceRevision: 'fixture-v2' };
	assert.equal((await store.record('other', missed(opportunity('other', 0, daytime, wrongSource)))).code, 'OPPORTUNITY_UNAVAILABLE');
	const disabled = { ...opportunity('disabled', 0, daytime), detector: { id: detector.id, revision: 'disabled' } };
	assert.equal((await store.record('disabled', missed(disabled))).code, 'DETECTOR_UNVERIFIED');
	const deadline = opportunity('one', 0, daytime);
	assert.equal((await store.record('decline-late', { kind: 'declined', opportunity: deadline })).code, 'OPPORTUNITY_UNAVAILABLE');
	assert.equal(await port.read(), null);
	ok(await store.record('settle', missed(deadline)));
	assert.equal((await store.record('duplicate-opportunity', missed(deadline))).code, 'OPPORTUNITY_SETTLED');
	assert.equal(ok(await store.load()).decisions.length, 1);
});

test('cutoff rejects unfinished, unordered and out-of-grid bars before writing', async () => {
	const data = storage();
	const port = livePort(data);
	for (const bars of [[{ ...bar, time: daytime }], [bar, bar], [{ ...bar, time: 1 }], [{ ...bar, high: 8 }]]) {
		const store = fixture({ port, capture: () => ({ bars }) });
		assert.equal((await store.execute(command('entry'), take)).code, 'INVALID_CONTEXT');
		assert.equal(await port.read(), null);
	}
	const gap = fixture({ port, clock: daytime * 2 });
	assert.equal((await gap.execute(command('gap', 'submit', daytime * 2), take)).code, 'INVALID_CONTEXT');
	assert.equal(await port.read(), null);
	assert.equal(ok(await gap.record('gap-note', { kind: 'manual-note', note: 'Observed a gap' })).decision.kind, 'manual-note');
});

test('restart exposes pending intent with no state mutation and explicit same-ID retry commits one fill', async () => {
	const data = storage();
	const port = livePort(data);
	const submitted = fixture({ port, beforeApply: () => { throw Error('interrupted'); } });
	const entry = command('one');
	assert.equal((await submitted.execute(entry, take)).code, 'APPLY_INTERRUPTED');
	let applyCount = 0;
	const restarted = fixture({ port, beforeApply: () => applyCount++ });
	const prior = ok(await restarted.load());
	assert.equal(applyCount, 0);
	assert.equal(prior.pending.id, entry.id);
	assert.deepEqual(prior.pending.context.bars, [bar]);
	assert.equal(prior.state.pendingOrders.length, 0);
	assert.equal(prior.decisions.length, 0);
	assert.equal((await restarted.execute(command('other'), take)).code, 'PENDING_COMMAND');
	const changed = { ...entry, order: { ...entry.order, size: 2 } };
	assert.equal((await restarted.execute(changed, take)).code, 'ID_CONFLICT');
	const retried = ok(await restarted.execute(entry, take));
	assert.deepEqual(ok(await restarted.execute(entry, take)), retried);
	assert.equal(applyCount, 1);
	ok(await restarted.execute(command('advance', 'advance', daytime * 2)));
	const after = fixture({ port, beforeApply: () => applyCount++ });
	ok(await after.execute(command('advance', 'advance', daytime * 2)));
	assert.equal(applyCount, 2);
	assert.equal(ok(await after.load()).state.fills.length, 1);
});

test('interruptions before prepare and final CAS preserve bytes; lost commit acknowledgement is idempotent', async () => {
	let bytes = null;
	let applied = 0;
	let writes = 0;
	const port = {
		read: () => bytes,
		compareAndSwap(expected, next) {
			assert.equal(bytes, expected);
			writes++;
			if (writes === 1 || writes === 3) throw Error('write did not persist');
			bytes = next;
			if (writes === 4) throw Error('write persisted, response lost');
			return true;
		}
	};
	const create = () => fixture({ port, beforeApply: () => applied++ });
	const entry = command('interrupted');
	assert.equal((await create().execute(entry, take)).code, 'WRITE_UNCONFIRMED');
	assert.equal(bytes, null);
	assert.equal(applied, 0);
	const second = create();
	assert.equal((await second.execute(entry, take)).code, 'WRITE_UNCONFIRMED');
	const prepared = bytes;
	assert.equal(ok(await second.load()).pending.id, entry.id);
	assert.equal(ok(await second.load()).decisions.length, 0);
	assert.equal(bytes, prepared);
	assert.equal(applied, 1);
	const result = ok(await create().execute(entry, take));
	assert.equal(result.decision.kind, 'taken');
	const committed = bytes;
	assert.deepEqual(ok(await create().execute(entry, take)), result);
	assert.equal(applied, 2);
	assert.equal(bytes, committed);
	assert.equal(ok(await create().load()).decisions.length, 1);
});

test('overlapping writers commit one receipt and same-ID retries recover it', async () => {
	const data = storage();
	const port = livePort(data);
	const a = fixture({ port });
	const b = fixture({ port });
	const entry = command('shared');
	const pair = await Promise.all([a.execute(entry, take), b.execute(entry, take)]);
	assert.equal(pair.filter(result => result.ok).length, 1);
	assert.equal(pair.find(result => !result.ok).code, 'WRITE_CONFLICT');
	assert.equal(ok(await b.execute(entry, take)).receipt.commandId, entry.id);
	assert.equal(ok(await a.load()).state.pendingOrders.length, 1);
});

test('ledger binding isolates both cross-mode directions and same IDs with separate keys', async () => {
	const data = storage();
	const paper = { ...scope, mode: 'paper' };
	const replayPort = livePort(data);
	const paperPort = livePort(data, paper);
	assert.notEqual(decisionEvidenceKey('proof', scope), decisionEvidenceKey('proof', paper));
	const replay = fixture({ port: replayPort });
	const paperStore = fixture({ port: paperPort, market: paper });
	assert.equal((await replay.execute(command('same', 'submit', daytime, paper), take)).code, 'SCOPE_MISMATCH');
	assert.equal((await paperStore.execute(command('same'), take)).code, 'SCOPE_MISMATCH');
	ok(await replay.execute(command('same'), take));
	ok(await paperStore.execute(command('same', 'submit', daytime, paper), take));
	assert.equal(ok(await replay.load()).decisions[0].context.scope.mode, 'replay');
	assert.equal(ok(await paperStore.load()).decisions[0].context.scope.mode, 'paper');
	assert.equal((await fixture({ port: replayPort, market: paper }).load()).code, 'LEDGER_MISMATCH');
	assert.equal((await fixture({ port: paperPort }).load()).code, 'LEDGER_MISMATCH');
});

test('byte corruption and disappearing records refuse writes; command payload keys do not disappear', async () => {
	const data = storage();
	const key = decisionEvidenceKey('proof', scope);
	const port = livePort(data);
	const store = fixture({ port });
	const entry = command('special');
	const protoParameter = JSON.parse('{"__proto__":{"source":"explicit"}}');
	entry.order.parameters = protoParameter;
	ok(await store.execute(entry, take));
	const changed = { ...entry, order: { ...entry.order, parameters: {} } };
	assert.equal((await store.execute(changed, take)).code, 'ID_CONFLICT');
	const committed = data.getItem(key);
	assert.match(committed, /__proto__/);
	const broken = committed.replace('10000', '20000');
	assert.notEqual(committed, broken);
	data.setItem(key, broken);
	assert.equal((await fixture({ port }).load()).code, 'CORRUPT_LEDGER');
	assert.equal((await store.record('temp', { kind: 'manual-note', note: 'test' })).code, 'CORRUPT_LEDGER');
	assert.equal(data.getItem(key), broken);
	data.removeItem(key);
	assert.equal((await store.load()).code, 'LEDGER_MISSING');
	assert.equal(await port.read(), null);
});

test('simulation refusals retain their idempotent result without manufacturing a decision', async () => {
	const port = livePort(storage());
	let applies = 0;
	const store = fixture({ port, beforeApply: () => applies++ });
	assert.equal((await store.execute(command('refuse'), take)).code, 'ORDER_REFUSED');
	assert.equal((await store.execute(command('refuse'), take)).code, 'ORDER_REFUSED');
	assert.equal((await store.execute({ ...command('refuse'), order: { side: 'sell', size: 1 } }, take)).code, 'ID_CONFLICT');
	const snapshot = ok(await store.load());
	assert.equal(applies, 1);
	assert.equal(snapshot.pending, null);
	assert.equal(snapshot.decisions.length, 0);
	assert.equal(snapshot.receipts.length, 0);
});

test('mechanical idle and admitted receipts have stable retries and decision evidence pins the actual rule', async () => {
	const port = livePort(storage());
	let applies = 0;
	const store = fixture({ port, beforeApply: () => applies++ });
	const source = 'function onBar(bar, api) { if (bar.close > 10) api.order("buy", 1); }';
	const runtime = { kind: 'fixture-runtime', version: '1' };
	const rule = {
		id: 'rule-1', kind: 'rule', scope, clock: daytime, runtime,
		scriptSource: source, inputs: { enter: false }
	};
	const idle = ok(await store.execute(rule));
	assert.equal(idle.receipt.kind, 'rule-idle');
	assert.equal(idle.decision, undefined);
	const entry = { ...rule, id: 'rule-2', inputs: { enter: true } };
	const admitted = ok(await store.execute(entry));
	assert.equal(admitted.receipt.kind, 'submit');
	assert.equal(admitted.decision.origin, 'mechanical');
	assert.deepEqual(admitted.decision.context.run, {
		id: admitted.receipt.ruleRevision.id, scriptRevision: await scriptRevision(source), runtime
	});
	assert.deepEqual(ok(await fixture({ port }).execute(entry)), admitted);
	assert.equal((await store.execute({ ...entry, runtime: { ...runtime, version: '2' } })).code, 'ID_CONFLICT');
	assert.equal(applies, 2);
	assert.equal(ok(await store.load()).decisions.length, 1);
	assert.equal(ok(await store.load()).receipts.length, 2);
	assert.equal(ok(await store.execute(command('done', 'finish', daytime * 3))).receipt.kind, 'finish');
	assert.equal(ok(await store.load()).state.asOf, daytime * 3);
	assert.equal(ok(await store.load()).decisions.length, 1);
});
