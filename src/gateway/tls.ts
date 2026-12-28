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

export interface CaRenewal {
	readonly caCertPem: string;
	commit(): void;
}

export interface WorldTls {
	readonly caCertPem: string;
	createSecureContext(hostname: string): Promise<SecureContext>;
	prepareCaRenewal(worldNowMs: number): Promise<CaRenewal | null>;
}

const CA_PAST_YEARS = 6;
const CA_FUTURE_YEARS = 50;
const CA_RENEW_MARGIN_MS = 365 * DAY_MS;

async function generateCa(anchorMs: number) {
	const caKeys = await crypto.subtle.generateKey(KEY_ALGO, true, [
		'sign',
		'verify',
	]);
	const notBeforeMs = anchorMs - CA_PAST_YEARS * 365 * DAY_MS;
	const notAfterMs = anchorMs + CA_FUTURE_YEARS * 365 * DAY_MS;
	const caCert = await X509CertificateGenerator.createSelfSigned({
		serialNumber: positiveSerialHex(),
		name: CA_SUBJECT,
		notBefore: new Date(notBeforeMs),
		notAfter: new Date(notAfterMs),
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
	return {
		caKeys,
		caCert,
		caAki,
		caCertPem: caCert.toString('pem'),
		notBeforeMs,
		notAfterMs,
	};
}

export async function createWorldTls(
	worldNow: number | (() => number),
): Promise<WorldTls> {
	const getWorldNowMs =
		typeof worldNow === 'function' ? worldNow : () => worldNow;
	let ca = await generateCa(getWorldNowMs());

	async function createHostContext(hostname: string): Promise<SecureContext> {
		const leafKeys = await crypto.subtle.generateKey(KEY_ALGO, true, [
			'sign',
			'verify',
		]);
		const { notBefore, notAfter } = leafValidity(hostname, getWorldNowMs());
		const leafCert = await X509CertificateGenerator.create({
			serialNumber: positiveSerialHex(),
			subject: `CN=${hostname}`,
			issuer: ca.caCert.subject,
			notBefore,
			notAfter,
			signingAlgorithm: SIGN_ALGO,
			publicKey: leafKeys.publicKey,
			signingKey: ca.caKeys.privateKey,
			extensions: [
				new BasicConstraintsExtension(false),
				new KeyUsagesExtension(KeyUsageFlags.digitalSignature, true),
				new ExtendedKeyUsageExtension([ExtendedKeyUsage.serverAuth]),
				new SubjectAlternativeNameExtension([{ type: 'dns', value: hostname }]),
				await SubjectKeyIdentifierExtension.create(leafKeys.publicKey),
				ca.caAki,
			],
		});
		return createSecureContext({
			key: await exportKeyPem(leafKeys.privateKey),
			cert: leafCert.toString('pem'),
		});
	}

	async function prepareCaRenewal(
		worldNowMs: number,
	): Promise<CaRenewal | null> {
		if (
			worldNowMs >= ca.notBeforeMs &&
			worldNowMs <= ca.notAfterMs - CA_RENEW_MARGIN_MS
		) {
			return null;
		}
		const nextCa = await generateCa(worldNowMs);
		return {
			caCertPem: nextCa.caCertPem,
			commit() {
				ca = nextCa;
			},
		};
	}

	return {
		get caCertPem() {
			return ca.caCertPem;
		},
		createSecureContext: createHostContext,
		prepareCaRenewal,
	};
}
