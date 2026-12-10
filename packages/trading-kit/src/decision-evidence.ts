import { scriptRevision, sha256Hex, type RunIdentity } from './identity.js';
import type { ScriptRecordPort } from './script-workspace.js';
import { TF_SECONDS, type Bar, type Granularity } from './types.js';

export interface DecisionEvidenceScope {
	mode: 'replay' | 'paper';
	accountId: string;
	streamId: string;
	symbol: string;
	timeframe: Granularity;
	baseTimeframe: Granularity;
	sourceId: string;
	sourceRevision: string;
}

export interface DecisionEvidenceState {
	scope: DecisionEvidenceScope;
	executionId: string;
	modelId: string;
	asOf: number;
}

interface CommandHeader {
	id: string;
	scope: DecisionEvidenceScope;
	clock: number;
}

export type DecisionEvidenceCommand = CommandHeader & (
	| { kind: 'submit' | 'advance' | 'finish' }
	| { kind: 'rule'; scriptSource: string; inputs: Record<string, number | string | boolean>;
		runtime: { kind: string; version: string } }
);

export interface DecisionEvidenceReceipt {
	scope: DecisionEvidenceScope;
	executionId: string;
	modelId: string;
	asOf: number;
	commandId: string;
	kind: 'submit' | 'advance' | 'finish' | 'rule-idle';
	reason: string;
	ruleRevision?: RunIdentity;
	orders: readonly { id: string; commandId: string; status: string;
		origin: 'manual' | 'rule'; signalBarTime: number }[];
	fills: readonly unknown[];
}

export interface DecisionRunIdentity {
	id: string;
	scriptRevision: string;
	runtime?: { kind: string; version: string };
}

/** Trusted chart/strategy observation supplied by the consumer for this committed state. */
export interface CapturedDecisionMarket {
	bars: readonly Bar[];
	run?: DecisionRunIdentity;
}

export interface DecisionEvidenceContext extends DecisionEvidenceState, CapturedDecisionMarket {}

/** The caller supplies proof from an enabled detector and authenticates it through verifyOpportunity. */
export interface DecisionOpportunity {
	id: string;
	detector: { id: string; revision: string };
	scope: DecisionEvidenceScope;
	detectedAt: number;
	expiresAt: number;
}

export interface TakenDecision {
	kind: 'taken';
	opportunity?: DecisionOpportunity;
}

export type ObservedDecision =
	| { kind: 'manual-note'; note: string }
	| { kind: 'declined' | 'missed'; opportunity: DecisionOpportunity };

type Decision = TakenDecision | ObservedDecision;

export type DecisionEvidenceRecord = { id: string; context: DecisionEvidenceContext } &
	(ObservedDecision | (TakenDecision & { orderId: string; origin: 'manual' | 'mechanical' }));

type Failure = { ok: false; code: string; message: string };
type Outcome<T> = { ok: true; value: T } | Failure;
type Awaitable<T> = T | Promise<T>;

export interface DecisionEvidenceOptions<
	State extends DecisionEvidenceState,
	Command extends DecisionEvidenceCommand,
	Receipt extends DecisionEvidenceReceipt
> {
	port: ScriptRecordPort;
	initialState: State;
	capture(state: State): CapturedDecisionMarket;
	/** Pure simulation transition. The store owns the sole durable effect. */
	apply(state: State, command: Command): Awaitable<{ ok: true; state: State; receipt: Receipt } | Failure>;
	verifyOpportunity?(opportunity: DecisionOpportunity, context: DecisionEvidenceContext): boolean;
}

interface Pending<Command> {
	id: string;
	request: string;
	command: Command;
	decision?: TakenDecision;
	context: DecisionEvidenceContext;
}

interface Commit<Receipt> {
	id: string;
	request: string;
	receipt?: Receipt;
	decision?: DecisionEvidenceRecord;
	refusal?: Failure;
}

interface Ledger<State, Command, Receipt> {
	version: 1;
	state: State;
	commits: Commit<Receipt>[];
	pending: Pending<Command> | null;
}

export interface DecisionEvidenceSnapshot<State, Command, Receipt> {
	state: State;
	decisions: DecisionEvidenceRecord[];
	receipts: Receipt[];
	pending: Pick<Pending<Command>, 'id' | 'command' | 'context'> | null;
}

const success = <T>(value: T): Outcome<T> => ({ ok: true, value });
const refuse = (code: string, message: string): Failure => ({ ok: false, code, message });
const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const isInstant = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
const isTimeframe = (value: unknown): value is Granularity =>
	typeof value === 'string' && Object.hasOwn(TF_SECONDS, value);
const exactKeys = (value: Record<string, unknown>, keys: string[]) =>
	Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

function validScope(value: unknown): value is DecisionEvidenceScope {
	return isRecord(value) &&
		exactKeys(value, ['mode', 'accountId', 'streamId', 'symbol', 'timeframe', 'baseTimeframe', 'sourceId', 'sourceRevision']) &&
		(value.mode === 'replay' || value.mode === 'paper') && nonempty(value.accountId) &&
		nonempty(value.streamId) && nonempty(value.symbol) && isTimeframe(value.timeframe) &&
		isTimeframe(value.baseTimeframe) && TF_SECONDS[value.timeframe] >= TF_SECONDS[value.baseTimeframe] &&
		nonempty(value.sourceId) && nonempty(value.sourceRevision);
}

/** A stable JSON encoding that preserves every own JSON key, including __proto__. */
function exactJson(value: unknown): string {
	const active = new WeakSet<object>();
	function keep(item: unknown): unknown {
		if (item === null || typeof item === 'boolean' || typeof item === 'string' ||
			(typeof item === 'number' && Number.isFinite(item))) return item;
		if (!item || typeof item !== 'object' || active.has(item)) throw Error('Expected acyclic JSON data');
		active.add(item);
		try {
			if (Array.isArray(item)) {
				if (Reflect.ownKeys(item).length !== item.length + 1) throw Error('Invalid JSON array');
				return Array.from({ length: item.length }, (_, index) => keep(ownValue(item, String(index))));
			}
			const proto = Object.getPrototypeOf(item);
			if (proto !== Object.prototype && proto !== null) throw Error('Expected a plain JSON object');
			const keys = Reflect.ownKeys(item);
			if (!keys.every((key): key is string => typeof key === 'string')) throw Error('Invalid JSON key');
			return Object.fromEntries(keys.sort().map((key) => [key, keep(ownValue(item, key))]));
		} finally {
			active.delete(item);
		}
	}
	return JSON.stringify(keep(value));
}

function ownValue(object: object, key: string): unknown {
	const descriptor = Object.getOwnPropertyDescriptor(object, key);
	if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) throw Error('Expected JSON data property');
	return descriptor.value;
}

function copy<T>(value: T): T {
	return JSON.parse(exactJson(value)) as T;
}

function validBinding(value: unknown): value is DecisionEvidenceState {
	return isRecord(value) && validScope(value.scope) && nonempty(value.executionId) &&
		nonempty(value.modelId) && isInstant(value.asOf);
}

function sameBinding(a: DecisionEvidenceState, b: DecisionEvidenceState): boolean {
	return a.executionId === b.executionId && a.modelId === b.modelId &&
		exactJson(a.scope) === exactJson(b.scope);
}

export function decisionEvidenceKey(namespace: string, scope: DecisionEvidenceScope): string {
	if (!nonempty(namespace) || !validScope(scope)) throw Error('Decision evidence requires a namespace and exact scope');
	return exactJson([namespace, 'vict-trading-decision-evidence-v1', scope]);
}

function validOpportunity(value: unknown): value is DecisionOpportunity {
	return isRecord(value) &&
		exactKeys(value, ['id', 'detector', 'scope', 'detectedAt', 'expiresAt']) &&
		nonempty(value.id) && isRecord(value.detector) && exactKeys(value.detector, ['id', 'revision']) &&
		nonempty(value.detector.id) && nonempty(value.detector.revision) && validScope(value.scope) &&
		isInstant(value.detectedAt) && isInstant(value.expiresAt) && value.detectedAt < value.expiresAt;
}

function validDecision(value: unknown): value is Decision {
	if (!isRecord(value)) return false;
	switch (value.kind) {
		case 'manual-note':
			return exactKeys(value, ['kind', 'note']) && nonempty(value.note);
		case 'taken':
			return exactKeys(value, ['kind']) ||
				(exactKeys(value, ['kind', 'opportunity']) && validOpportunity(value.opportunity));
		case 'declined':
		case 'missed':
			return exactKeys(value, ['kind', 'opportunity']) && validOpportunity(value.opportunity);
		default:
			return false;
	}
}

function validCapture(value: unknown, state: DecisionEvidenceState): value is CapturedDecisionMarket {
	if (!isRecord(value) || !Array.isArray(value.bars) ||
		!(exactKeys(value, ['bars']) || exactKeys(value, ['bars', 'run']))) return false;
	if (Object.hasOwn(value, 'run') && (!isRecord(value.run) ||
		!(exactKeys(value.run, ['id', 'scriptRevision']) ||
			(exactKeys(value.run, ['id', 'scriptRevision', 'runtime']) && validRuntime(value.run.runtime))) ||
		!nonempty(value.run.id) || !nonempty(value.run.scriptRevision))) return false;
	const seconds = TF_SECONDS[state.scope.timeframe];
	let lastClose = -Infinity;
	for (const bar of value.bars) {
		if (!isRecord(bar) || !isInstant(bar.time) || bar.time < lastClose ||
			bar.time % seconds !== 0 || bar.time + seconds > state.asOf) return false;
		const { open, high, low, close } = bar;
		if (typeof open !== 'number' || typeof high !== 'number' || typeof low !== 'number' ||
			typeof close !== 'number' || ![open, high, low, close].every(Number.isFinite) ||
			high < Math.max(open, close) || low > Math.min(open, close)) return false;
		lastClose = bar.time + seconds;
	}
	return true;
}

function validRuntime(value: unknown): value is { kind: string; version: string } {
	return isRecord(value) && exactKeys(value, ['kind', 'version']) &&
		nonempty(value.kind) && nonempty(value.version);
}

function validCommand(value: unknown): value is DecisionEvidenceCommand {
	if (!isRecord(value) || !nonempty(value.id) || !validScope(value.scope) || !isInstant(value.clock)) return false;
	switch (value.kind) {
		case 'submit':
		case 'advance':
		case 'finish':
			return true;
		case 'rule':
			return typeof value.scriptSource === 'string' && validRuntime(value.runtime) &&
				isRecord(value.inputs) && Object.values(value.inputs).every((input) =>
					typeof input === 'number' || typeof input === 'string' || typeof input === 'boolean');
		default:
			return false;
	}
}

function orderAdmission(
	receipt: DecisionEvidenceReceipt, origin: 'manual' | 'rule', signalBarTime: number | undefined
): string | null {
	if (receipt.reason !== 'order-queued' || receipt.orders.length !== 1 || receipt.fills.length !== 0) return null;
	const [order] = receipt.orders;
	return isRecord(order) && nonempty(order.id) && order.commandId === receipt.commandId &&
		order.status === 'pending' && order.origin === origin &&
		order.signalBarTime === signalBarTime ? order.id : null;
}

async function matchingRuleRun(
	command: Extract<DecisionEvidenceCommand, { kind: 'rule' }>,
	expected: DecisionRunIdentity | undefined,
	returned: RunIdentity | undefined
): Promise<DecisionRunIdentity> {
	if (!expected || !returned || !nonempty(returned.canonical) ||
		(await sha256Hex(returned.canonical)) !== returned.id) throw Error('Invalid run identity');
	const pinned = JSON.parse(returned.canonical);
	if (!isRecord(pinned) || pinned.kind !== 'run-identity-v1' || pinned.scriptRevision !== expected.scriptRevision ||
		pinned.symbol !== command.scope.symbol || pinned.timeframe !== command.scope.timeframe ||
		!nonempty(pinned.dataRevision) || !isRecord(pinned.range) || pinned.range.toTime !== command.clock ||
		!validRuntime(pinned.runtime) || exactJson(pinned.runtime) !== exactJson(command.runtime) ||
		exactJson(pinned.inputs) !== exactJson(command.inputs)) throw Error('Wrong rule inputs or runtime');
	return { ...expected, id: returned.id };
}

/** One CAS journal per immutable execution scope. A pending intent is visible but has no committed effect. */
export function createDecisionEvidenceStore<
	State extends DecisionEvidenceState,
	Command extends DecisionEvidenceCommand,
	Receipt extends DecisionEvidenceReceipt
>(options: DecisionEvidenceOptions<State, Command, Receipt>) {
	const initialState = copy(options.initialState);
	if (!validBinding(initialState)) throw Error('Decision evidence requires an exact initial execution binding');
	let present = false;
	let tail: Promise<unknown> = Promise.resolve();

	function enqueue<T>(job: () => Promise<T>): Promise<T> {
		const next = tail.then(job);
		tail = next.catch(() => {});
		return next;
	}

	async function read(): Promise<Outcome<{ raw: string | null; ledger: Ledger<State, Command, Receipt> }>> {
		let raw: string | null;
		try {
			raw = await options.port.read();
		} catch {
			return refuse('READ_FAILED', 'Could not read decision evidence');
		}
		if (raw === null) {
			if (present) return refuse('LEDGER_MISSING', 'A previously read decision ledger is missing');
			return success({ raw, ledger: { version: 1, state: copy(initialState), commits: [], pending: null } });
		}
		present = true;
		try {
			const envelope = JSON.parse(raw);
			if (!isRecord(envelope) || !nonempty(envelope.digest) ||
				(await sha256Hex(exactJson(envelope.ledger))) !== envelope.digest) throw Error('Invalid digest');
			const data = envelope.ledger;
			if (!isRecord(data) || data.version !== 1 || !validBinding(data.state) ||
				!Array.isArray(data.commits) || !(data.pending === null || isRecord(data.pending))) throw Error('Invalid schema');
			if (!sameBinding(initialState, data.state)) {
				return refuse('LEDGER_MISMATCH', 'Stored decision evidence belongs to another execution');
			}
			// The digest detects altered or interrupted bytes. Only this store creates version 1 entries.
			return success({ raw, ledger: data as unknown as Ledger<State, Command, Receipt> });
		} catch {
			return refuse('CORRUPT_LEDGER', 'Decision evidence failed its version or integrity check');
		}
	}

	async function write(
		raw: string | null, ledger: Ledger<State, Command, Receipt>
	): Promise<Outcome<string>> {
		let bytes: string;
		try {
			const normalized = exactJson(ledger);
			bytes = JSON.stringify({ digest: await sha256Hex(normalized), ledger: JSON.parse(normalized) });
		} catch {
			return refuse('INVALID_RESULT', 'Decision evidence could not be encoded');
		}
		try {
			if (!await options.port.compareAndSwap(raw, bytes)) return refuse('WRITE_CONFLICT', 'Decision evidence changed during the operation');
		} catch {
			try {
				if (await options.port.read() !== bytes) {
					return refuse('WRITE_UNCONFIRMED', 'Decision evidence write could not be confirmed; retry with the same ID');
				}
			} catch {
				return refuse('WRITE_UNCONFIRMED', 'Decision evidence write could not be confirmed; retry with the same ID');
			}
		}
		present = true;
		return success(bytes);
	}

	function capture(state: State): Outcome<DecisionEvidenceContext> {
		try {
			const market = copy(options.capture(copy(state)));
			if (!validCapture(market, state)) throw Error('Invalid market evidence');
			const { scope, executionId, modelId, asOf } = state;
			return success({ scope, executionId, modelId, asOf, ...market });
		} catch {
			return refuse('INVALID_CONTEXT', 'Capture must describe bars that were closed at the bound clock');
		}
	}

	function authorize(
		decision: Decision, context: DecisionEvidenceContext, commits: Commit<Receipt>[]
	): Failure | undefined {
		if (!('opportunity' in decision) || !decision.opportunity) return;
		const opportunity = decision.opportunity;
		if (exactJson(opportunity.scope) !== exactJson(context.scope) ||
			opportunity.detectedAt > context.asOf ||
			(decision.kind === 'missed' ? opportunity.expiresAt > context.asOf : opportunity.expiresAt <= context.asOf)) {
			return refuse('OPPORTUNITY_UNAVAILABLE', 'Detector evidence is outside the current market scope or clock');
		}
		const settled = commits.some(({ decision: prior }) => prior && 'opportunity' in prior &&
			prior.opportunity?.id === opportunity.id && prior.opportunity.detector.id === opportunity.detector.id);
		if (settled) return refuse('OPPORTUNITY_SETTLED', 'This detector opportunity already has a decision');
		try {
			if (options.verifyOpportunity?.(copy(opportunity), copy(context)) === true) return;
		} catch {
			// Authentication failures have the same refusal as missing detector evidence.
		}
		return refuse('DETECTOR_UNVERIFIED', 'An enabled detector must authenticate this opportunity');
	}

	function priorCommit(ledger: Ledger<State, Command, Receipt>, id: string, request: string) {
		const prior = ledger.commits.find((commit) => commit.id === id);
		if (!prior) return;
		if (prior.request !== request) return refuse('ID_CONFLICT', 'This ID already belongs to a different request');
		if (prior.refusal) return prior.refusal;
		const { receipt, decision } = prior;
		return success({ receipt, decision });
	}

	return {
		load(): Promise<Outcome<DecisionEvidenceSnapshot<State, Command, Receipt>>> {
			return enqueue(async () => {
				const result = await read();
				if (!result.ok) return result;
				const { state, commits, pending } = result.value.ledger;
				return success({
					state,
					decisions: commits.flatMap(({ decision }) => decision ? [decision] : []),
					receipts: commits.flatMap(({ receipt }) => receipt ? [receipt] : []),
					pending: pending ? { id: pending.id, command: pending.command, context: pending.context } : null
				});
			});
		},

		record(id: string, input: ObservedDecision): Promise<Outcome<{ decision: DecisionEvidenceRecord }>> {
			let decision: ObservedDecision;
			try {
				decision = copy(input);
				if (!nonempty(id) || !validDecision(decision) || (decision as Decision).kind === 'taken') throw Error('Invalid observation');
			} catch {
				return Promise.resolve(refuse('INVALID_DECISION', 'Expected a manual note or a detector-backed decline or miss'));
			}
			const request = exactJson({ decision });
			return enqueue(async () => {
				const result = await read();
				if (!result.ok) return result;
				const { raw, ledger } = result.value;
				const duplicate = priorCommit(ledger, id, request);
				if (duplicate) {
					if (!duplicate.ok) return duplicate;
					return duplicate.value.decision
						? success({ decision: duplicate.value.decision })
						: refuse('ID_CONFLICT', 'This ID already belongs to a command');
				}
				if (ledger.pending) return refuse('PENDING_COMMAND', 'Resolve the pending command before recording a decision');
				const context = capture(ledger.state);
				if (!context.ok) return context;
				const unauthorized = authorize(decision, context.value, ledger.commits);
				if (unauthorized) return unauthorized;
				const record: DecisionEvidenceRecord = { ...decision, id, context: context.value };
				const stored = await write(raw, { ...ledger, commits: [...ledger.commits, { id, request, decision: record }] });
				return stored.ok ? success({ decision: record }) : stored;
			});
		},

		execute(commandInput: Command, takeInput?: TakenDecision): Promise<Outcome<{
			receipt?: Receipt; decision?: DecisionEvidenceRecord;
		}>> {
			let command: Command;
			let decision: TakenDecision | undefined;
			try {
				command = copy(commandInput);
				decision = takeInput === undefined ? undefined : copy(takeInput);
				if (!validCommand(command)) throw Error('Invalid command');
				if (command.kind === 'rule' && decision === undefined) decision = { kind: 'taken' };
				if (command.kind === 'submit' || command.kind === 'rule') {
					if (!validDecision(decision) || decision.kind !== 'taken') throw Error('Invalid decision');
				} else if (decision !== undefined) throw Error('Unexpected decision');
			} catch {
				return Promise.resolve(refuse('INVALID_COMMAND', 'Expected a bound command and a taken decision for entry admission'));
			}
			const request = exactJson(decision ? { command, decision } : { command });
			return enqueue(async () => {
				const result = await read();
				if (!result.ok) return result;
				let { raw, ledger } = result.value;
				const duplicate = priorCommit(ledger, command.id, request);
				if (duplicate) return duplicate;
				if (exactJson(command.scope) !== exactJson(ledger.state.scope)) {
					return refuse('SCOPE_MISMATCH', 'The command belongs to another simulation scope');
				}
				const movesClock = command.kind === 'advance' || command.kind === 'finish';
				if (movesClock ? command.clock < ledger.state.asOf : command.clock !== ledger.state.asOf) {
					return refuse('CLOCK_MISMATCH', 'The command clock is outside the committed simulation state');
				}
				let pending = ledger.pending;
				if (pending) {
					if (pending.id !== command.id) return refuse('PENDING_COMMAND', 'Resolve the pending command before starting another');
					if (pending.request !== request) return refuse('ID_CONFLICT', 'This ID already belongs to a different pending command');
				} else {
					const captured = capture(ledger.state);
					if (!captured.ok) return captured;
					let context = captured.value;
					if (decision) {
						const last = context.bars.at(-1);
						if (!last || last.time + TF_SECONDS[context.scope.timeframe] !== context.asOf) {
							return refuse('INVALID_CONTEXT', 'A decision that can queue an order requires the candle closed at its clock');
						}
					}
					if (command.kind === 'rule') {
						try {
							const revision = await scriptRevision(command.scriptSource);
							context = { ...context, run: { id: command.id, scriptRevision: revision, runtime: command.runtime } };
						} catch {
							return refuse('INVALID_CONTEXT', 'Could not pin the rule source revision');
						}
					}
					if (decision) {
						const unauthorized = authorize(decision, context, ledger.commits);
						if (unauthorized) return unauthorized;
					}
					pending = { id: command.id, request, command, context,
						...(decision ? { decision } : {}) };
					ledger = { ...ledger, pending };
					const prepared = await write(raw, ledger);
					if (!prepared.ok) return prepared;
					raw = prepared.value;
				}

				let outcome: Awaited<ReturnType<typeof options.apply>>;
				try {
					outcome = await options.apply(copy(ledger.state), copy(pending.command));
				} catch {
					return refuse('APPLY_INTERRUPTED', 'The prepared command was interrupted; retry with the same ID');
				}
				if (!outcome || typeof outcome.ok !== 'boolean') {
					return refuse('INVALID_RESULT', 'The transition did not return a valid outcome; the intent is still pending');
				}
				if (!outcome.ok) {
					if (!nonempty(outcome.code) || !nonempty(outcome.message)) {
						return refuse('INVALID_RESULT', 'The transition did not return a valid refusal; the intent is still pending');
					}
					const refusal = refuse(outcome.code, outcome.message);
					const settled: Commit<Receipt> = { id: command.id, request, refusal };
					const stored = await write(raw, { ...ledger, commits: [...ledger.commits, settled], pending: null });
					return stored.ok ? refusal : stored;
				}
				let committed: Commit<Receipt>;
				let state: State;
				try {
					state = copy(outcome.state);
					const receipt = copy(outcome.receipt);
					const isRule = command.kind === 'rule';
					const idleRule = isRule && receipt.kind === 'rule-idle';
					const expectedKind = isRule ? (idleRule ? 'rule-idle' : 'submit') : command.kind;
					if (!validBinding(state) || !sameBinding(initialState, state) ||
						!validBinding(receipt) || !sameBinding(state, receipt) ||
						receipt.commandId !== command.id || receipt.kind !== expectedKind ||
						receipt.asOf !== state.asOf || state.asOf !== command.clock ||
						!Array.isArray(receipt.orders) || !Array.isArray(receipt.fills)) throw Error('Invalid engine receipt');
					const run = command.kind === 'rule'
						? await matchingRuleRun(command, pending.context.run, receipt.ruleRevision)
						: undefined;
					if (idleRule && (receipt.reason !== 'no-order' || receipt.orders.length !== 0 || receipt.fills.length !== 0)) {
						throw Error('An idle rule cannot queue or fill an order');
					}
					if (pending.decision && !idleRule) {
						const orderId = orderAdmission(receipt, isRule ? 'rule' : 'manual', pending.context.bars.at(-1)?.time);
						if (!orderId) throw Error('Invalid order admission');
						const record: DecisionEvidenceRecord = {
							...pending.decision, id: command.id, orderId,
							context: run ? { ...pending.context, run } : pending.context,
							origin: isRule ? 'mechanical' : 'manual'
						};
						committed = { id: command.id, request, receipt, decision: record };
					} else {
						committed = { id: command.id, request, receipt };
					}
				} catch {
					return refuse('INVALID_RESULT', 'The transition did not return a valid state and receipt; the intent is still pending');
				}
				const stored = await write(raw, { ...ledger, state, commits: [...ledger.commits, committed], pending: null });
				return stored.ok ? success({ receipt: committed.receipt, decision: committed.decision }) : stored;
			});
		}
	};
}
