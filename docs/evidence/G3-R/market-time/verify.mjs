// node verify.mjs <external consumer directory containing the two installed archives>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	buildInstrument,
	aggregate as legacyAggregate
} from '../../../../host/src/lib/fixture.ts';

const consumer = realpathSync(process.argv[2]);
const require = createRequire(join(consumer, 'package.json'));
for (const name of [
	'@vict-trading/trading-kit',
	'legacy-kit',
	'@vict-trading/trading-kit/storage'
]) {
	assert(
		realpathSync(require.resolve(name)).startsWith(
			consumer + sep + 'node_modules' + sep
		)
	);
}
const kit = require('@vict-trading/trading-kit');
const legacy = require('legacy-kit');
const {
	createStorageRecordPort,
	createStorageReplayPort
} = require('@vict-trading/trading-kit/storage');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const hand = JSON.parse(
	readFileSync(
		join(root, 'docs/evidence/G3/fixtures/hand-calculated-fixture.json')
	)
);
const fixtureConfig = {
	symbol: hand.symbol,
	baseTimeframe: hand.baseTimeframe,
	timeframe: hand.timeframe,
	fromTime: hand.fromTime,
	toTime: hand.toTime,
	sourceBars: hand.bars,
	inputs: hand.inputs,
	fill: hand.fill
};
const evidence = { market: [], persistence: [], replay: [] };
const runtime = kit.createQuickJsScriptRuntime();
const current = (bars, asOf, granularity) =>
	kit.readMarketFrame({
		source: { bars },
		rules: { symbol: 'XAUUSD', baseTimeframe: '15m' },
		asOf,
		granularity
	});

// Independent oracle walks UTC bucket boundaries and every required slot from the fixture.
function closedBars(bars, cutoff, period) {
	const byTime = new Map(bars.map((bar) => [bar.time, bar]));
	const result = [];
	for (
		let start = bars[0].time - (bars[0].time % period);
		start + period <= cutoff;
		start += period
	) {
		const slots = [];
		for (let time = start; time < start + period; time += 900)
			slots.push(byTime.get(time));
		if (slots.some((bar) => !bar)) continue;
		result.push({
			time: start,
			open: slots[0].open,
			high: Math.max(...slots.map((x) => x.high)),
			low: Math.min(...slots.map((x) => x.low)),
			close: slots.at(-1).close
		});
	}
	return result;
}

const source = buildInstrument('XAUUSD');
const horizon = source.at(-1).time + 900;
const replay = kit.createDataSession({
	source: { bars: source },
	rules: { baseTimeframe: '15m', symbol: 'XAUUSD' },
	clock: kit.createReplayClock({ start: horizon, horizon })
});
const plotOhlc =
	"function onBar(b,a) { a.plot('o',b.open); a.plot('h',b.high); a.plot('l',b.low); a.plot('c',b.close); }";
for (const [granularity, period] of [
	['15m', 900],
	['1h', 3600],
	['4h', 14400]
]) {
	const expected = closedBars(source, horizon, period);
	const frame = current(source, horizon, granularity);
	const recorded = replay.bars({ granularity });
	const backtest = await kit.runBacktest({
		...fixtureConfig,
		runtime,
		symbol: 'XAUUSD',
		sourceBars: source,
		timeframe: granularity,
		fromTime: source[0].time,
		toTime: horizon,
		scriptSource: plotOhlc
	});
	assert.equal(backtest.status, 'succeeded', JSON.stringify(backtest.error));
	assert.deepEqual(frame.bars, expected);
	assert.deepEqual(recorded.bars, expected);
	assert.deepEqual(
		backtest.barTimes,
		expected.map((b) => b.time)
	);
	for (const [plot, field] of Object.entries({
		o: 'open',
		h: 'high',
		l: 'low',
		c: 'close'
	})) {
		assert.deepEqual(
			backtest.plots[plot],
			expected.map((b) => b[field])
		);
	}
	assert.deepEqual(backtest.unavailable, frame.missing);
	assert.deepEqual(replay.availabilityAt(), frame.missing);
	const old = legacyAggregate(source, granularity);
	const kept = new Set(expected.map((bar) => bar.time));
	evidence.market.push({
		granularity,
		legacyHost: old.length,
		closedBars: expected.length,
		excessLegacyBucketStarts: old
			.filter((bar) => !kept.has(bar.time))
			.map((b) => b.time)
	});
}
assert.deepEqual(
	evidence.market.map((x) => x.excessLegacyBucketStarts.length),
	[0, 1, 3]
);
assert.throws(() => current(source, horizon, '1d'), /unknown granularity/);
assert.throws(() => current(source, horizon, '1w'), /unknown granularity/);
assert.equal(current([], horizon, '15m').status, 'empty-source');

const simple = Array.from({ length: 20 }, (_, i) => ({
	time: i * 900,
	open: i,
	high: i + 2,
	low: i - 1,
	close: i + 1
}));
const gapped = simple.filter((b) => b.time !== 4500);
assert.deepEqual(current(gapped, 7200, '1h').missing, [
	{ status: 'missing', from: 4500, to: 5400 }
]);
assert.deepEqual(current(gapped, 5400, '1h').missing, [
	{ status: 'missing', from: 4500, to: null }
]);
assert.equal(current(simple, 3599, '1h').status, 'no-complete-bars');
assert.deepEqual(current(simple, 2700, '1h').missing, []);
const detached = current(simple, 900, '15m');
detached.bars[0].close = 99;
assert.equal(simple[0].close, 1);
const finalGap = await kit.runBacktest({
	...fixtureConfig,
	sourceBars: gapped,
	fromTime: 0,
	toTime: 7200,
	timeframe: '1h',
	runtime,
	scriptSource: plotOhlc
});
assert.deepEqual(finalGap.unavailable, current(gapped, 7200, '1h').missing);
assert.match(finalGap.assumptions.engine.version, /closed-cutoff/);

const unchanged = { ...fixtureConfig, scriptSource: hand.scriptSource };
const oldRun = await legacy.runBacktest({
	...unchanged,
	runtime: legacy.createQuickJsScriptRuntime()
});
const newRun = await kit.runBacktest({ ...unchanged, runtime });
assert.deepEqual(newRun, oldRun);
const explicit = {
	...fixtureConfig,
	sourceBars: simple,
	fromTime: 0,
	toTime: 7200,
	timeframe: '1h',
	scriptSource:
		"function onBar(b,a){ a.plot('count',a.bars({until:b.time+1}).bars.length); a.order('buy',1); }"
};
const oldCutoff = await legacy.runBacktest({
	...explicit,
	runtime: legacy.createQuickJsScriptRuntime()
});
const newCutoff = await kit.runBacktest({ ...explicit, runtime });
assert.deepEqual(oldCutoff.plots.count, [1, 2]);
assert.deepEqual(newCutoff.plots.count, [0, 1]);
assert.notEqual(oldCutoff.identity.id, newCutoff.identity.id);
assert(newCutoff.trades.length);
assert(newCutoff.trades.every((t) => t.runId === newCutoff.identity.id));
evidence.identities = {
	unchangedHandRun: newRun.identity.id,
	historicalOpenFilter: oldCutoff.identity.id,
	closedHistoricalQuery: newCutoff.identity.id,
	oldCounts: oldCutoff.plots.count,
	correctedCounts: newCutoff.plots.count
};

const future = simple.map((b) =>
	b.time >= 7200
		? { ...b, high: b.high + 9000, close: b.close + 8000 }
		: { ...b }
);
assert(
	Math.max(...future.map((b) => b.high)) >
		Math.max(...simple.map((b) => b.high))
);
const scriptSource =
	"function onBar(b,a){ const p=a.bars().bars; a.plot('max',Math.max(...p.map(x=>x.high))); a.plotSignal('active',b.close>0); if(p.length===1) a.order('buy',1); }";
for (const [tf, cutoff] of [
	['15m', 7200],
	['1h', 7200],
	['4h', 14400]
]) {
	const variant = simple.map((b) =>
		b.time >= cutoff ? { ...b, high: b.high + 9000 } : b
	);
	assert(
		Math.max(...variant.map((b) => b.high)) >
			Math.max(...simple.map((b) => b.high))
	);
	const run = (bars) =>
		kit.runBacktest({
			...fixtureConfig,
			runtime,
			sourceBars: bars,
			timeframe: tf,
			fromTime: 0,
			toTime: cutoff,
			scriptSource
		});
	const [a, b] = await Promise.all([run(simple), run(variant)]);
	assert.equal(a.status, 'succeeded');
	assert.equal(b.status, 'succeeded');
	for (const key of [
		'plots',
		'signals',
		'equity',
		'barTimes',
		'unavailable',
		'stats',
		'unfilledOrders'
	])
		assert.deepEqual(a[key], b[key]);
	const economicFills = (r) => r.trades.map(({ id, runId, ...fill }) => fill);
	assert.deepEqual(economicFills(a), economicFills(b));
	assert.deepEqual(current(simple, cutoff, tf), current(variant, cutoff, tf));
}

function memoryPort(initial = null) {
	let raw = initial;
	return {
		read: () => raw,
		compareAndSwap(expected, next) {
			if (expected !== raw) return false;
			raw = next;
			return true;
		}
	};
}
function latch() {
	let resolve;
	const promise = new Promise((r) => {
		resolve = r;
	});
	return { promise, resolve };
}
const originalDraft = {
	id: 'old',
	name: 'Old',
	source: 'function onBar(){}',
	builtin: false,
	updatedAt: 1
};
const originalBytes = JSON.stringify(
	{ version: 1, drafts: [originalDraft], extension: 'kept' },
	null,
	2
);
const drafts = memoryPort(originalBytes);
const runs = memoryPort();
let failRead = false;
let behavior;
const delayedDrafts = {
	read() {
		if (failRead) throw Error('unreadable');
		return drafts.read();
	},
	async compareAndSwap(expected, next) {
		if (behavior) {
			const f = behavior;
			behavior = null;
			await f();
		}
		return drafts.compareAndSwap(expected, next);
	}
};
const work = kit.createScriptWorkspace({ drafts: delayedDrafts, runs });
const edit = (id, updatedAt = 2) => ({
	...originalDraft,
	id,
	name: id,
	updatedAt,
	source: hand.scriptSource
});
assert.equal((await work.saveDraft(edit('a'))).code, 'READ_NOT_ACKNOWLEDGED');
assert((await work.load()).ok);
assert.equal(drafts.read(), originalBytes);
const entered = latch(),
	release = latch();
behavior = async () => {
	entered.resolve();
	await release.promise;
	throw Error('disk full');
};
const first = work.saveDraft(edit('a'));
await entered.promise;
const second = work.saveDraft(edit('b'));
assert.deepEqual(work.snapshot().drafts, [originalDraft]);
assert.equal(drafts.read(), originalBytes);
release.resolve();
assert.equal((await first).code, 'PORT_ERROR');
assert((await second).ok);
assert.deepEqual(
	work.snapshot().drafts.map((d) => d.id),
	['old', 'b']
);
assert.equal(JSON.parse(drafts.read()).extension, 'kept');
const before = drafts.read();
failRead = true;
assert.equal((await work.deleteDraft('old')).code, 'READ_FAILED');
assert.equal(drafts.read(), before);
failRead = false;
const external = JSON.stringify({
	version: 1,
	drafts: [originalDraft, edit('external')]
});
behavior = async () => {
	drafts.compareAndSwap(before, external);
};
assert.equal((await work.saveDraft(edit('stale'))).code, 'WRITE_REFUSED');
assert.equal(drafts.read(), external);
assert.deepEqual(
	work.snapshot().drafts.map((d) => d.id),
	['old', 'b']
);
assert((await work.load()).ok);
assert.deepEqual(
	work.snapshot().drafts.map((d) => d.id),
	['old', 'external']
);
assert((await work.saveDraft(edit('b'))).ok);
const detachedDrafts = work.snapshot();
detachedDrafts.drafts[0].source = 'mutated';
assert.equal(work.snapshot().drafts[0].source, originalDraft.source);

let rejectRun = true;
const runEntered = latch(),
	releaseRun = latch();
const runPort = {
	read: runs.read,
	async compareAndSwap(expected, next) {
		if (rejectRun) return false;
		runEntered.resolve();
		await releaseRun.promise;
		return runs.compareAndSwap(expected, next);
	}
};
const writer = kit.createScriptWorkspace({ drafts, runs: runPort });
await writer.load();
const options = { ...fixtureConfig, runtime };
assert.equal((await writer.runDraft('b', options, 10)).code, 'WRITE_REFUSED');
assert.equal(runs.read(), null);
assert.deepEqual(writer.snapshot().runs, []);
rejectRun = false;
const pending = writer.runDraft('b', options, 11);
await runEntered.promise;
assert.deepEqual(writer.snapshot().runs, []);
releaseRun.resolve();
const stored = await pending;
assert(stored.ok);
assert.equal(stored.value.id, newRun.identity.id);
const runBytes = runs.read();
stored.value.trades.push({});
assert((await writer.deleteDraft('b')).ok);
assert.equal(runs.read(), runBytes);
const fresh = kit.createScriptWorkspace({ drafts, runs });
assert((await fresh.load()).ok);
assert.deepEqual(fresh.snapshot(), writer.snapshot());
assert.equal(fresh.snapshot().runs[0].trades.length, newRun.trades.length);
const { identity, unfilledOrders, ...legacyRecord } = fresh.snapshot().runs[0];
const legacyRuns = JSON.stringify(
	{ version: 1, runs: [legacyRecord] },
	null,
	2
);
const legacyStore = memoryPort(legacyRuns);
const compatibility = kit.createScriptWorkspace({ drafts, runs: legacyStore });
assert((await compatibility.load()).ok);
assert.equal(legacyStore.read(), legacyRuns);
assert.deepEqual(compatibility.snapshot().runs, [legacyRecord]);
evidence.persistence.push(
	'pre-read refusal',
	'legacy bytes untouched on load',
	'pending snapshot',
	'FIFO rebase after thrown write',
	'unreadable refusal',
	'compare-and-swap conflict',
	'explicit recovery',
	'detached snapshots',
	'refused run append',
	'delayed run commit',
	'draft deletion preserves run bytes',
	'fresh restart matches last successful commit'
);

const memory = new Map();
const storage = {
	getItem: (k) => memory.get(k) ?? null,
	setItem: (k, v) => memory.set(k, v),
	removeItem: (k) => memory.delete(k)
};
const replayPort = () =>
	kitSession(createStorageReplayPort(storage, 'X.replay'));
function kitSession(port) {
	const clock = kit.createReplayClock({ start: 0, horizon: 14400 });
	const session = new kit.ReplaySession(
		{ clock, persistence: port },
		{ symbol: 'X', genId: () => 'level' }
	);
	session.acknowledgeState(port.read());
	return session;
}
const playing = replayPort();
assert((await playing.start(900)).ok);
assert((await playing.step(900)).ok);
assert((await playing.createLevel(3, 'price')).ok);
const fromDisk = replayPort();
assert((await fromDisk.restore()).ok);
assert.deepEqual(fromDisk.currentState(), playing.currentState());
assert.equal(fromDisk.levelsAll()[0].symbol, 'X');
const bytesBefore = storage.getItem('X.replay');
const restoreEntered = latch(),
	restoreRelease = latch();
const port = createStorageReplayPort(storage, 'X.replay');
let waitOnce = true;
const delayedSession = kitSession({
	...port,
	async write(record) {
		if (waitOnce) {
			waitOnce = false;
			restoreEntered.resolve();
			await restoreRelease.promise;
			return { ok: false, code: 'FULL', message: 'Refused' };
		}
		return port.write(record);
	}
});
assert.equal(delayedSession.currentState().stepIndex, 2);
const pendingRestore = delayedSession.restore();
await restoreEntered.promise;
const committedBefore = delayedSession.currentState();
const queuedRestore = delayedSession.restore();
assert.equal(storage.getItem('X.replay'), bytesBefore);
assert.equal(committedBefore.instant, 0);
restoreRelease.resolve();
assert.equal((await pendingRestore).code, 'WRITE_REFUSED');
assert((await queuedRestore).ok);
assert.deepEqual(delayedSession.currentState(), playing.currentState());
storage.setItem('X.replay', 'broken');
assert.equal((await fromDisk.step(900)).code, 'READ_FAILED');
assert.equal(storage.getItem('X.replay'), 'broken');
storage.setItem('X.replay', bytesBefore);
assert((await fromDisk.reset()).ok);
assert.equal(storage.getItem('X.replay'), null);

const scalar = createStorageRecordPort(storage, 'fresh.drafts');
assert(await scalar.compareAndSwap(null, originalBytes));
assert.equal(await scalar.compareAndSwap(null, 'bad'), false);
assert.equal(await scalar.read(), originalBytes);
assert.equal(storage.getItem('g3.scripts.v1'), null);
evidence.replay.push(
	'symbol stamped',
	'step and level restored',
	'unreadable record preserved',
	'durable reset',
	'isolated namespace'
);
console.log(JSON.stringify(evidence, null, 2));
