import {
	accessSync,
	closeSync,
	constants,
	existsSync,
	openSync,
	readFileSync,
	writeSync,
} from 'node:fs';
import { dirname } from 'node:path';
import type { VM } from '@earendil-works/gondolin';
import type { TimeJumpRecord } from '../world/schema.ts';
import { isRegularFile } from './layout.ts';

export interface SessionSyncState {
	sessionFile?: string;
	syncedBytes: number;
}

export interface SessionSync {
	trigger(): void;
	markActivity(): void;
	flush(
		flushAll?: boolean,
		throwOnError?: boolean,
		strict?: boolean,
	): Promise<void>;
	getState(): SessionSyncState;
}

export function countPersistedAssistantTurns(sessionPath: string): number {
	if (!isRegularFile(sessionPath)) return 0;
	let count = 0;
	const raw = readFileSync(sessionPath, 'utf8');
	for (const line of raw.split('\n')) {
		if (!line.trim()) continue;
		try {
			const entry = JSON.parse(line) as {
				type?: string;
				message?: { role?: string };
			};
			if (entry.type === 'message' && entry.message?.role === 'assistant') {
				count += 1;
			}
		} catch {
			// Ignore malformed lines
		}
	}
	return count;
}

export function extractFirstUserPrompt(sessionPath: string): string {
	if (!isRegularFile(sessionPath)) return '';
	const raw = readFileSync(sessionPath, 'utf8');
	for (const line of raw.split('\n')) {
		if (!line.trim()) continue;
		try {
			const entry = JSON.parse(line) as {
				type?: string;
				message?: { role?: string; content?: unknown };
			};
			if (entry.type !== 'message' || entry.message?.role !== 'user') continue;
			const content = entry.message.content;
			if (typeof content === 'string' && content.trim()) return content.trim();
			if (Array.isArray(content)) {
				const textPart = content.find(
					(p): p is { type: string; text?: string } =>
						typeof p === 'object' &&
						p !== null &&
						(p as { type?: string }).type === 'text',
				);
				if (typeof textPart?.text === 'string' && textPart.text.trim()) {
					return textPart.text.trim();
				}
			}
		} catch {
			// Ignore malformed lines
		}
	}
	return '';
}

export function assertRegularOrAbsent(filePath: string): void {
	if (existsSync(filePath) && !isRegularFile(filePath)) {
		throw Error(
			`Refusing to write to non-regular transcript path: ${filePath}`,
		);
	}
}

export function assertWritableSessionPath(filePath: string): void {
	assertRegularOrAbsent(filePath);
	accessSync(dirname(filePath), constants.W_OK);
	if (existsSync(filePath)) {
		accessSync(filePath, constants.W_OK);
	}
}

export function hasTimeJumpEntry(sessionPath: string, jumpId: string): boolean {
	if (!isRegularFile(sessionPath)) return false;
	const raw = readFileSync(sessionPath, 'utf8');
	for (const line of raw.split('\n')) {
		if (!line.trim()) continue;
		try {
			const entry = JSON.parse(line) as { type?: string; id?: string };
			if (entry.type === 'time_jump' && entry.id === jumpId) return true;
		} catch {
			// Ignore malformed lines
		}
	}
	return false;
}

function appendNoFollow(filePath: string, data: string): void {
	assertRegularOrAbsent(filePath);
	const buf = Buffer.from(data, 'utf8');
	const fd = openSync(
		filePath,
		constants.O_WRONLY |
			constants.O_CREAT |
			constants.O_APPEND |
			constants.O_NOFOLLOW,
		0o600,
	);
	try {
		let written = 0;
		while (written < buf.length) {
			const n = writeSync(fd, buf, written, buf.length - written);
			if (n <= 0) {
				throw Error(`Short write while appending to ${filePath}`);
			}
			written += n;
		}
	} finally {
		closeSync(fd);
	}
}

export function appendTimeJumpEntry(
	sessionPath: string,
	jump: TimeJumpRecord,
): void {
	if (hasTimeJumpEntry(sessionPath, jump.id)) return;
	const line = JSON.stringify({
		type: 'time_jump',
		id: jump.id,
		timestamp: jump.to,
		from: jump.from,
		to: jump.to,
		deltaMs: jump.deltaMs,
		...(jump.note ? { note: jump.note } : {}),
		evictedCount: jump.evictedCount,
	});
	appendNoFollow(sessionPath, `${line}\n`);
}

async function resolveGuestSessionInfo(
	vm: VM,
	username: string,
	expectedFile?: string,
): Promise<{ file: string; bytes: number } | null> {
	const script = expectedFile
		? 'f="/home/$1/.pi/sessions/$2"; [ -f "$f" ] && printf "%s\\n%s\\n" "$2" "$(wc -c < "$f")"'
		: 'f=$(ls -t /home/"$1"/.pi/sessions/*.jsonl 2>/dev/null | head -n 1); [ -n "$f" ] && [ -f "$f" ] && printf "%s\\n%s\\n" "$(basename "$f")" "$(wc -c < "$f")"';
	const args = expectedFile ? [username, expectedFile] : [username];
	const res = await vm.exec(
		['/bin/sh', '-c', script, 'session-info', ...args],
		{
			signal: AbortSignal.timeout(10_000),
		},
	);
	if (!res.ok) return null;
	const [fileLine, bytesLine] = res.stdout.trim().split('\n');
	if (!fileLine) return null;
	const bytes = Number.parseInt((bytesLine ?? '').trim(), 10);
	return {
		file: fileLine.trim(),
		bytes: Number.isFinite(bytes) && bytes >= 0 ? bytes : 0,
	};
}

export async function verifyGuestResumeSession(
	vm: VM,
	username: string,
	expectedFile?: string,
	expectedSyncedBytes?: number,
): Promise<SessionSyncState> {
	const info = await resolveGuestSessionInfo(vm, username, expectedFile);
	if (!info) {
		// Cleanly ended interactive run that was never prompted has no Pi session file yet.
		if (!expectedFile && (!expectedSyncedBytes || expectedSyncedBytes === 0)) {
			return { sessionFile: undefined, syncedBytes: 0 };
		}
		throw Error(
			expectedFile
				? `Expected Pi session "${expectedFile}" is missing inside the saved VM disk.`
				: 'No Pi session file found inside the saved VM disk.',
		);
	}
	if (expectedSyncedBytes !== undefined) {
		if (info.bytes < expectedSyncedBytes) {
			throw Error(
				`Saved Pi session "${info.file}" appears truncated (${info.bytes} < ${expectedSyncedBytes} bytes).`,
			);
		}
		return { sessionFile: info.file, syncedBytes: expectedSyncedBytes };
	}
	return { sessionFile: info.file, syncedBytes: info.bytes };
}

export function createSessionSync(
	vm: VM,
	username: string,
	sessionPath: string,
	redact: (text: string) => string,
	initial?: SessionSyncState,
): SessionSync {
	let sessionFile = initial?.sessionFile;
	let syncedBytes = initial?.syncedBytes ?? 0;
	let sawActivity = Boolean(initial?.sessionFile);
	let sawMalformedLine = false;
	let chain: Promise<void> = Promise.resolve();
	let pendingComplete = false;

	async function syncOnce(flushAll: boolean, strict = false): Promise<void> {
		if (strict && sawMalformedLine) {
			throw Error(
				'Guest Pi session previously contained a malformed JSON record; refusing strict sync.',
			);
		}
		if (!sessionFile) {
			const info = await resolveGuestSessionInfo(vm, username);
			if (!info) {
				if ((flushAll || strict) && sawActivity) {
					throw Error('No guest Pi session file was found during sync.');
				}
				return;
			}
			sessionFile = info.file;
		}
		const res = await vm.exec(
			[
				'/bin/sh',
				'-c',
				'f="/home/$2/.pi/sessions/$3"; [ -f "$f" ] && exec tail -c +"$1" "$f"',
				'sync',
				String(syncedBytes + 1),
				username,
				sessionFile,
			],
			{ signal: AbortSignal.timeout(15_000) },
		);
		if (!res.ok) {
			throw Error(
				`Failed to read guest Pi session "${sessionFile}" (exit ${res.exitCode})`,
			);
		}
		const buf = res.stdoutBuffer;
		if (buf.length === 0) return;

		let end = buf.lastIndexOf(0x0a) + 1;
		let trailingComplete = false;
		if ((flushAll || strict) && end < buf.length) {
			const tail = buf.subarray(end).toString('utf8').trim();
			if (tail) {
				try {
					JSON.parse(tail);
					end = buf.length;
					trailingComplete = true;
				} catch {
					if (strict) {
						throw Error(
							'Guest Pi session has an incomplete trailing record; wait until settled.',
						);
					}
					// Leave incomplete trailing line unsynced so it can be retried.
				}
			}
		}
		if (end <= 0) return;

		const rawChunk = buf.subarray(0, end).toString('utf8');
		let hasMalformed = false;
		for (const line of rawChunk.split('\n')) {
			if (!line.trim()) continue;
			try {
				JSON.parse(line);
			} catch {
				hasMalformed = true;
				break;
			}
		}
		if (hasMalformed) {
			if (strict) {
				throw Error(
					'Guest Pi session contains a malformed or incomplete JSON record; wait until settled.',
				);
			}
			sawMalformedLine = true;
		}
		let safe = redact(rawChunk);
		if (trailingComplete && !safe.endsWith('\n')) safe += '\n';
		appendNoFollow(sessionPath, safe);
		syncedBytes += end;
	}

	function enqueue(
		flushAll: boolean,
		throwOnError: boolean,
		strict = false,
	): Promise<void> {
		const next = chain.then(async () => {
			if (!flushAll && !strict) pendingComplete = false;
			try {
				await syncOnce(flushAll, strict);
			} catch (err) {
				if (throwOnError) throw err;
			}
		});
		chain = next.catch(() => {});
		return next;
	}

	return {
		trigger() {
			if (pendingComplete) return;
			pendingComplete = true;
			void enqueue(false, false);
		},
		markActivity() {
			sawActivity = true;
		},
		flush(flushAll = false, throwOnError = false, strict = false) {
			return enqueue(flushAll, throwOnError, strict);
		},
		getState() {
			return { sessionFile, syncedBytes };
		},
	};
}
