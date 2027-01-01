const LOCALHOST_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLocalhostHost(hostname: string): boolean {
	return LOCALHOST_HOSTS.has(hostname.toLowerCase());
}

export function parseProviderBaseUrl(raw: string, label: string): URL {
	const trimmed = raw.trim();
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw Error(`Invalid ${label}: "${trimmed}".`);
	}
	if (parsed.username || parsed.password || parsed.search || parsed.hash) {
		throw Error(
			`${label} must not contain embedded credentials, query strings, or fragments.`,
		);
	}
	const isHttps = parsed.protocol === 'https:';
	const isLocalHttp =
		parsed.protocol === 'http:' && isLocalhostHost(parsed.hostname);
	if (!isHttps && !isLocalHttp) {
		throw Error(
			`${label} must use https:// (or http://localhost, http://127.0.0.1, or http://[::1]).`,
		);
	}
	return parsed;
}

export function normalizeProviderBaseUrl(raw: string, label: string): string {
	return parseProviderBaseUrl(raw, label).href.replace(/\/+$/, '');
}
