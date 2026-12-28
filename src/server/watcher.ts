import {
	existsSync,
	type FSWatcher,
	readdirSync,
	statSync,
	watch,
} from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { REPO_ROOT } from './store/fs.ts';

export type AliceFsEventType = 'worlds_changed' | 'runs_changed';

export interface AliceFsEvent {
	type: AliceFsEventType;
}

interface DirIdentity {
	dev: number;
	ino: number;
}

interface ChildWatchEntry {
	watcher: FSWatcher;
	identity: DirIdentity;
}

interface WatchTarget {
	dir: string;
	eventType: AliceFsEventType;
	recursive: boolean;
	watcher: FSWatcher | null;
	childWatchers: Map<string, ChildWatchEntry>;
	childRetryTimers: Map<string, ReturnType<typeof setTimeout>>;
	dirIdentity: DirIdentity | null;
	retryCount: number;
	retryTimer: ReturnType<typeof setTimeout> | null;
	needsEmitOnAttach: boolean;
}

interface Subscriber {
	listener: (event: AliceFsEvent) => void;
	onClose?: () => void;
}

export interface AliceWatcher {
	subscribe(
		listener: (event: AliceFsEvent) => void,
		onClose?: () => void,
	): () => void;
	close(): void;
}

const WORLD_FILE_RE =
	/\.(bundle\.ya?ml|enchant\.jsonl|enchant\.lock|checkpoint\.json)$/i;
const RUN_DISK_FILE_RE = /\.(qcow2|ext4|img|raw)$/i;
const RUN_FILE_RE =
	/^(?:\.lock|meta\.json|session\.jsonl|world\.json|bundle\.json)$|\.(?:jsonl|world\.json|meta\.json|lock)$/i;
const MAX_BACKOFF_MS = 5_000;
const CHILD_RETRY_MS = 500;

function isRelevantEvent(
	eventType: AliceFsEventType,
	fsEvent: string,
	filename: string | Buffer | null,
): boolean {
	if (!filename) return true;
	const raw = typeof filename === 'string' ? filename : filename.toString();
	const base = basename(raw);
	if (!base || base.includes('.tmp.') || base.endsWith('.reap')) return false;
	if (eventType === 'worlds_changed') return WORLD_FILE_RE.test(base);
	if (RUN_DISK_FILE_RE.test(base)) return fsEvent === 'rename';
	if (RUN_FILE_RE.test(base)) return true;
	return !raw.includes('/') && !raw.includes('\\');
}

function getDirIdentity(dir: string): DirIdentity | null {
	try {
		const st = statSync(dir, { throwIfNoEntry: false });
		return st?.isDirectory() ? { dev: st.dev, ino: st.ino } : null;
	} catch {
		return null;
	}
}

function sameIdentity(a: DirIdentity | null, b: DirIdentity | null): boolean {
	return a !== null && b !== null && a.dev === b.dev && a.ino === b.ino;
}

function findExistingAncestor(dir: string): string | null {
	let current = dir;
	for (;;) {
		if (getDirIdentity(current) !== null) return current;
		const parent = dirname(current);
		if (parent === current) return null;
		current = parent;
	}
}

function closeWatcherQuietly(watcher: FSWatcher | null): void {
	if (!watcher) return;
	try {
		watcher.close();
	} catch {
		// Ignore close errors
	}
}

function closeTarget(target: WatchTarget): void {
	if (target.retryTimer) {
		clearTimeout(target.retryTimer);
		target.retryTimer = null;
	}
	closeWatcherQuietly(target.watcher);
	target.watcher = null;
	for (const timer of target.childRetryTimers.values()) clearTimeout(timer);
	target.childRetryTimers.clear();
	for (const entry of target.childWatchers.values()) {
		closeWatcherQuietly(entry.watcher);
	}
	target.childWatchers.clear();
	target.dirIdentity = null;
}

function attachChildWatcher(
	target: WatchTarget,
	subPath: string,
	isActive: () => boolean,
	onRelevant: (type: AliceFsEventType) => void,
): void {
	if (!isActive()) return;
	const identity = getDirIdentity(subPath);
	if (!identity) return;

	const existing = target.childWatchers.get(subPath);
	if (existing && sameIdentity(existing.identity, identity)) return;
	if (existing) {
		closeWatcherQuietly(existing.watcher);
		target.childWatchers.delete(subPath);
	}

	const scheduleChildRetry = () => {
		if (!isActive() || target.childRetryTimers.has(subPath)) return;
		const timer = setTimeout(() => {
			target.childRetryTimers.delete(subPath);
			if (!isActive() || !existsSync(subPath)) return;
			attachChildWatcher(target, subPath, isActive, onRelevant);
			onRelevant(target.eventType);
		}, CHILD_RETRY_MS);
		target.childRetryTimers.set(subPath, timer);
	};

	try {
		const child = watch(subPath, (fsEvent, filename) => {
			if (
				fsEvent === 'rename' &&
				!sameIdentity(getDirIdentity(subPath), identity)
			) {
				closeWatcherQuietly(child);
				target.childWatchers.delete(subPath);
				scheduleChildRetry();
				onRelevant(target.eventType);
				return;
			}
			if (isRelevantEvent(target.eventType, fsEvent, filename)) {
				onRelevant(target.eventType);
			}
		});
		child.on('error', () => {
			closeWatcherQuietly(child);
			target.childWatchers.delete(subPath);
			scheduleChildRetry();
		});
		target.childWatchers.set(subPath, { watcher: child, identity });
	} catch {
		scheduleChildRetry();
	}
}

function syncChildWatchers(
	target: WatchTarget,
	isActive: () => boolean,
	onRelevant: (type: AliceFsEventType) => void,
): void {
	if (!isActive()) return;
	let entries: {
		name: string;
		isDirectory(): boolean;
		isSymbolicLink(): boolean;
	}[];
	try {
		entries = readdirSync(target.dir, { withFileTypes: true });
	} catch {
		return;
	}
	const liveDirs = new Set<string>();
	for (const entry of entries) {
		if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
		const subPath = resolve(target.dir, entry.name);
		liveDirs.add(subPath);
		attachChildWatcher(target, subPath, isActive, onRelevant);
	}
	for (const [subPath, entry] of target.childWatchers) {
		if (liveDirs.has(subPath)) continue;
		closeWatcherQuietly(entry.watcher);
		target.childWatchers.delete(subPath);
		const retry = target.childRetryTimers.get(subPath);
		if (retry) {
			clearTimeout(retry);
			target.childRetryTimers.delete(subPath);
		}
	}
}

function createWatchTarget(
	dir: string,
	eventType: AliceFsEventType,
	recursive: boolean,
): WatchTarget {
	return {
		dir,
		eventType,
		recursive,
		watcher: null,
		childWatchers: new Map(),
		childRetryTimers: new Map(),
		dirIdentity: null,
		retryCount: 0,
		retryTimer: null,
		needsEmitOnAttach: false,
	};
}

export function createAliceWatcher(
	rootDir = REPO_ROOT,
	debounceMs = 200,
	maxWaitMs = Math.max(debounceMs * 2, 500),
): AliceWatcher {
	const targets: WatchTarget[] = [
		createWatchTarget(
			resolve(rootDir, '.alice/bundles'),
			'worlds_changed',
			false,
		),
		createWatchTarget(resolve(rootDir, '.alice/runs'), 'runs_changed', true),
	];

	const subscribers = new Set<Subscriber>();
	const debounceTimers = new Map<
		AliceFsEventType,
		ReturnType<typeof setTimeout>
	>();
	const maxWaitTimers = new Map<
		AliceFsEventType,
		ReturnType<typeof setTimeout>
	>();
	let closed = false;
	const isActive = () => !closed && subscribers.size > 0;

	const flushEmit = (type: AliceFsEventType) => {
		const dt = debounceTimers.get(type);
		if (dt) {
			clearTimeout(dt);
			debounceTimers.delete(type);
		}
		const mt = maxWaitTimers.get(type);
		if (mt) {
			clearTimeout(mt);
			maxWaitTimers.delete(type);
		}
		if (!isActive()) return;
		const event: AliceFsEvent = { type };
		for (const sub of subscribers) {
			try {
				sub.listener(event);
			} catch {
				// Ignore subscriber errors
			}
		}
	};

	const scheduleEmit = (type: AliceFsEventType) => {
		if (!isActive()) return;
		const prev = debounceTimers.get(type);
		if (prev) clearTimeout(prev);
		debounceTimers.set(
			type,
			setTimeout(() => flushEmit(type), debounceMs),
		);
		if (!maxWaitTimers.has(type)) {
			maxWaitTimers.set(
				type,
				setTimeout(() => flushEmit(type), maxWaitMs),
			);
		}
	};

	const scheduleReattach = (target: WatchTarget, emitOnLoss = false) => {
		closeTarget(target);
		if (!isActive()) return;
		target.needsEmitOnAttach = true;
		if (emitOnLoss) scheduleEmit(target.eventType);
		const delay = Math.min(
			MAX_BACKOFF_MS,
			100 * 2 ** Math.min(target.retryCount, 6),
		);
		target.retryCount += 1;
		target.retryTimer = setTimeout(() => {
			target.retryTimer = null;
			attachTarget(target);
		}, delay);
	};

	const attachTarget = (target: WatchTarget) => {
		closeTarget(target);
		if (!isActive()) return;

		const identity = getDirIdentity(target.dir);
		if (identity !== null) {
			target.dirIdentity = identity;
			let isShallowFallback = false;
			const onDirEvent = (
				fsEvent: string,
				filename: string | Buffer | null,
			) => {
				if (
					fsEvent === 'rename' &&
					!sameIdentity(getDirIdentity(target.dir), target.dirIdentity)
				) {
					scheduleReattach(target, true);
					return;
				}
				if (isShallowFallback)
					syncChildWatchers(target, isActive, scheduleEmit);
				if (isRelevantEvent(target.eventType, fsEvent, filename)) {
					scheduleEmit(target.eventType);
				}
			};
			try {
				target.watcher = watch(
					target.dir,
					{ recursive: target.recursive },
					onDirEvent,
				);
			} catch {
				try {
					isShallowFallback = target.recursive;
					target.watcher = watch(target.dir, onDirEvent);
					if (isShallowFallback) {
						syncChildWatchers(target, isActive, scheduleEmit);
					}
				} catch {
					scheduleReattach(target);
					return;
				}
			}
			target.retryCount = 0;
			target.watcher.on('error', () => scheduleReattach(target, true));
			if (target.needsEmitOnAttach) {
				target.needsEmitOnAttach = false;
				scheduleEmit(target.eventType);
			}
			return;
		}

		const ancestor = findExistingAncestor(dirname(target.dir));
		if (!ancestor) {
			scheduleReattach(target);
			return;
		}
		try {
			target.watcher = watch(ancestor, () => {
				if (getDirIdentity(target.dir) !== null) {
					target.needsEmitOnAttach = true;
					attachTarget(target);
				} else if (findExistingAncestor(dirname(target.dir)) !== ancestor) {
					attachTarget(target);
				}
			});
			target.retryCount = 0;
			target.watcher.on('error', () => scheduleReattach(target));
		} catch {
			scheduleReattach(target);
		}
	};

	const stopAll = () => {
		for (const target of targets) {
			target.retryCount = 0;
			target.needsEmitOnAttach = false;
			closeTarget(target);
		}
		for (const timer of debounceTimers.values()) clearTimeout(timer);
		debounceTimers.clear();
		for (const timer of maxWaitTimers.values()) clearTimeout(timer);
		maxWaitTimers.clear();
	};

	return {
		subscribe(listener, onClose) {
			if (closed) {
				onClose?.();
				return () => {};
			}
			const sub: Subscriber = { listener, onClose };
			subscribers.add(sub);
			if (subscribers.size === 1) {
				for (const target of targets) attachTarget(target);
			}
			return () => {
				if (!subscribers.delete(sub)) return;
				if (subscribers.size === 0) stopAll();
			};
		},

		close() {
			if (closed) return;
			closed = true;
			stopAll();
			const pending = [...subscribers];
			subscribers.clear();
			for (const sub of pending) sub.onClose?.();
		},
	};
}
