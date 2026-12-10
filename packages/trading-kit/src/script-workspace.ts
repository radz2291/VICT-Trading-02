/** Durable script state. Keep transient editor buffers and the storage backend in the consumer. */
import {
	runBacktest,
	type BacktestConfig,
	type BacktestResult
} from './backtest.js';
import { scriptRevision } from './identity.js';
import { TF_SECONDS, type Timeframe } from './types.js';

export interface ScriptRecordPort {
	read(): string | null | Promise<string | null>;
	/** Atomically replace expected bytes. False or a thrown error must leave existing bytes intact. */
	compareAndSwap(
		expected: string | null,
		next: string
	): boolean | Promise<boolean>;
}

export interface ScriptDraft {
	id: string;
	name: string;
	source: string;
	builtin: boolean;
	updatedAt: number;
}

export interface StoredScriptRun {
	/** Display provenance. Legacy records are available for inspection without overlay eligibility. */
	chartOrigin?: {
		version: 1;
		mode: 'current' | 'replay';
		contextId: string;
		symbol: string;
		timeframe: Timeframe;
		baseTimeframe: Timeframe;
		asOf: number;
		dataRevision: string;
	};
	id: string;
	shortId: string;
	draftId: string;
	draftName: string;
	draftRevision: string;
	status: BacktestResult['status'];
	errorCode?: string;
	errorMessage?: string;
	inputs: BacktestConfig['inputs'];
	timeframe: Timeframe;
	rangeBars: number;
	fromTime: number;
	toTime: number;
	assumptions: BacktestResult['assumptions'];
	stats?: BacktestResult['stats'];
	trades?: BacktestResult['trades'];
	plots?: BacktestResult['plots'];
	signals?: BacktestResult['signals'];
	equity?: number[];
	unavailable?: BacktestResult['unavailable'];
	barTimes: number[];
	finishedAt: number;
	/** Additional evidence for new runs. Existing v1 records may omit it. */
	identity?: BacktestResult['identity'];
	unfilledOrders?: BacktestResult['unfilledOrders'];
}

type Failure = { ok: false; code: string; message: string };
type Outcome<T = undefined> = { ok: true; value: T } | Failure;
const failure = (code: string, message: string): Failure => ({
	ok: false,
	code,
	message
});
const object = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const nonempty = (v: unknown): v is string =>
	typeof v === 'string' && v.length > 0;
const finite = (v: unknown): v is number =>
	typeof v === 'number' && Number.isFinite(v);

function validDraft(v: unknown): v is ScriptDraft {
	return (
		object(v) &&
		nonempty(v.id) &&
		typeof v.name === 'string' &&
		typeof v.source === 'string' &&
		typeof v.builtin === 'boolean' &&
		finite(v.updatedAt)
	);
}

function validRun(v: unknown): v is StoredScriptRun {
	return (
		object(v) &&
		nonempty(v.id) &&
		typeof v.shortId === 'string' &&
		nonempty(v.draftId) &&
		typeof v.draftName === 'string' &&
		typeof v.draftRevision === 'string' &&
		(v.status === 'succeeded' || v.status === 'failed') &&
		object(v.inputs) &&
		typeof v.timeframe === 'string' &&
		Object.hasOwn(TF_SECONDS, v.timeframe) &&
		finite(v.fromTime) &&
		finite(v.toTime) &&
		finite(v.rangeBars) &&
		finite(v.finishedAt) &&
		object(v.assumptions) &&
		typeof v.assumptions.symbol === 'string' &&
		Array.isArray(v.barTimes) &&
		v.barTimes.every(finite)
	);
}

function copy<T>(value: T): T {
	return JSON.parse(
		JSON.stringify(value, (_key, item: unknown) => {
			if (typeof item === 'number' && !Number.isFinite(item))
				throw Error('Non-finite number in record');
			return item;
		})
	) as T;
}

class RecordList<T> {
	private committed: T[] = [];
	private acknowledged = false;
	constructor(
		private readonly key: 'drafts' | 'runs',
		private readonly port: ScriptRecordPort,
		private readonly valid: (item: unknown) => item is T
	) {}

	snapshot(): T[] {
		return copy(this.committed);
	}

	private async read() {
		const raw = await this.port.read();
		if (raw === null) return { raw, record: { version: 1 }, items: [] as T[] };
		const record: unknown = JSON.parse(raw);
		if (!object(record) || record.version !== 1)
			throw Error('Unsupported record version');
		const items = record[this.key];
		if (!Array.isArray(items) || !items.every(this.valid))
			throw Error('Invalid ' + this.key);
		return { raw, record, items: items as T[] };
	}

	async load(): Promise<Outcome> {
		try {
			this.committed = (await this.read()).items;
			this.acknowledged = true;
			return { ok: true, value: undefined };
		} catch {
			this.acknowledged = false;
			return failure('READ_FAILED', 'Unable to read stored ' + this.key);
		}
	}

	async update(change: (items: T[]) => T[] | Failure): Promise<Outcome> {
		if (!this.acknowledged)
			return failure(
				'READ_NOT_ACKNOWLEDGED',
				'Load ' + this.key + ' before writing'
			);
		let previous;
		try {
			previous = await this.read();
		} catch {
			return failure('READ_FAILED', 'Unable to read stored ' + this.key);
		}
		const items = change(previous.items);
		if (!Array.isArray(items)) return items;
		if (items !== previous.items) {
			const bytes = JSON.stringify({ ...previous.record, [this.key]: items });
			try {
				if (!(await this.port.compareAndSwap(previous.raw, bytes))) {
					return failure(
						'WRITE_REFUSED',
						'Storage refused the ' + this.key + ' change'
					);
				}
			} catch (error) {
				return failure(
					'PORT_ERROR',
					error instanceof Error ? error.message : 'Storage write failed'
				);
			}
		}
		this.committed = items;
		return { ok: true, value: undefined };
	}
}

export type DraftRunConfig = Omit<BacktestConfig, 'scriptSource'>;

export function createScriptWorkspace(ports: {
	drafts: ScriptRecordPort;
	runs: ScriptRecordPort;
	maxRuns?: number;
}) {
	const drafts = new RecordList('drafts', ports.drafts, validDraft);
	const runs = new RecordList('runs', ports.runs, validRun);
	const maxRuns = ports.maxRuns ?? 12; // Preserve the existing workspace history policy.
	if (!Number.isSafeInteger(maxRuns) || maxRuns < 1)
		throw Error('maxRuns must be a positive integer');
	let queue: Promise<unknown> = Promise.resolve();
	function enqueue<T>(operation: () => Promise<T>) {
		const next = queue.then(operation, operation);
		queue = next.then(
			() => undefined,
			() => undefined
		);
		return next;
	}

	return {
		load(): Promise<Outcome> {
			return enqueue(async () => {
				const a = await drafts.load();
				const b = await runs.load();
				return a.ok ? b : a;
			});
		},
		snapshot() {
			return { drafts: drafts.snapshot(), runs: runs.snapshot() };
		},
		saveDraft(input: ScriptDraft): Promise<Outcome> {
			if (!validDraft(input))
				return Promise.resolve(
					failure('INVALID_INPUT', 'Invalid script draft')
				);
			const { id, name, source, builtin, updatedAt } = input;
			const draft = { id, name, source, builtin, updatedAt };
			return enqueue(() =>
				drafts.update((items) => {
					const index = items.findIndex((item) => item.id === draft.id);
					if (index < 0) return [...items, draft];
					return items.map((item, i) =>
						i === index ? { ...item, ...draft } : item
					);
				})
			);
		},
		deleteDraft(id: string): Promise<Outcome> {
			return enqueue(() =>
				drafts.update((items) =>
					items.some((item) => item.id === id)
						? items.filter((item) => item.id !== id)
						: failure('NOT_FOUND', 'Unknown draft')
				)
			);
		},
		runDraft(
			id: string,
			options: DraftRunConfig,
			finishedAt: number,
			chart?: { mode: 'current' | 'replay'; contextId: string }
		): Promise<Outcome<StoredScriptRun>> {
			if (
				chart &&
				(!['current', 'replay'].includes(chart.mode) ||
					!nonempty(chart.contextId))
			) {
				return Promise.resolve(
					failure('INVALID_INPUT', 'Invalid chart origin')
				);
			}
			const origin = chart && { mode: chart.mode, contextId: chart.contextId };
			if (!finite(finishedAt))
				return Promise.resolve(
					failure('INVALID_INPUT', 'Invalid finish timestamp')
				);
			// Capture run inputs at request time. The selected draft is resolved after prior queued edits commit.
			if (
				!options ||
				typeof options.runtime?.run !== 'function' ||
				!object(options.inputs) ||
				!Object.values(options.inputs).every(
					(v) => typeof v === 'string' || typeof v === 'boolean' || finite(v)
				)
			) {
				return Promise.resolve(
					failure('INVALID_INPUT', 'Invalid run inputs or runtime')
				);
			}
			const { runtime, ...values } = options;
			let config: Omit<DraftRunConfig, 'runtime'>;
			try {
				config = copy(values);
			} catch {
				return Promise.resolve(
					failure(
						'INVALID_INPUT',
						'Run configuration must contain finite JSON values'
					)
				);
			}
			return enqueue(async () => {
				const draft = drafts.snapshot().find((item) => item.id === id);
				if (!draft) return failure('NOT_FOUND', 'Unknown committed draft');
				let result: BacktestResult;
				try {
					result = await runBacktest({
						...config,
						runtime,
						scriptSource: draft.source
					});
				} catch (error) {
					return failure(
						'RUN_FAILED',
						error instanceof Error ? error.message : 'Run failed'
					);
				}
				const run: StoredScriptRun = {
					id: result.identity.id,
					shortId: result.identity.id.slice(0, 12),
					draftId: draft.id,
					draftName: draft.name,
					draftRevision: await scriptRevision(draft.source),
					status: result.status,
					errorCode: result.error?.code,
					errorMessage: result.error?.message,
					inputs: result.assumptions.inputs,
					timeframe: config.timeframe,
					rangeBars: result.assumptions.barsInRun,
					fromTime: config.fromTime,
					toTime: config.toTime,
					assumptions: result.assumptions,
					stats: result.stats,
					trades: result.trades,
					plots: result.plots,
					signals: result.signals,
					equity: result.equity,
					unavailable: result.unavailable,
					barTimes: result.barTimes,
					finishedAt,
					identity: result.identity,
					chartOrigin: origin && {
						version: 1,
						...origin,
						symbol: config.symbol,
						timeframe: config.timeframe,
						baseTimeframe: config.baseTimeframe,
						asOf: config.toTime,
						dataRevision: JSON.parse(result.identity.canonical).dataRevision
					},
					unfilledOrders: result.unfilledOrders
				};
				const saved = await runs.update((items) =>
					[...items, run].slice(-maxRuns)
				);
				return saved.ok ? { ok: true as const, value: copy(run) } : saved;
			});
		}
	};
}
