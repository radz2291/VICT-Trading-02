import type { ScriptRecordPort } from './script-workspace.js';
import { validDrawingHistory } from './replay-drawings.js';
import type { SessionPersistence, SessionRecord } from './types.js';

interface KeyValueStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

/** Synchronous Web Storage adapter for a single writer context per key.
 * Independent browser contexts require an atomic storage port or a shared locking protocol.
 * Standard Storage.setItem throws without changing the prior value when it cannot store the write.
 */
export function createStorageRecordPort(
	storage: KeyValueStorage,
	key: string
): ScriptRecordPort {
	return {
		read: () => storage.getItem(key),
		compareAndSwap(expected, next) {
			if (storage.getItem(key) !== expected) return false;
			storage.setItem(key, next);
			return true;
		}
	};
}

/** Create one instance per replay session; the session re-reads immediately before each change. */
export function createStorageReplayPort(
	storage: KeyValueStorage & { removeItem(key: string): void },
	key: string
): SessionPersistence {
	let lastRead: string | null | undefined;
	return {
		read() {
			const raw = storage.getItem(key);
			if (raw === null) {
				lastRead = null;
				return null;
			}
			const record = JSON.parse(raw) as SessionRecord;
			if (
				!record ||
				record.version !== 1 ||
				typeof record.symbol !== 'string' ||
				!Number.isFinite(record.instant) ||
				!Number.isSafeInteger(record.stepIndex) ||
				record.stepIndex < 0 ||
				typeof record.playing !== 'boolean' ||
				typeof record.returnedToCurrent !== 'boolean' ||
				!Array.isArray(record.levels) ||
				!validDrawingHistory(record) ||
				!record.levels.every(
					(level) =>
						level &&
						typeof level.id === 'string' &&
						typeof level.symbol === 'string' &&
						Number.isFinite(level.price) &&
						Number.isFinite(level.creationInstant) &&
						Number.isSafeInteger(level.creationStep)
				)
			) {
				throw Error('Invalid version 1 replay record');
			}
			lastRead = raw;
			return record;
		},
		async write(record) {
			if (lastRead === undefined || storage.getItem(key) !== lastRead) {
				return {
					ok: false,
					code: 'STALE_RECORD',
					message: 'Stored replay changed since read'
				};
			}
			const raw = JSON.stringify(record);
			storage.setItem(key, raw);
			lastRead = raw;
			return { ok: true };
		},
		remove() {
			if (lastRead === undefined || storage.getItem(key) !== lastRead)
				throw Error('Stored replay changed since read');
			storage.removeItem(key);
			lastRead = null;
		}
	};
}
