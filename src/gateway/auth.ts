import { randomBytes, timingSafeEqual } from 'node:crypto';

export function generateGatewayApiKey(): string {
	return `sk-${randomBytes(24).toString('hex')}`;
}

export function isValidBearerToken(
	request: Request,
	expectedApiKey?: string,
): boolean {
	if (!expectedApiKey) return false;
	const auth = request.headers.get('authorization');
	if (!auth) return false;
	const match = /^Bearer\s+(\S+)$/i.exec(auth.trim());
	if (!match?.[1]) return false;
	const provided = Buffer.from(match[1], 'utf8');
	const expected = Buffer.from(expectedApiKey, 'utf8');
	if (provided.length !== expected.length) return false;
	return timingSafeEqual(provided, expected);
}
