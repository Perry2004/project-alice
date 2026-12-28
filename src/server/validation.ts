import { HTTPException } from 'hono/http-exception';

export function assertHttpsUrl(raw: string | undefined, label: string): void {
	const trimmed = raw?.trim();
	if (!trimmed) return;
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw new HTTPException(400, { message: `Invalid ${label}: "${trimmed}"` });
	}
	if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
		throw new HTTPException(400, {
			message: `${label} must be an https:// URL without embedded credentials.`,
		});
	}
}
