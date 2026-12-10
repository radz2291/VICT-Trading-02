/**
 * ReplaySession — start/step/play/pause/restore/reset/returnToCurrent over
 * a ReplayClock + DataSession, persisted ONLY through the consumer-supplied
 * SessionPersistence port (D-002 choice 3: kit owns rules, app owns storage).
 *
 * Read-before-write acknowledgment (chart-workspace pattern): every
 * persistence mutation is refused with READ_NOT_ACKNOWLEDGED until the
 * consumer acknowledges a SUCCESSFUL port read via acknowledgeState().
 * Additionally:
 *  - per-operation re-verification: EVERY persisted mutation re-reads the
 *    stored record first; on read failure it is refused with READ_FAILED,
 *    no write occurs, stored bytes untouched, live state unchanged.
 *  - FIFO serialization + write-first-commit-after (async-persistence repair):
 *    EVERY persisted operation (start, step, play, pause, drawing
 *    create/remove, returnToCurrent, restore, reset) enqueues on a per-session
 *    promise chain in CALL order; each op executes only after the previous op
 *    settles (the guarantee is per-session-instance). At EXECUTION time (not
 *    call time) the op computes its NEXT-STATE record WITHOUT observable
 *    mutation: it snapshots, drafts the mutation, captures the full next
 *    record, and restores back to the pre-op committed state — all
 *    synchronously — then PERSISTS THAT RECORD and only on a successful write
 *    COMMITs (re-applies the mutation to live state). During the pending
 *    window every public read therefore reflects the LAST COMMITTED frame
 *    only. On a refused or failed write the outcome is ok:false WITH a
 *    truthful code (WRITE_REFUSED when the port resolves ok:false; PORT_ERROR
 *    when the port throws); nothing was ever mutated, stored bytes are
 *    unchanged, no event is emitted, and a fresh session adopts exactly the
 *    last successful write (recovery).
 *  - EXECUTION-TIME RE-BASE (explicit non-composition): because the next
 *    state is computed at execution time, an op queued behind a FAILED op
 *    re-bases on the pre-op committed state of the failed op. Example: A
 *    step() fails, then B step() executes → B produces T0+3600/step 2,
 *    NOT T0+7200/step 3. A consumer issuing B before A settles cannot assume
 *    B composes onto the state B observed at call time — B's effect depends
 *    on A's outcome.
 *  - QUEUED-BEHIND-RESET: ops queued behind a reset() re-base on the
 *    post-reset cleared state and pass through the same existing gates
 *    (acknowledgment, re-verify, horizon, input validation) — there is no
 *    additional invalidation mechanism.
 *  - restore()'s write-commit is transactional too: the persisted record is
 *    written FIRST; live state adopts it only on success (same FIFO queue).
 *  - reset()'s record REMOVAL is transactional: if the removal fails, live
 *    state does not change (the session stays active at its prior position)
 *    — also FIFO-serialized so it cannot interleave with a queued write.
 *
 * Order in every persisted operation: enqueue → (at execution time) gate →
 * re-verify → validate → draft+capture next record → restore → persist(next)
 * → commit → emit. Events emit only POST-COMMIT, in call order (== execution
 * order); failed ops emit nothing. Emit reflects COMMITTED state only.
 * The kit never touches storage itself.
 */
import { copyHistory, copySession, projection, validDrawingHistory } from './replay-drawings.js';
import type { ClockSnapshot, ReplayClock } from './clock.js';
import type {
	ReplayDrawingChange,
	ReplayDrawingHistory,
	ReplayLevel,
	ReplaySessionOptions,
	SessionEvent,
	SessionPersistence,
	SessionRecord
} from './types.js';

export interface ReplaySessionDeps {
	clock: ReplayClock;
	persistence: SessionPersistence;
}

export interface MutationOutcome {
	ok: boolean;
	code?: string;
	message?: string;
}

/** Live-state snapshot used to make each persisted operation transactional. */
interface StateSnapshot {
	clock: ClockSnapshot;
	levels: ReplayLevel[];
	history?: ReplayDrawingHistory;
	playing: boolean;
	returnedToCurrent: boolean;
	stepCounter: number;
}

export class ReplaySession {
	/**
	 * FIFO chain for persisted operations: each persisted op runs only after
	 * the previous one settles, in call order (async-persistence repair).
	 * Guarantee is per-session-instance.
	 */
	private queue: Promise<void> = Promise.resolve();
	private readonly clock: ReplayClock;
	private readonly persistence: SessionPersistence;
	private readonly symbol: string;
	private readonly onEvent?: (event: SessionEvent) => void;
	private readonly genId: () => string;

	private readAcknowledged = false;
	private levels: ReplayLevel[] = [];
	private history?: ReplayDrawingHistory;
	private playing = false;
	private returnedToCurrent = false;
	private eventSeq = 0;
	private lastRead: SessionRecord | null = null;
	/**
	 * Session step index — the persisted step semantics (start = 1, each
	 * step() +1, restore adopts the persisted value). Deliberately NOT the
	 * clock's operation count: setFrame operations (start/restore) would
	 * otherwise desynchronize step-stamped visibility after a restore.
	 */
	private stepCounter = 0;

	constructor(deps: ReplaySessionDeps, opts: ReplaySessionOptions = {}) {
		this.clock = deps.clock;
		this.persistence = deps.persistence;
		this.symbol = opts.symbol ?? '';
		this.onEvent = opts.onEvent;
		this.genId = opts.genId ?? (() => 'rlvl-' + Math.random().toString(36).slice(2, 10));
	}

	// ---- acknowledgment gate ---------------------------------------------

	/**
	 * Acknowledge a SUCCESSFUL consumer-side read of the persisted record.
	 * Required before the first persisted mutation; until then every
	 * persistence write is refused with READ_NOT_ACKNOWLEDGED.
	 */
	acknowledgeState(record: SessionRecord | null): void {
		if (record && !validDrawingHistory(record)) throw Error('Invalid saved replay drawing history');
		if (this.symbol && record?.symbol && record.symbol !== this.symbol) {
			throw new Error('Replay session belongs to a different symbol');
		}
		this.lastRead = record;
		this.readAcknowledged = true;
		if (record && record.version === 1 && !record.returnedToCurrent) {
			// adopt persisted stamped drawings + transport state into live state
			this.levels = (record.levels ?? []).map(level => ({ ...level }));
			this.history = copyHistory(record.drawingHistory);
			this.stepCounter = record.stepIndex ?? 0;
			this.playing = false; // never auto-play on restore; explicit only
		}
	}

	get acknowledged(): boolean {
		return this.readAcknowledged;
	}

	private gate(): MutationOutcome | null {
		if (this.readAcknowledged) return null;
		return {
			ok: false,
			code: 'READ_NOT_ACKNOWLEDGED',
			message: 'no successful read acknowledged yet — call acknowledgeState(await persistence.read()) after your read succeeds'
		};
	}

	/**
	 * Per-operation re-verification: the one-shot construction-time
	 * acknowledgment is NOT enough — EVERY persisted mutation first re-reads
	 * (re-verifies readability of) the stored record. On read failure the
	 * operation is REFUSED with READ_FAILED, no in-memory state changes, no
	 * write occurs, and the stored bytes are untouched. Recovery: once a
	 * successful read completes, subsequent operations work again.
	 */
	private reverify(): { outcome: MutationOutcome | null; record: SessionRecord | null } {
		try {
			const record = this.persistence.read();
			if (record && !validDrawingHistory(record)) throw Error('Invalid saved replay drawing history');
			if (this.symbol && record?.symbol && record.symbol !== this.symbol) {
				return { outcome: { ok: false, code: 'SYMBOL_MISMATCH', message: 'Stored replay belongs to another symbol' }, record: null };
			}
			this.lastRead = record;
			return { outcome: null, record };
		} catch {
			return {
				outcome: {
					ok: false,
					code: 'READ_FAILED',
					message: 'stored session record is unreadable — operation refused, stored bytes untouched'
				},
				record: null
			};
		}
	}

	// ---- transactional state primitives ---------------------------------

	private snapshotState(): StateSnapshot {
		return {
			clock: this.clock.snapshot(),
			levels: this.levels,
			history: this.history,
			playing: this.playing,
			returnedToCurrent: this.returnedToCurrent,
			stepCounter: this.stepCounter
		};
	}

	private restoreState(snap: StateSnapshot): void {
		this.clock.restoreSnapshot(snap.clock);
		this.levels = snap.levels;
		this.history = snap.history;
		this.playing = snap.playing;
		this.returnedToCurrent = snap.returnedToCurrent;
		this.stepCounter = snap.stepCounter;
	}

	/**
	 * Enqueue a persisted operation on the per-session FIFO chain. The op's
	 * promise settles only after it has executed; callers awaiting the
	 * returned promise therefore observe only committed state plus their own
	 * op's outcome.
	 */
	private enqueue<T>(op: () => Promise<T>): Promise<T> {
		const run = this.queue.then(op);
		this.queue = run.then(
			() => undefined,
			() => undefined
		);
		return run;
	}

	/** Full next-state record built from current live (drafted) state. */
	private recordFromLive(): SessionRecord {
		return {
			version: 1,
			symbol: this.symbol,
			instant: this.clock.now(),
			stepIndex: this.stepCounter,
			playing: this.playing,
			levels: this.levels.map((l) => ({ ...l })),
			...(this.history && { drawingHistory: copyHistory(this.history) }),
			returnedToCurrent: this.returnedToCurrent
		};
	}

	/**
	 * Write-first-commit-after execution of one persisted mutation
	 * (async-persistence repair). All of draft → capture → restore runs
	 * synchronously inside this op's own execution slice, so no other code can
	 * observe the drafted state: live state is held at the pre-op committed
	 * value during the whole pending write. `draft` re-applies the identical
	 * mutation to COMMIT after a successful write; on failure nothing is
	 * applied, no event is emitted, and the failure outcome is returned
	 * truthfully (WRITE_REFUSED / PORT_ERROR).
	 */
	private async persistViaRecord(draft: () => void, emit: () => void): Promise<MutationOutcome> {
		const snap = this.snapshotState();
		draft();
		const next = this.recordFromLive();
		this.restoreState(snap);
		const outcome = await this.persist(next);
		if (!outcome.ok) return outcome;
		draft(); // COMMIT
		emit();
		return outcome;
	}

	/** Committed live state, for consumers' before/after evidence checks. */
	currentState(): { instant: number; stepIndex: number; levels: ReplayLevel[]; playing: boolean; returnedToCurrent: boolean } {
		return {
			instant: this.clock.now(),
			stepIndex: this.stepCounter,
			levels: this.levelsAll(),
			playing: this.playing,
			returnedToCurrent: this.returnedToCurrent
		};
	}

	// ---- evidence ----------------------------------------------------------

	private emit(type: SessionEvent['type'], detail?: Record<string, unknown>): void {
		this.eventSeq += 1;
		this.onEvent?.({
			type,
			seq: this.eventSeq,
			instant: this.clock.now(),
			stepIndex: this.stepCounter,
			detail
		});
	}

	/**
	 * Persist an explicit NEXT-STATE record (computed at execution time from
	 * the drafted, then un-drafted, live state — never an uncommitted live
	 * state). Called BEFORE the live-state commit (write-first order). Returns
	 * ok:false with a truthful code on any port refusal: WRITE_REFUSED when
	 * the port resolves {ok:false}, PORT_ERROR when the port throws. No bytes
	 * change until success.
	 */
	private async persist(record: SessionRecord): Promise<MutationOutcome> {
		try {
			const r = await this.persistence.write(record);
			if (r && r.ok === false) {
				return {
					ok: false,
					code: 'WRITE_REFUSED',
					message: `persistence port refused the write: ${r.code ?? 'unnamed'}: ${r.message ?? 'no message'} — no state change`
				};
			}
			return { ok: true };
		} catch (e) {
			return { ok: false, code: 'PORT_ERROR', message: e instanceof Error ? e.message : 'port error' };
		}
	}

	// ---- lifecycle ---------------------------------------------------------

	/**
	 * Enter replay at a historical instant (unix seconds, must be ≤ horizon).
	 * FIFO-serialized; writes FIRST, commits only on write success.
	 */
	start(fromInstant: number): Promise<MutationOutcome> {
		return this.enqueue(() => this.startNow(fromInstant));
	}

	private async startNow(fromInstant: number): Promise<MutationOutcome> {
		const gated = this.gate();
		if (gated) return gated;
		const rv = this.reverify();
		if (rv.outcome) return rv.outcome;
		if (fromInstant > this.clock.horizon()) {
			return { ok: false, code: 'PAST_HORIZON', message: 'start instant is beyond the configured horizon' };
		}
		return this.persistViaRecord(
			() => {
				this.clock.setFrame(fromInstant);
				this.levels = [];
				this.history = undefined;
				this.stepCounter = 1; // start counts as the first frame
				this.returnedToCurrent = false;
			},
			() => this.emit('start', { fromInstant })
		);
	}

	/**
	 * Advance the clock by one caller-chosen step and persist. FIFO-serialized;
	 * writes FIRST, commits only on write success. An op queued behind a
	 * FAILED op re-bases on the pre-op committed state (non-composition).
	 */
	step(stepSeconds: number): Promise<MutationOutcome> {
		return this.enqueue(() => this.stepNow(stepSeconds));
	}

	private async stepNow(stepSeconds: number): Promise<MutationOutcome> {
		const gated = this.gate();
		if (gated) return gated;
		const rv = this.reverify();
		if (rv.outcome) return rv.outcome;
		return this.persistViaRecord(
			() => {
				this.clock.advance(stepSeconds);
				this.stepCounter += 1;
			},
			() => this.emit('step', { stepSeconds, capped: this.clock.now() >= this.clock.horizon() })
		);
	}

	play(): Promise<MutationOutcome> {
		return this.enqueue(() => this.playNow());
	}

	private async playNow(): Promise<MutationOutcome> {
		const gated = this.gate();
		if (gated) return gated;
		const rv = this.reverify();
		if (rv.outcome) return rv.outcome;
		return this.persistViaRecord(
			() => {
				this.playing = true;
			},
			() => this.emit('play')
		);
	}

	pause(): Promise<MutationOutcome> {
		return this.enqueue(() => this.pauseNow());
	}

	private async pauseNow(): Promise<MutationOutcome> {
		const gated = this.gate();
		if (gated) return gated;
		const rv = this.reverify();
		if (rv.outcome) return rv.outcome;
		return this.persistViaRecord(
			() => {
				this.playing = false;
			},
			() => this.emit('pause')
		);
	}

	/**
	 * Restore the exact persisted session (clock instant + step index +
	 * stamped drawings). The restored record is PERSISTED FIRST and live
	 * state adopts it only on a successful write; on refusal/failure the
	 * live state is untouched. FIFO-serialized like every persisted op.
	 * Returns the restored record; ok:false NEVER
	 * silently overwrites anything.
	 */
	restore(): Promise<MutationOutcome & { record?: SessionRecord | null }> {
		return this.enqueue(() => this.restoreNow());
	}

	private async restoreNow(): Promise<MutationOutcome & { record?: SessionRecord | null }> {
		const gated = this.gate();
		if (gated) return gated;
		let record: SessionRecord | null;
		try {
			const saved = this.persistence.read();
			if (saved && !validDrawingHistory(saved)) throw Error('Invalid saved replay drawing history');
			record = saved && copySession(saved); // throws on failure — consumer decides
		} catch (e) {
			return { ok: false, code: 'READ_FAILED', message: e instanceof Error ? e.message : 'read failed' };
		}
		if (!record) return { ok: false, code: 'NO_SESSION', message: 'no persisted session to restore' };
		if (this.symbol && record.symbol && this.symbol !== record.symbol) {
			return { ok: false, code: 'SYMBOL_MISMATCH', message: 'Stored replay belongs to another symbol' };
		}
		if (record.returnedToCurrent) {
			return { ok: false, code: 'SESSION_ENDED', message: 'the persisted session already returned to current' };
		}
		this.lastRead = record;
		const snap = this.snapshotState();
		// transactional write-commit: persist the restored record FIRST
		const p = await this.persist(copySession(record));
		if (!p.ok) {
			this.restoreState(snap);
			return p;
		}
		this.clock.setFrame(record.instant);
		this.levels = (record.levels ?? []).map((l) => ({ ...l }));
		this.history = copyHistory(record.drawingHistory);
		this.stepCounter = record.stepIndex ?? this.stepCounter;
		this.playing = false;
		this.emit('restore', { restoredInstant: record.instant, restoredStepIndex: record.stepIndex });
		return { ok: true, record };
	}

	/**
	 * Deliberately discard the persisted session (removes the record). The
	 * removal is TRANSACTIONAL: if the port's remove fails (ok:false is not
	 * part of the remove contract, so failures surface as throws) the live
	 * state does NOT change — the session stays active at its prior position.
	 * FIFO-serialized so a reset cannot interleave with a queued write; ops
	 * queued behind a reset re-base on the post-reset cleared state and pass
	 * through the same existing gates (no additional invalidation mechanism).
	 */
	reset(): Promise<MutationOutcome> {
		return this.enqueue(() => this.resetNow());
	}

	private async resetNow(): Promise<MutationOutcome> {
		const gated = this.gate();
		if (gated) return gated;
		const rv = this.reverify();
		if (rv.outcome) return rv.outcome;
		if (rv.record && !this.persistence.remove) {
			return { ok: false, code: 'WRITE_REFUSED', message: 'Persistence port cannot remove the stored session' };
		}
		if (this.persistence.remove) {
			try {
				await this.persistence.remove();
			} catch (e) {
				return {
					ok: false,
					code: 'PORT_ERROR',
					message: 'persistence port failed to remove the session record — no state change: ' + (e instanceof Error ? e.message : 'port error')
				};
			}
		}
		this.levels = [];
		this.history = undefined;
		this.playing = false;
		this.stepCounter = 0;
		this.returnedToCurrent = false;
		this.emit('reset');
		return { ok: true };
	}

	/**
	 * Return to the current (non-replay) context: the session is persisted as
	 * ended; the consumer then restores its current-mode view exactly.
	 * FIFO-serialized; writes FIRST, commits only on write success.
	 */
	returnToCurrent(): Promise<MutationOutcome> {
		return this.enqueue(() => this.returnToCurrentNow());
	}

	private async returnToCurrentNow(): Promise<MutationOutcome> {
		const gated = this.gate();
		if (gated) return gated;
		const rv = this.reverify();
		if (rv.outcome) return rv.outcome;
		return this.persistViaRecord(
			() => {
				this.playing = false;
				this.returnedToCurrent = true;
			},
			() => this.emit('returnToCurrent')
		);
	}

	// ---- replay-stamped drawings ------------------------------------------

	/**
	 * Create a replay-stamped level at `price` (stamped with clock.now()).
	 * FIFO-serialized; writes FIRST, commits only on write success.
	 */
	createLevel(price: number, note?: string): Promise<MutationOutcome & { id?: string }> {
		return this.enqueue(() => this.createLevelNow(price, note));
	}

	private async createLevelNow(
		price: number,
		note?: string
	): Promise<MutationOutcome & { id?: string }> {
		const gated = this.gate();
		if (gated) return gated;
		const rv = this.reverify();
		if (rv.outcome) return rv.outcome;
		if (
			!Number.isFinite(price) ||
			(note !== undefined && typeof note !== 'string')
		) {
			return {
				ok: false,
				code: 'INVALID_INPUT',
				message: 'Expected a finite price and an optional text note'
			};
		}
		const level: ReplayLevel = {
			id: this.genId(),
			symbol: this.symbol,
			price,
			note,
			creationInstant: this.clock.now(),
			creationStep: this.stepCounter
		};
		if (this.levels.some((l) => l.id === level.id))
			return {
				ok: false,
				code: 'DUPLICATE_LEVEL',
				message: 'Drawing ID already exists'
			};
		const outcome = await this.commitDrawing(
			{
				kind: 'set',
				id: level.id,
				level,
				instant: level.creationInstant,
				step: level.creationStep
			},
			'level-created',
			{
				id: level.id,
				creationInstant: level.creationInstant,
				creationStep: level.creationStep
			}
		);
		return outcome.ok ? { ok: true, id: level.id } : outcome;
	}

	/**
	 * Remove a replay-stamped level by id. FIFO-serialized; writes FIRST,
	 * commits only on write success.
	 */
	removeLevel(id: string): Promise<MutationOutcome> {
		return this.enqueue(() => this.removeLevelNow(id));
	}

	private async removeLevelNow(id: string): Promise<MutationOutcome> {
		const gated = this.gate();
		if (gated) return gated;
		const rv = this.reverify();
		if (rv.outcome) return rv.outcome;
		if (!this.drawingsAt().levels.some((l) => l.id === id))
			return {
				ok: false,
				code: 'NOT_FOUND',
				message: 'no visible level ' + id
			};
		return this.commitDrawing(
			{
				kind: 'set',
				id,
				level: null,
				instant: this.clock.now(),
				step: this.stepCounter
			},
			'level-removed',
			{ id }
		);
	}

	/** Price-only moves preserve the original note. Edits retain the drawing's creation provenance. */
	editLevel(
		id: string,
		price: number,
		note?: string
	): Promise<MutationOutcome> {
		return this.enqueue(async () => {
			const blocked = this.gate() ?? this.reverify().outcome;
			if (blocked) return blocked;
			if (
				!Number.isFinite(price) ||
				(note !== undefined && typeof note !== 'string')
			)
				return {
					ok: false,
					code: 'INVALID_INPUT',
					message: 'Expected a finite price and an optional text note'
				};
			const old = this.drawingsAt().levels.find((l) => l.id === id);
			if (!old)
				return {
					ok: false,
					code: 'NOT_FOUND',
					message: 'No visible drawing with this ID'
				};
			const level = { ...old, price, note: note ?? old.note };
			if (level.price === old.price && level.note === old.note)
				return { ok: true };
			return this.commitDrawing(
				{
					kind: 'set',
					id,
					level,
					instant: this.clock.now(),
					step: this.stepCounter
				},
				'level-edited',
				{ id }
			);
		});
	}

	undoDrawing(): Promise<MutationOutcome> {
		return this.travelDrawingHistory('undo');
	}
	redoDrawing(): Promise<MutationOutcome> {
		return this.travelDrawingHistory('redo');
	}

	private travelDrawingHistory(
		kind: 'undo' | 'redo'
	): Promise<MutationOutcome> {
		return this.enqueue(async () => {
			const blocked = this.gate() ?? this.reverify().outcome;
			if (blocked) return blocked;
			const view = this.drawingsAt();
			if (!(kind === 'undo' ? view.canUndo : view.canRedo))
				return {
					ok: false,
					code: 'EMPTY_STACK',
					message: 'No drawing change to ' + kind
				};
			return this.commitDrawing(
				{ kind, instant: this.clock.now(), step: this.stepCounter },
				kind === 'undo' ? 'level-undo' : 'level-redo'
			);
		});
	}

	private commitDrawing(
		change: ReplayDrawingChange,
		event: SessionEvent['type'],
		detail?: Record<string, unknown>
	): Promise<MutationOutcome> {
		const history = this.history ?? { base: this.levels, changes: [] };
		const latest = history.changes.at(-1);
		if (
			latest &&
			(change.instant < latest.instant || change.step < latest.step)
		) {
			return Promise.resolve({
				ok: false,
				code: 'HISTORICAL_FRAME',
				message: 'This historical drawing frame is read-only'
			});
		}
		const next: ReplayDrawingHistory = {
			base: history.base,
			changes: [...history.changes, change]
		};
		const { levels } = projection(next);
		return this.persistViaRecord(
			() => {
				this.history = next;
				this.levels = levels;
			},
			() => this.emit(event, detail)
		);
	}

	/** Values as of both the historical close and the replay step. Snapshots are detached. */
	drawingsAt(instant = this.clock.now(), step = this.stepCounter) {
		if (!Number.isFinite(instant) || !Number.isSafeInteger(step) || step < 0)
			return { levels: [] as ReplayLevel[], canUndo: false, canRedo: false };
		const result = projection(
			this.history ?? { base: this.levels, changes: [] },
			Math.min(instant, this.clock.now()),
			Math.min(step, this.stepCounter)
		);
		return { ...result, levels: result.levels.map((level) => ({ ...level })) };
	}

	/** Persisted step semantics: 1 after start, +1 per step, restored exactly. */
	currentStep(): number {
		return this.stepCounter;
	}

	/** Live (unfiltered) replay-stamped levels. */
	levelsAll(): ReplayLevel[] {
		return this.levels.map((l) => ({ ...l }));
	}

	get isPlaying(): boolean {
		return this.playing;
	}

	get hasReturnedToCurrent(): boolean {
		return this.returnedToCurrent;
	}
}
