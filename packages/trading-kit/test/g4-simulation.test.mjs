import assert from 'node:assert/strict';
import test from 'node:test';
import { runBacktest } from '../dist/backtest.js';
import { createQuickJsScriptRuntime } from '../dist/sandbox/quickjs.js';
import { createSimulation } from '../dist/simulation.js';

const scope = {
	mode: 'replay',
	accountId: 'replay-fixture-account',
	streamId: 'replay-fixture',
	symbol: 'DEMO',
	timeframe: '15m',
	baseTimeframe: '15m',
	sourceId: 'synthetic:g4',
	sourceRevision: 'fixture-1'
};
const fill = {
	model: 'next-bar-open',
	spread: 0.1,
	slippage: 0.05,
	commission: 1,
	startingCash: 10000
};
const bar = (time, open, high, low, close) => ({ time, open, high, low, close });
const first = bar(0, 100, 102, 99, 101);
const both = bar(1800, 103, 110, 95, 105);
const close = bar(2700, 106, 107, 104, 106);
const create = (sourceBars, overrides = {}) =>
	createSimulation({ scope, fill, sourceBars, start: 900, horizon: 3600, ...overrides });
const advance = (id, clock, binding = scope) => ({ id, clock, scope: binding, kind: 'advance' });
const submit = (id, clock, order, binding = scope) => ({
	id, clock, scope: binding, kind: 'submit', order
});
const ok = (result) => {
	assert.equal(result.ok, true, JSON.stringify(result));
	return result;
};
const round = (n) => Number(n.toFixed(2));

test('the entry waits across a missing slot; both touched levels use the recorded stop-first and costs', () => {
	const engine = create([first, both, close]);
	const starting = engine.initialState();
	const intent = submit('enter', 900, { side: 'buy', size: 2, stop: 98, target: 108 });
	const queued = ok(engine.apply(starting, intent));
	assert.equal(starting.orders.length, 0);
	assert.equal(queued.receipt.orders[0].status, 'pending');
	assert.deepEqual(queued.receipt.fills, []);
	const missing = ok(engine.apply(queued.state, advance('missing-slot', 1800)));
	const beforeClose = ok(engine.apply(missing.state, advance('last-second', 2699)));
	assert.deepEqual(beforeClose.state.fills, []);
	assert.equal(beforeClose.state.orders[0].status, 'pending');
	const applied = ok(engine.apply(beforeClose.state, advance('close', 2700)));
	assert.equal(applied.state.orders[0].status, 'filled');
	assert.deepEqual(applied.receipt.fills.map((event) => [
		event.reason, event.fillBarTime, event.barClosedAt, event.basePrice, round(event.fillPrice), event.commission
	]), [['entry', 1800, 2700, 103, 103.10, 1], ['stop-first', 1800, 2700, 98, 97.90, 1]]);
	assert.equal(round(applied.state.cash), 9987.60);
	assert.equal(applied.state.position, 0);
	assert.equal(applied.state.protection, null);
	const restored = JSON.parse(JSON.stringify(applied.state));
	const duplicate = ok(engine.apply(restored, intent));
	assert.deepEqual(duplicate.state, restored);
	assert.deepEqual(duplicate.receipt, queued.receipt);
	assert.equal(engine.apply(restored, { ...intent, order: { ...intent.order, size: 3 } }).code,
		'SIMULATION_COMMAND_CONFLICT');
});

test('stop gaps use the opening quote; favorable opening gaps establish that the target happened first', () => {
	for (const row of [
		{ side: 'buy', stop: 98, target: 108, end: bar(2700, 94, 111, 93, 100), reason: 'gap-stop', basePrice: 94 },
		{ side: 'buy', stop: 98, target: 108, end: bar(2700, 110, 111, 95, 100), reason: 'target', basePrice: 108 },
		{ side: 'sell', stop: 108, target: 98, end: bar(2700, 111, 113, 94, 103), reason: 'gap-stop', basePrice: 111 },
		{ side: 'sell', stop: 108, target: 98, end: bar(2700, 100, 109, 97, 103), reason: 'stop-first', basePrice: 108 }
	]) {
		const engine = create([first, bar(1800, 103, 106, 102, 104), row.end]);
		const { side, stop, target } = row;
		const queued = ok(engine.apply(engine.initialState(), submit('bracket', 900, { side, size: 1, stop, target })));
		const applied = ok(engine.apply(queued.state, advance('both-complete', 3600)));
		assert.deepEqual(applied.state.fills.map(({ reason, basePrice }) => [reason, basePrice]), [
			['entry', 103], [row.reason, row.basePrice]
		]);
		assert.equal(applied.state.position, 0);
	}
});

test('unfinished or missing candles refuse decisions and exhaustion records the pending order as unfilled', () => {
	const engine = create([first]);
	const queued = ok(engine.apply(engine.initialState(), submit('only', 900, { side: 'buy', size: 1 })));
	assert.equal(engine.apply(queued.state, submit('stale', 1800, { side: 'buy', size: 1 })).code, 'SIMULATION_STALE_CLOCK');
	const absent = ok(engine.apply(queued.state, advance('advance', 1800))).state;
	assert.equal(engine.apply(absent, submit('absent', 1800, { side: 'buy', size: 1 })).code, 'SIMULATION_CANDLE_UNAVAILABLE');
	const finished = ok(engine.apply(absent, { ...advance('end', 3600), kind: 'finish' }));
	assert.equal(finished.state.finished, true);
	assert.deepEqual(finished.state.orders.map(({ status, reason }) => [status, reason]), [['unfilled', 'range-ended']]);
	assert.deepEqual(finished.state.fills, []);
	assert.equal(finished.state.cash, fill.startingCash);
});

test('scope mismatch refuses replay commands and snapshots in paper and vice versa without state changes', () => {
	const paper = { ...scope, mode: 'paper', accountId: 'paper-fixture-account', streamId: 'paper-fixture' };
	const replayEngine = create([first, both, close]);
	const paperEngine = create([first, both, close], { scope: paper });
	const replayState = replayEngine.initialState();
	const paperState = paperEngine.initialState();
	assert.equal(paperEngine.apply(paperState, advance('replay-command', 1800)).code, 'SIMULATION_SCOPE_MISMATCH');
	assert.equal(replayEngine.apply(replayState, advance('paper-command', 1800, paper)).code, 'SIMULATION_SCOPE_MISMATCH');
	assert.equal(paperEngine.apply(replayState, advance('paper-command', 1800, paper)).code, 'SIMULATION_SNAPSHOT_MISMATCH');
	assert.equal(replayEngine.apply(paperState, advance('replay-command', 1800)).code, 'SIMULATION_SNAPSHOT_MISMATCH');
	const movedPaper = ok(paperEngine.apply(paperState, advance('paper-tick', 1800, paper))).state;
	assert.equal(movedPaper.asOf, 1800);
	assert.equal(replayState.asOf, 900);
	assert.notEqual(paperState.executionId, replayState.executionId);
});

test('the kit evaluates a real mechanical rule with closed data and agrees with backtest fills and cash', async () => {
	const src = [first, both, close];
	const scriptSource = `function onBar(bar, api) {
		if (api.bars().bars.at(-1).time !== bar.time) throw new Error('future candle');
		if (api.state().position === 0) api.order('buy', 2);
		else if (bar.time === 1800) api.order('sell', 2);
	}`;
	const runtime = createQuickJsScriptRuntime();
	const engine = create(src);
	const askRule = (id, clock) => ({ id, scope, clock, runtime, scriptSource, inputs: {} });
	const start = engine.initialState();
	const order = ok(await engine.evaluateRule(start, askRule('rule-1', 900)));
	assert.equal(order.receipt.orders[0].origin, 'rule');
	assert.deepEqual(ok(await engine.evaluateRule(order.state, askRule('rule-1', 900))).receipt, order.receipt);
	const late = ok(engine.apply(order.state, advance('advance-2', 2700)));
	const reverse = ok(await engine.evaluateRule(late.state, askRule('rule-2', 2700)));
	assert.equal(reverse.receipt.orders[0].side, 'sell');
	const end = ok(engine.apply(reverse.state, advance('advance-3', 3600))).state;
	const backtest = await runBacktest({
		symbol: scope.symbol, timeframe: scope.timeframe, baseTimeframe: scope.baseTimeframe,
		sourceBars: src, fromTime: 0, toTime: 3600, fill, scriptSource, inputs: {}, runtime
	});
	assert.equal(backtest.status, 'succeeded');
	const compare = ({ side, size, fillBarTime, fillPrice, cashAfter, positionAfter }) =>
		[side, size, fillBarTime, fillPrice, cashAfter, positionAfter];
	assert.deepEqual(end.fills.map(compare), backtest.trades.map(compare));
	assert.equal(round(end.cash), 10003.60);
	const poisoned = create([first, bar(1800, 9903, 9910, 9895, 9905), close]);
	assert.deepEqual(
		ok(await poisoned.evaluateRule(poisoned.initialState(), askRule('rule-1', 900))).receipt,
		order.receipt
	);
	const refused = await engine.evaluateRule(start, { ...askRule('wrong', 900), scope: { ...scope, mode: 'paper' } });
	assert.equal(refused.code, 'SIMULATION_SCOPE_MISMATCH');
});

test('a serialized idle rule pins the runtime version and returns the durable receipt on retry', async () => {
	const engine = create([first, both]);
	const runtime = createQuickJsScriptRuntime();
	const command = JSON.parse(JSON.stringify({
		kind: 'rule', id: 'idle', scope, clock: 900, inputs: {},
		runtime: { kind: runtime.kind, version: runtime.version },
		scriptSource: 'function onBar() {}'
	}));
	const initial = engine.initialState();
	const mismatch = await engine.applyRuleCommand(initial, { ...command, runtime: { ...command.runtime, version: 'unmatched' } }, runtime);
	assert.equal(mismatch.code, 'SIMULATION_RUNTIME_MISMATCH');
	const invalid = await engine.applyRuleCommand(initial, { ...command, limits: { deadlineMs: 0 } }, runtime);
	assert.equal(invalid.code, 'SIMULATION_RULE_INVALID');
	const firstResult = ok(await engine.applyRuleCommand(initial, command, runtime));
	assert.equal(firstResult.receipt.kind, 'rule-idle');
	assert.equal(firstResult.receipt.reason, 'no-order');
	assert.equal(firstResult.receipt.ruleRevision.id.length, 64);
	assert.deepEqual(firstResult.receipt.orders, []);
	const restored = JSON.parse(JSON.stringify(firstResult.state));
	const retry = ok(await engine.applyRuleCommand(restored, command, runtime));
	assert.deepEqual(retry.state, restored);
	assert.deepEqual(retry.receipt, firstResult.receipt);
});
