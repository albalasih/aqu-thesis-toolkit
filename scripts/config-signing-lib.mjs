// Shared helpers for config signing scripts. Must stay byte-compatible with
// src/security/configSignature.ts (normalization, hashing, signed message layout).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const CONFIG_DIR = path.join(ROOT, 'public', 'config');
export const PUBLIC_KEY_TS = path.join(ROOT, 'src', 'security', 'configSigningKey.ts');
export const SIGNATURE_PATH = path.join(CONFIG_DIR, 'config.sig.json');

export const SIGNED_CONFIG_FILES = ['rules.json', 'faculties.json', 'texts.json'];
export const SIGNATURE_FORMAT = 'aqu-config-signature-v1';
export const SIGNATURE_CONTEXT = 'aqu-thesis-toolkit/config/v1\n';

/** Default private key location: outside the repository, next to the updater key folder. */
export const DEFAULT_PRIVATE_KEY_PATH = path.resolve(
  ROOT,
  '..',
  'AQU-Config-Signing-Key',
  'aqu-config-signing.key'
);

export function normalizeConfigText(text) {
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

export function sha256HexOfConfigText(text) {
  return crypto.createHash('sha256').update(normalizeConfigText(text), 'utf8').digest('hex');
}

export function rawPublicKeyB64(publicKey) {
  const jwk = publicKey.export({ format: 'jwk' });
  return Buffer.from(jwk.x, 'base64url').toString('base64');
}

export function readEmbeddedPublicKeyB64() {
  const src = fs.readFileSync(PUBLIC_KEY_TS, 'utf-8');
  const m = src.match(/CONFIG_SIGNING_PUBLIC_KEY_B64\s*=\s*'([^']*)'/);
  return m ? m[1] : '';
}

export function resolvePrivateKeyPath(argPath) {
  return path.resolve(argPath || process.env.AQU_CONFIG_SIGNING_KEY || DEFAULT_PRIVATE_KEY_PATH);
}
