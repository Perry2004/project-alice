import pino, { type Logger, type LoggerOptions } from 'pino';
import pinoPretty from 'pino-pretty';

const REDACTED = '[REDACTED]';
const MAX_SCRUB_DEPTH = 8;

const SECRET_ENV_KEYS = [
	'ALICE_API_KEY',
	'ALICE_AGENT_API_KEY',
	'ALICE_WORLD_API_KEY',
	'ALICE_ENCHANT_API_KEY',
	'ALICE_DECISION_API_KEY',
	'OPENAI_API_KEY',
	'ANTHROPIC_API_KEY',
	'GEMINI_API_KEY',
	'GOOGLE_API_KEY',
];

const SENSITIVE_KEY_RE =
	/^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|api[_-]?key|agent[_-]?api[_-]?key|world[_-]?api[_-]?key|enchant[_-]?api[_-]?key|decision[_-]?api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|passwd|secret)$/i;

const REDACT_PATHS = [
	'apiKey',
	'api_key',
	'agentApiKey',
	'worldApiKey',
	'enchantApiKey',
	'decisionApiKey',
	'authorization',
	'proxy-authorization',
	'cookie',
	'set-cookie',
	'x-api-key',
	'token',
	'accessToken',
	'refreshToken',
	'password',
	'secret',
	'*.apiKey',
	'*.api_key',
	'*.agentApiKey',
	'*.worldApiKey',
	'*.enchantApiKey',
	'*.decisionApiKey',
	'*.authorization',
	'*.cookie',
	'*.set-cookie',
	'*.token',
	'*.accessToken',
	'*.refreshToken',
	'*.password',
	'*.secret',
	'headers.authorization',
	'headers["proxy-authorization"]',
	'headers.cookie',
	'headers["set-cookie"]',
	'headers["x-api-key"]',
	'req.headers.authorization',
	'req.headers["proxy-authorization"]',
	'req.headers.cookie',
	'req.headers["set-cookie"]',
	'req.headers["x-api-key"]',
	'res.headers["set-cookie"]',
	'*.headers.authorization',
	'*.headers.cookie',
	'*.headers["x-api-key"]',
];

const registeredSecrets = new Set<string>();

export function registerLogSecret(secret: string | undefined): void {
	const trimmed = secret?.trim();
	if (trimmed && trimmed.length >= 6) {
		registeredSecrets.add(trimmed);
	}
}

function collectActiveSecrets(): string[] {
	const secrets = new Set(registeredSecrets);
	for (const key of SECRET_ENV_KEYS) {
		const val = process.env[key]?.trim();
		if (val && val.length >= 6) {
			secrets.add(val);
		}
	}
	return [...secrets].sort((a, b) => b.length - a.length);
}

export function sanitizeLogUrl(rawUrl: string): string {
	try {
		const parsed = new URL(rawUrl);
		const base = `${parsed.origin}${parsed.pathname}`;
		return parsed.search ? `${base}?${REDACTED}` : base;
	} catch {
		return scrubSecrets(rawUrl);
	}
}

export function scrubSecrets(text: string): string {
	let out = text;
	for (const secret of collectActiveSecrets()) {
		if (out.includes(secret)) {
			out = out.replaceAll(secret, REDACTED);
		}
	}
	return out
		.replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${REDACTED}`)
		.replace(/(https?:\/\/)([^/\s:@]+:[^/\s@]+)@/gi, `$1${REDACTED}@`)
		.replace(
			/\b(?:sk-(?:proj-|ant-|live-|test-)?|gsk_|AIza)[A-Za-z0-9_-]{16,}\b/g,
			REDACTED,
		);
}

function scrubError(err: Error, seen: WeakSet<object>, depth: number): Error {
	const clone = new Error(scrubSecrets(err.message));
	clone.name = err.name;
	if (err.stack) clone.stack = scrubSecrets(err.stack);
	if ('code' in err && err.code !== undefined) {
		(clone as Error & { code?: unknown }).code = scrubValue(
			err.code,
			seen,
			depth + 1,
		);
	}
	if ('status' in err && err.status !== undefined) {
		(clone as Error & { status?: unknown }).status = scrubValue(
			err.status,
			seen,
			depth + 1,
		);
	}
	if (err.cause !== undefined) {
		clone.cause =
			depth + 1 < MAX_SCRUB_DEPTH
				? scrubValue(err.cause, seen, depth + 1)
				: '[Truncated]';
	}
	return clone;
}

function scrubValue(
	value: unknown,
	seen: WeakSet<object>,
	depth: number,
): unknown {
	if (typeof value === 'string') return scrubSecrets(value);
	if (value === null || typeof value !== 'object') return value;
	if (depth >= MAX_SCRUB_DEPTH) return '[Truncated]';
	if (seen.has(value)) return '[Circular]';
	seen.add(value);

	if (value instanceof Error) return scrubError(value, seen, depth);
	if (Array.isArray(value)) {
		return value.map((item) => scrubValue(item, seen, depth + 1));
	}

	const result: Record<string, unknown> = {};
	for (const [key, val] of Object.entries(value)) {
		result[key] = SENSITIVE_KEY_RE.test(key)
			? REDACTED
			: scrubValue(val, seen, depth + 1);
	}
	return result;
}

function createDestination() {
	const { LOG_FORMAT } = process.env;
	const usePretty = Boolean(process.stderr.isTTY) && LOG_FORMAT !== 'json';
	if (usePretty) {
		return pinoPretty({
			destination: 2,
			colorize: true,
			translateTime: 'HH:MM:ss',
			ignore: 'pid,hostname',
		});
	}
	return pino.destination(2);
}

const { LOG_LEVEL } = process.env;

const options: LoggerOptions = {
	level: LOG_LEVEL?.trim() || 'info',
	redact: {
		paths: REDACT_PATHS,
		censor: REDACTED,
	},
	hooks: {
		logMethod(inputArgs, method) {
			const seen = new WeakSet<object>();
			const sanitized = inputArgs.map((arg) => scrubValue(arg, seen, 0));
			return method.apply(this, sanitized as Parameters<typeof method>);
		},
	},
};

export const logger: Logger = pino(options, createDestination());

export function createLogger(module: string): Logger {
	return logger.child({ module });
}
