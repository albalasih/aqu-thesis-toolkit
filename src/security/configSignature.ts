import { CONFIG_SIGNING_PUBLIC_KEY_B64 } from './configSigningKey';

/**
 * Ed25519 signature verification for remotely synced config files.
 *
 * The signed set is `rules.json`, `faculties.json` and `texts.json`. They are covered by
 * `config.sig.json`, which holds a manifest (issue time + SHA-256 of each file) and an
 * Ed25519 signature over that manifest. The public key is compiled into the app, so a
 * GitHub account with push access alone cannot change the rules or official texts
 * on installed copies: the private key is also needed.
 *
 * Hashes are taken over normalized text (UTF-8 BOM removed, CRLF -> LF) so a Windows checkout
 * with `core.autocrlf=true` signs exactly what raw.githubusercontent.com later serves.
 */

export const SIGNED_CONFIG_FILES = ['rules.json', 'faculties.json', 'texts.json'] as const;
export type SignedConfigFileName = (typeof SIGNED_CONFIG_FILES)[number];

export const CONFIG_SIGNATURE_FILE = 'config.sig.json';
export const CONFIG_SIGNATURE_FORMAT = 'aqu-config-signature-v1';
/** Domain-separation prefix so this key's signatures cannot be replayed in another context. */
export const CONFIG_SIGNATURE_CONTEXT = 'aqu-thesis-toolkit/config/v1\n';

export interface ConfigSignatureManifest {
  issuedAt: string;
  files: Record<SignedConfigFileName, string>;
}

export interface VerifiedConfigManifest extends ConfigSignatureManifest {
  issuedAtMs: number;
}

export class ConfigSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigSignatureError';
  }
}

export function normalizeConfigText(text: string): string {
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function utf8(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256HexOfConfigText(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', utf8(normalizeConfigText(text))));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Verifies `config.sig.json` against the embedded public key (or `publicKeyB64` in tests)
 * and checks every signed file's hash. Throws `ConfigSignatureError` on any mismatch.
 */
export async function verifySignedConfigBundle(
  signatureFileText: string,
  fileTexts: Record<SignedConfigFileName, string>,
  publicKeyB64: string = CONFIG_SIGNING_PUBLIC_KEY_B64
): Promise<VerifiedConfigManifest> {
  if (!publicKeyB64) {
    throw new ConfigSignatureError('No config signing public key is embedded in this build');
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new ConfigSignatureError('WebCrypto is unavailable; cannot verify config signature');
  }

  let envelope: unknown;
  try {
    envelope = JSON.parse(signatureFileText);
  } catch {
    throw new ConfigSignatureError(`${CONFIG_SIGNATURE_FILE} is not valid JSON`);
  }
  if (
    !isRecord(envelope) ||
    envelope.format !== CONFIG_SIGNATURE_FORMAT ||
    typeof envelope.manifest !== 'string' ||
    typeof envelope.signature !== 'string'
  ) {
    throw new ConfigSignatureError(`${CONFIG_SIGNATURE_FILE} has an unsupported format`);
  }

  let key: CryptoKey;
  let signature: Uint8Array<ArrayBuffer>;
  try {
    key = await crypto.subtle.importKey(
      'raw',
      base64ToBytes(publicKeyB64),
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    signature = base64ToBytes(envelope.signature);
  } catch (err) {
    throw new ConfigSignatureError(
      `Cannot prepare Ed25519 verification (${err instanceof Error ? err.message : 'unknown error'})`
    );
  }

  const valid = await crypto.subtle.verify(
    { name: 'Ed25519' },
    key,
    signature,
    utf8(CONFIG_SIGNATURE_CONTEXT + envelope.manifest)
  );
  if (!valid) {
    throw new ConfigSignatureError('Config signature is invalid (not signed by the trusted key)');
  }

  // Only parse the manifest after the signature over its exact text has been verified.
  const manifest = JSON.parse(envelope.manifest) as unknown;
  if (!isRecord(manifest) || typeof manifest.issuedAt !== 'string' || !isRecord(manifest.files)) {
    throw new ConfigSignatureError('Signed manifest is malformed');
  }
  const issuedAtMs = Date.parse(manifest.issuedAt);
  if (!Number.isFinite(issuedAtMs)) {
    throw new ConfigSignatureError('Signed manifest has an invalid issuedAt');
  }

  const files = {} as Record<SignedConfigFileName, string>;
  for (const name of SIGNED_CONFIG_FILES) {
    const expected = manifest.files[name];
    if (typeof expected !== 'string') {
      throw new ConfigSignatureError(`Signed manifest does not cover ${name}`);
    }
    const actual = await sha256HexOfConfigText(fileTexts[name]);
    if (actual !== expected.toLowerCase()) {
      throw new ConfigSignatureError(`${name} does not match its signed hash (edited without re-signing?)`);
    }
    files[name] = expected;
  }

  return { issuedAt: manifest.issuedAt, issuedAtMs, files };
}
