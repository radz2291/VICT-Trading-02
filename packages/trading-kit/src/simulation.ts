import { evaluateBacktestRule } from './backtest.js';
import { assertGranularity } from './data.js';
import { executeFill, type PositionBook } from './fill.js';
import { canonicalJson, sha256Hex, type RunIdentity } from './identity.js';
import { readMarketFrame } from './market-frame.js';
import type { RuntimeLimits, ScriptRuntime } from './script.js';
import { TF_SECONDS, type Bar, type FillAssumptions, type Granularity, type SimulatedFill } from './types.js';

export const SIMULATION_MODEL_ID = 'vict-trading-simulation@1';

export interface SimulationScope {
	mode: 'replay' | 'paper';
	accountId: string;
	streamId: string;
	symbol: string;
	timeframe: Granularity;
	baseTimeframe: Granularity;
	sourceId: string;
	sourceRevision: string;
}

export interface SimulationConfig {
	scope: SimulationScope;
	sourceBars: readonly Bar[];
	start: number;
	horizon: number;
	fill: FillAssumptions;
}

export interface SimulationOrderInput {
	side: 'buy' | 'sell';
	size: number;
	stop?: number;
	target?: number;
}

interface CommandHeader {
	id: string;
	scope: SimulationScope;
	clock: number;
}

export type SimulationCommand = CommandHeader & (
	| { kind: 'submit'; order: SimulationOrderInput }
	| { kind: 'advance' | 'finish' }
);

export interface SimulationRuleRequest extends CommandHeader {
	scriptSource: string;
	inputs: Record<string, number | string | boolean>;
	runtime: ScriptRuntime;
	limits?: Partial<RuntimeLimits>;
}

export interface SimulationRuleCommand extends Omit<SimulationRuleRequest, 'runtime'> {
	kind: 'rule';
	runtime: Pick<ScriptRuntime, 'kind' | 'version'>;
}

export interface SimulationOrder extends SimulationOrderInput {
	id: string;
	commandId: string;
	origin: 'manual' | 'rule';
	signalBarTime: number;
	status: 'pending' | 'filled' | 'unfilled';
	reason?: 'range-ended';
}

export interface SimulationFill extends SimulatedFill {
	orderId: string;
	reason: 'entry' | 'stop' | 'gap-stop' | 'target' | 'stop-first';
	barClosedAt: number;
	avgPriceAfter: number;
}

export interface SimulationReceipt {
	commandId: string;
	requestIdentity: string;
	executionId: string;
	scope: SimulationScope;
	modelId: typeof SIMULATION_MODEL_ID;
	asOf: number;
	kind: 'submit' | 'advance' | 'finish' | 'rule-idle';
	reason: 'order-queued' | 'clock-advanced' | 'range-ended' | 'no-order';
	orders: SimulationOrder[];
	fills: SimulationFill[];
	ruleRevision?: RunIdentity;
}

interface Protection {
	orderId: string;
	signalBarTime: number;
	stop?: number;
	target?: number;
}

export interface SimulationState extends PositionBook {
	version: 1;
	executionId: string;
	scope: SimulationScope;
	modelId: typeof SIMULATION_MODEL_ID;
	fill: FillAssumptions;
	asOf: number;
	finished: boolean;
	protection: Protection | null;
	orders: SimulationOrder[];
	fills: SimulationFill[];
	receipts: SimulationReceipt[];
}

export interface SimulationRefusal {
	ok: false;
	code: string;
	message: string;
}

export type SimulationResult =
	| { ok: true; state: SimulationState; receipt: SimulationReceipt }
	| SimulationRefusal;

export interface Simulation {
	initialState(): SimulationState;
	apply(state: SimulationState, command: SimulationCommand): SimulationResult;
	evaluateRule(state: SimulationState, request: SimulationRuleRequest): Promise<SimulationResult>;
	applyRuleCommand(state: SimulationState, command: SimulationRuleCommand, runtime: ScriptRuntime): Promise<SimulationResult>;
}

const reject = (code: string, message: string): SimulationRefusal => ({ ok: false, code, message });
const positive = (value: number) => Number.isFinite(value) && value > 0;
const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const limitNames = new Set(['deadlineMs', 'memoryLimitBytes', 'stackBytes']);

function pinRuleValues(value: unknown, isAllowed: (key: string, value: unknown) => boolean) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) return null;
	const pinned: Record<string, unknown> = {};
	for (const key of Reflect.ownKeys(value)) {
		if (typeof key !== 'string' || key === '__proto__') return null;
		const property = Object.getOwnPropertyDescriptor(value, key);
		if (!property?.enumerable || !Object.hasOwn(property, 'value') || !isAllowed(key, property.value)) return null;
		pinned[key] = property.value;
	}
	return pinned;
}

function scopeParts(scope: SimulationScope) {
	return [
		scope.mode, scope.accountId, scope.streamId, scope.symbol,
		scope.timeframe, scope.baseTimeframe, scope.sourceId, scope.sourceRevision
	];
}

function protectionExit(protection: Protection, position: number, bar: Bar) {
	const { stop, target } = protection;
	const long = position > 0;
	if (stop !== undefined && (long ? bar.open < stop : bar.open > stop)) {
		return { basePrice: bar.open, reason: 'gap-stop' as const };
	}
	if (stop !== undefined && bar.open === stop) return { basePrice: stop, reason: 'stop' as const };
	if (target !== undefined && (long ? bar.open >= target : bar.open <= target)) {
		return { basePrice: target, reason: 'target' as const };
	}
	const stopHit = stop !== undefined && (long ? bar.low <= stop : bar.high >= stop);
	const targetHit = target !== undefined && (long ? bar.high >= target : bar.low <= target);
	if (stopHit) return { basePrice: stop, reason: targetHit ? 'stop-first' as const : 'stop' as const };
	if (targetHit) return { basePrice: target, reason: 'target' as const };
	return null;
}

/** One deterministic account stream. Surviving snapshots and receipts are plain JSON. */
export function createSimulation(config: SimulationConfig): Simulation {
	const scope = { ...config.scope };
	const fill = { ...config.fill };
	const { start, horizon } = config;
	if (!['replay', 'paper'].includes(scope.mode) || !scopeParts(scope).every(hasText)) {
		throw new Error('Simulation requires an explicit replay or paper account and source scope');
	}
	assertGranularity(scope.baseTimeframe, scope.timeframe);
	if (!Number.isSafeInteger(start) || !Number.isSafeInteger(horizon) || start > horizon) {
		throw new Error('Simulation requires ordered whole-second market bounds');
	}
	if (fill.model !== 'next-bar-open' || !positive(fill.startingCash) ||
		![fill.spread, fill.slippage, fill.commission].every((cost) => Number.isFinite(cost) && cost >= 0)) {
		throw new Error('Simulation requires finite next-bar-open fill assumptions');
	}
	const baseSeconds = TF_SECONDS[scope.baseTimeframe];
	const seconds = TF_SECONDS[scope.timeframe];
	const bars = config.sourceBars.map((bar, index, all) => {
		const { time, open, high, low, close } = bar;
		if (!Number.isSafeInteger(time) || time % baseSeconds !== 0 ||
			(index > 0 && time <= all[index - 1].time) ||
			![open, high, low, close].every(positive) ||
			high < Math.max(open, close) || low > Math.min(open, close)) {
			throw new Error('Simulation source bars require sorted, complete OHLC values on base slots');
		}
		return { time, open, high, low, close };
	});
	const scopeId = JSON.stringify(scopeParts(scope));
	const executionId = canonicalJson({
		modelId: SIMULATION_MODEL_ID, scope: scopeParts(scope), start, horizon, fill: { ...fill }
	});
	const getFrame = (asOf: number) => readMarketFrame({
		source: { bars },
		rules: { symbol: scope.symbol, baseTimeframe: scope.baseTimeframe },
		asOf, granularity: scope.timeframe
	});
	const initialState = (): SimulationState => ({
		version: 1, executionId, scope: { ...scope }, modelId: SIMULATION_MODEL_ID, fill: { ...fill },
		asOf: start, finished: false, cash: fill.startingCash, position: 0, avgPrice: 0,
		protection: null, orders: [], fills: [], receipts: []
	});

	function validateHeader(state: SimulationState, command: CommandHeader): SimulationRefusal | undefined {
		if (!command?.scope || JSON.stringify(scopeParts(command.scope)) !== scopeId) {
			return reject('SIMULATION_SCOPE_MISMATCH', 'Command belongs to a different mode, account, or market source');
		}
		if (state?.executionId !== executionId || !state.scope ||
			JSON.stringify(scopeParts(state.scope)) !== scopeId ||
			state.modelId !== SIMULATION_MODEL_ID || state.version !== 1) {
			return reject('SIMULATION_SNAPSHOT_MISMATCH', 'Snapshot belongs to a different simulation');
		}
		if (!hasText(command.id) || !Number.isSafeInteger(command.clock) || command.clock < start || command.clock > horizon) {
			return reject('SIMULATION_COMMAND_INVALID', 'Command requires an identifier and a clock within the market bounds');
		}
		if (!Number.isSafeInteger(state.asOf) || state.asOf < start || state.asOf > horizon ||
			typeof state.finished !== 'boolean' || ![state.cash, state.position, state.avgPrice].every(Number.isFinite) ||
			!Array.isArray(state.orders) || !Array.isArray(state.fills) || !Array.isArray(state.receipts)) {
			return reject('SIMULATION_SNAPSHOT_INVALID', 'Snapshot contains invalid simulation state');
		}
	}

	function priorResult(state: SimulationState, id: string, requestIdentity: string): SimulationResult | undefined {
		const receipt = state.receipts.find((value) => value.commandId === id);
		if (!receipt) return;
		return receipt.requestIdentity === requestIdentity
			? { ok: true, state, receipt }
			: reject('SIMULATION_COMMAND_CONFLICT', 'Command identifier was already used for a different request');
	}

	function commit(
		next: SimulationState, id: string, requestIdentity: string,
		kind: SimulationReceipt['kind'], reason: SimulationReceipt['reason'],
		orders: SimulationOrder[], fills: SimulationFill[], ruleRevision?: RunIdentity
	): SimulationResult {
		const receipt: SimulationReceipt = {
			commandId: id, requestIdentity, executionId, modelId: SIMULATION_MODEL_ID,
			scope: { ...scope }, asOf: next.asOf, kind, reason, orders, fills,
			...(ruleRevision ? { ruleRevision } : {})
		};
		return { ok: true, state: { ...next, receipts: [...next.receipts, receipt] }, receipt };
	}

	function closedCandle(state: SimulationState, clock: number, suppliedFrame?: ReturnType<typeof getFrame>): Bar | SimulationRefusal {
		if (state.finished) return reject('SIMULATION_FINISHED', 'Simulation has finished');
		if (clock !== state.asOf) return reject('SIMULATION_STALE_CLOCK', 'Decision must use the committed market clock');
		const last = (suppliedFrame ?? getFrame(clock)).bars.at(-1);
		if (!last || last.time + seconds !== clock) {
			return reject('SIMULATION_CANDLE_UNAVAILABLE', 'A completed candle is required at the decision clock');
		}
		return last;
	}

	function submit(
		state: SimulationState, command: CommandHeader, order: SimulationOrderInput, bar: Bar,
		requestIdentity: string, ruleRevision?: RunIdentity
	): SimulationResult {
		if (state.orders.some((value) => value.status === 'pending')) {
			return reject('SIMULATION_ORDER_PENDING', 'An order is already pending for the next complete candle');
		}
		const { side, size, stop, target } = order;
		const long = side === 'buy';
		const protectedOrder = stop !== undefined || target !== undefined;
		if (protectedOrder && state.position !== 0) {
			return reject('SIMULATION_PROTECTION_CONFLICT', 'Attach protection when opening a flat position');
		}
		if (state.protection && (long === (state.position > 0) || size > Math.abs(state.position))) {
			return reject('SIMULATION_PROTECTION_CONFLICT', 'A protected position may be reduced or closed');
		}
		if ((stop !== undefined && !(long ? stop < bar.close : stop > bar.close)) ||
			(target !== undefined && !(long ? target > bar.close : target < bar.close))) {
			return reject('SIMULATION_PROTECTION_INVALID', 'Stop and target must be on the correct side of the decision close');
		}
		const queued: SimulationOrder = {
			id: JSON.stringify([executionId, command.id]),
			commandId: command.id, side, size, signalBarTime: bar.time,
			status: 'pending', origin: ruleRevision ? 'rule' : 'manual',
			...(stop === undefined ? {} : { stop }),
			...(target === undefined ? {} : { target })
		};
		return commit(
			{ ...state, orders: [...state.orders, queued] },
			command.id, requestIdentity, 'submit', 'order-queued', [queued], [], ruleRevision
		);
	}

	function advance(
		state: SimulationState, command: CommandHeader, requestIdentity: string, finish: boolean
	): SimulationResult {
		if (state.finished) return reject('SIMULATION_FINISHED', 'Simulation has finished');
		if (command.clock < state.asOf || (!finish && command.clock === state.asOf) || (finish && command.clock !== horizon)) {
			return reject('SIMULATION_STALE_CLOCK', 'Advance must move forward, and finish must use the market horizon');
		}
		const next = { ...state, orders: [...state.orders], fills: [...state.fills], asOf: command.clock };
		const changed: SimulationOrder[] = [];
		const fills: SimulationFill[] = [];
		const pendingIndex = next.orders.findIndex((value) => value.status === 'pending');

		function bookFill(order: Pick<SimulatedFill, 'side' | 'size' | 'signalBarTime'>, orderId: string,
			bar: Bar, basePrice: number, reason: SimulationFill['reason']) {
			const result = executeFill(next, order, bar.time, basePrice, fill);
			const event: SimulationFill = {
				...result.fill, runId: executionId, id: JSON.stringify([orderId, reason === 'entry' ? 'entry' : 'exit']),
				orderId, reason, barClosedAt: bar.time + seconds, avgPriceAfter: result.book.avgPrice
			};
			Object.assign(next, result.book);
			next.fills.push(event);
			fills.push(event);
		}

		for (const bar of getFrame(command.clock).bars) {
			if (bar.time + seconds <= state.asOf) continue;
			const pending = next.orders[pendingIndex];
			if (pending?.status === 'pending' && bar.time >= pending.signalBarTime + seconds) {
				bookFill(pending, pending.id, bar, bar.open, 'entry');
				const settled: SimulationOrder = { ...pending, status: 'filled' };
				next.orders[pendingIndex] = settled;
				changed.push(settled);
				if (next.position === 0) next.protection = null;
				if (pending.stop !== undefined || pending.target !== undefined) {
					next.protection = {
						orderId: pending.id, signalBarTime: pending.signalBarTime,
						...(pending.stop === undefined ? {} : { stop: pending.stop }),
						...(pending.target === undefined ? {} : { target: pending.target })
					};
				}
			}
			if (!next.protection || next.position === 0) continue;
			const outcome = protectionExit(next.protection, next.position, bar);
			if (!outcome) continue;
			const { orderId, signalBarTime } = next.protection;
			bookFill({
				side: next.position > 0 ? 'sell' : 'buy', size: Math.abs(next.position), signalBarTime
			}, orderId, bar, outcome.basePrice, outcome.reason);
			next.protection = null;
		}

		if (![next.cash, next.position, next.avgPrice].every(Number.isFinite) ||
			fills.some(({ fillPrice }) => !Number.isFinite(fillPrice))) {
			return reject('SIMULATION_VALUE_OVERFLOW', 'Order or costs exceed the simulation numeric range');
		}
		if (finish) {
			next.finished = true;
			const pending = next.orders[pendingIndex];
			if (pending?.status === 'pending') {
				const terminal: SimulationOrder = { ...pending, status: 'unfilled', reason: 'range-ended' };
				next.orders[pendingIndex] = terminal;
				changed.push(terminal);
			}
		}
		return commit(next, command.id, requestIdentity,
			finish ? 'finish' : 'advance', finish ? 'range-ended' : 'clock-advanced', changed, fills);
	}

	const simulation: Simulation = {
		initialState,
		apply(state, command) {
			const invalid = validateHeader(state, command);
			if (invalid) return invalid;
			const { kind, id, clock } = command;
			if (kind === 'submit') {
				const { order } = command;
				if (!order || !['buy', 'sell'].includes(order.side) || !positive(order.size) ||
					(order.stop !== undefined && !positive(order.stop)) ||
					(order.target !== undefined && !positive(order.target))) {
					return reject('SIMULATION_ORDER_INVALID', 'Order requires a side, positive size and valid protection prices');
				}
				const identity = JSON.stringify([kind, clock, order.side, order.size, order.stop, order.target]);
				const prior = priorResult(state, id, identity);
				if (prior) return prior;
				const candle = closedCandle(state, clock);
				return 'ok' in candle ? candle : submit(state, command, order, candle, identity);
			}
			if (kind !== 'advance' && kind !== 'finish') {
				return reject('SIMULATION_COMMAND_INVALID', 'Unsupported simulation command');
			}
			const identity = JSON.stringify([kind, clock]);
			return priorResult(state, id, identity) ?? advance(state, command, identity, kind === 'finish');
		},
		async evaluateRule(state, request) {
			const invalid = validateHeader(state, request);
			if (invalid) return invalid;
			const { clock, id, runtime, scriptSource } = request;
			if (!hasText(scriptSource) || !hasText(runtime?.kind) || !hasText(runtime?.version) || typeof runtime.run !== 'function') {
				return reject('SIMULATION_RULE_INVALID', 'Rule requires source, a runtime and finite scalar inputs');
			}
			const inputs = pinRuleValues(request.inputs, (_key, value) =>
				typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)
			) as SimulationRuleRequest['inputs'] | null;
			const limits = request.limits === undefined ? {} : pinRuleValues(request.limits, (key, value) =>
				limitNames.has(key) && Number.isSafeInteger(value) && (value as number) > 0
			) as SimulationRuleRequest['limits'] | null;
			if (!inputs || !limits) {
				return reject('SIMULATION_RULE_INVALID', 'Rule inputs must be finite scalars, and explicit runtime limits must be positive integers');
			}
			const pinnedRuntime: ScriptRuntime = { kind: runtime.kind, version: runtime.version, run: runtime.run.bind(runtime) };
			let identity: string;
			try {
				identity = await sha256Hex(canonicalJson({
					kind: 'rule', clock, scriptSource, inputs,
					runtime: { kind: pinnedRuntime.kind, version: pinnedRuntime.version }, limits
				}));
			} catch {
				return reject('SIMULATION_RULE_INVALID', 'Rule inputs could not be pinned');
			}
			const prior = priorResult(state, id, identity);
			if (prior) return prior;
			const frame = getFrame(clock);
			const candle = closedCandle(state, clock, frame);
			if ('ok' in candle) return candle;
			const base = bars.filter((bar) => bar.time + baseSeconds <= clock);
			const bookAtBar = (bar: Bar): PositionBook => {
				for (let i = state.fills.length - 1; i >= 0; i--) {
					const event = state.fills[i];
					if (event.barClosedAt <= bar.time + seconds) {
						return { cash: event.cashAfter, position: event.positionAfter, avgPrice: event.avgPriceAfter };
					}
				}
				return { cash: fill.startingCash, position: 0, avgPrice: 0 };
			};
			try {
				const result = await evaluateBacktestRule({
					symbol: scope.symbol, baseTimeframe: scope.baseTimeframe, timeframe: scope.timeframe,
					fromTime: frame.bars[0].time, toTime: clock, sourceBars: base, fill,
					runtime: pinnedRuntime, scriptSource, inputs, limits
				}, bookAtBar);
				if (result.status !== 'succeeded') {
					return reject(result.error?.code ?? 'SIMULATION_RULE_FAILED', result.error?.message ?? 'Simulated rule failed');
				}
				const intent = result.unfilledOrders.find((order) => order.signalBarTime === candle.time);
				return intent
					? submit(state, request, intent, candle, identity, result.identity)
					: commit(state, id, identity, 'rule-idle', 'no-order', [], [], result.identity);
			} catch (error) {
				return reject('SIMULATION_RULE_FAILED', error instanceof Error ? error.message : 'Simulated rule failed');
			}
		},
		async applyRuleCommand(state, command, runtime) {
			const invalid = validateHeader(state, command);
			if (invalid) return invalid;
			if (command.kind !== 'rule' || !command.runtime ||
				command.runtime.kind !== runtime?.kind || command.runtime.version !== runtime?.version) {
				return reject('SIMULATION_RUNTIME_MISMATCH', 'Rule command requires its pinned runtime revision');
			}
			return simulation.evaluateRule(state, { ...command, runtime });
		}
	};
	return simulation;
}
