import type {
	ReplayDrawingHistory,
	ReplayLevel,
	SessionRecord
} from './types.js';

type Edit = {
	id: string;
	before: ReplayLevel | null;
	after: ReplayLevel | null;
};

export function copyHistory(
	history?: ReplayDrawingHistory
): ReplayDrawingHistory | undefined {
	if (!history) return undefined;
	return {
		base: history.base.map((level) => ({ ...level })),
		changes: history.changes.map((change) =>
			change.kind === 'set'
				? { ...change, level: change.level && { ...change.level } }
				: { ...change }
		)
	};
}

export function copySession(record: SessionRecord): SessionRecord {
	return {
		...record,
		levels: (record.levels ?? []).map((level) => ({ ...level })),
		...(record.drawingHistory && {
			drawingHistory: copyHistory(record.drawingHistory)
		})
	};
}

function isLevel(level: ReplayLevel, symbol: string): boolean {
	return (
		!!level &&
		typeof level.id === 'string' &&
		level.id.length > 0 &&
		level.symbol === symbol &&
		Number.isFinite(level.price) &&
		(level.note === undefined || typeof level.note === 'string') &&
		Number.isFinite(level.creationInstant) &&
		Number.isSafeInteger(level.creationStep) &&
		level.creationStep >= 0
	);
}

/** Fold in commit order. Two edits made on a single candle remain distinct undo steps. */
export function projection(
	history: ReplayDrawingHistory,
	instant = Infinity,
	step = Infinity
) {
	const visible = (l: ReplayLevel) =>
		l.creationInstant <= instant && l.creationStep <= step;
	const levels = new Map(history.base.filter(visible).map((l) => [l.id, l]));
	const undo: Edit[] = [],
		redo: Edit[] = [];
	const put = (id: string, value: ReplayLevel | null) => {
		if (value) levels.set(id, value);
		else levels.delete(id);
	};
	for (const change of history.changes) {
		if (change.instant > instant || change.step > step) break;
		if (change.kind === 'set') {
			const before = levels.get(change.id) ?? null;
			if (
				before &&
				(before.creationInstant > change.instant ||
					before.creationStep > change.step)
			)
				throw Error('Replay drawing changed before creation');
			if (
				!before &&
				change.level &&
				(change.level.creationInstant !== change.instant ||
					change.level.creationStep !== change.step)
			)
				throw Error('Replay drawing was created with a different stamp');
			if (!before && !change.level)
				throw Error('Removal of an absent replay drawing');
			if (
				before &&
				change.level &&
				(before.creationStep !== change.level.creationStep ||
					before.creationInstant !== change.level.creationInstant)
			) {
				throw Error('Replay drawing edit changed its original creation stamp');
			}
			undo.push({ id: change.id, before, after: change.level });
			redo.length = 0;
			put(change.id, change.level);
		} else {
			const backwards = change.kind === 'undo';
			const edit = (backwards ? undo : redo).pop();
			if (!edit) throw Error('Replay history stack is empty');
			(backwards ? redo : undo).push(edit);
			put(edit.id, backwards ? edit.before : edit.after);
		}
	}
	return {
		levels: [...levels.values()].filter(visible),
		canUndo: undo.length > 0,
		canRedo: redo.length > 0
	};
}

export function validDrawingHistory(record: SessionRecord): boolean {
	const history = record.drawingHistory;
	if (history === undefined) return true;
	if (
		!history ||
		!Array.isArray(history.base) ||
		!Array.isArray(history.changes) ||
		!history.base.every((l) => isLevel(l, record.symbol)) ||
		new Set(history.base.map((l) => l.id)).size !== history.base.length
	)
		return false;
	let instant = -Infinity,
		step = -Infinity;
	for (const action of history.changes) {
		if (
			!action ||
			!Number.isFinite(action.instant) ||
			!Number.isSafeInteger(action.step) ||
			action.step < 0 ||
			action.instant < instant ||
			action.step < step
		)
			return false;
		if (action.kind === 'set') {
			if (
				typeof action.id !== 'string' ||
				!action.id ||
				(action.level !== null &&
					(!isLevel(action.level, record.symbol) ||
						action.level.id !== action.id ||
						action.level.creationInstant > action.instant ||
						action.level.creationStep > action.step))
			)
				return false;
		} else if (action.kind !== 'undo' && action.kind !== 'redo') return false;
		instant = action.instant;
		step = action.step;
	}
	try {
		const projected = projection(history).levels;
		const saved = new Map(record.levels.map((level) => [level.id, level]));
		return (
			projected.length === record.levels.length &&
			projected.every((level) => {
				const other = saved.get(level.id);
				return (
					other &&
					other.symbol === level.symbol &&
					other.price === level.price &&
					other.note === level.note &&
					other.creationInstant === level.creationInstant &&
					other.creationStep === level.creationStep
				);
			})
		);
	} catch {
		return false;
	}
}
