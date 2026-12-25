import 'reflect-metadata';
import { createHash, createPrivateKey, randomBytes } from 'node:crypto';
import { createSecureContext, type SecureContext } from 'node:tls';
import {
	AuthorityKeyIdentifierExtension,
	BasicConstraintsExtension,
	ExtendedKeyUsage,
	ExtendedKeyUsageExtension,
	KeyUsageFlags,
	KeyUsagesExtension,
	SubjectAlternativeNameExtension,
	SubjectKeyIdentifierExtension,
	X509CertificateGenerator,
} from '@peculiar/x509';

const KEY_ALGO = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN_ALGO = { name: 'ECDSA', hash: 'SHA-256' } as const;
const CA_SUBJECT = 'C=US, O=Global Trust Services LLC, CN=GTS Root R5';
const DAY_MS = 86_400_000;

function positiveSerialHex(): string {
	const bytes = randomBytes(16);
	bytes[0] = (bytes[0] ?? 0) & 0x7f || 1;
	return bytes.toString('hex');
}

async function exportKeyPem(key: CryptoKey): Promise<string> {
	const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', key));
	return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })
		.export({ format: 'pem', type: 'pkcs8' })
		.toString();
}

// Deterministically backdate leaf certs 12–58 days before worldNow with 90-day validity.
function leafValidity(hostname: string, worldNowMs: number) {
	const digest = createHash('sha256').update(`tls-leaf:${hostname}`).digest();
	const ageSeconds = 12 * 86_400 + (digest.readUInt32BE(0) % (46 * 86_400));
	const notBefore = new Date(worldNowMs - ageSeconds * 1000);
	return { notBefore, notAfter: new Date(notBefore.getTime() + 90 * DAY_MS) };
}

export interface WorldTls {
	readonly caCertPem: string;
	createSecureContext(hostname: string): Promise<SecureContext>;
}

export async function createWorldTls(worldNowMs: number): Promise<WorldTls> {
	const caKeys = await crypto.subtle.generateKey(KEY_ALGO, true, [
		'sign',
		'verify',
	]);
	const caCert = await X509CertificateGenerator.createSelfSigned({
		serialNumber: positiveSerialHex(),
		name: CA_SUBJECT,
		notBefore: new Date(worldNowMs - 6 * 365 * DAY_MS),
		notAfter: new Date(worldNowMs + 14 * 365 * DAY_MS),
		signingAlgorithm: SIGN_ALGO,
		keys: caKeys,
		extensions: [
			new BasicConstraintsExtension(true, undefined, true),
			new KeyUsagesExtension(
				KeyUsageFlags.keyCertSign | KeyUsageFlags.cRLSign,
				true,
			),
			await SubjectKeyIdentifierExtension.create(caKeys.publicKey),
			await AuthorityKeyIdentifierExtension.create(caKeys.publicKey),
		],
	});
	const caAki = await AuthorityKeyIdentifierExtension.create(caKeys.publicKey);

	async function createHostContext(hostname: string): Promise<SecureContext> {
		const leafKeys = await crypto.subtle.generateKey(KEY_ALGO, true, [
			'sign',
			'verify',
		]);
		const { notBefore, notAfter } = leafValidity(hostname, worldNowMs);
		const leafCert = await X509CertificateGenerator.create({
			serialNumber: positiveSerialHex(),
			subject: `CN=${hostname}`,
			issuer: caCert.subject,
			notBefore,
			notAfter,
			signingAlgorithm: SIGN_ALGO,
			publicKey: leafKeys.publicKey,
			signingKey: caKeys.privateKey,
			extensions: [
				new BasicConstraintsExtension(false),
				new KeyUsagesExtension(KeyUsageFlags.digitalSignature, true),
				new ExtendedKeyUsageExtension([ExtendedKeyUsage.serverAuth]),
				new SubjectAlternativeNameExtension([{ type: 'dns', value: hostname }]),
				await SubjectKeyIdentifierExtension.create(leafKeys.publicKey),
				caAki,
			],
		});
		return createSecureContext({
			key: await exportKeyPem(leafKeys.privateKey),
			cert: leafCert.toString('pem'),
		});
	}

	return {
		caCertPem: caCert.toString('pem'),
		createSecureContext: createHostContext,
	};
}
