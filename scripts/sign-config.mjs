#!/usr/bin/env node
// Signs public/config/{rules,faculties,texts}.json and writes public/config/config.sig.json.
//   npm run config:sign -- [private-key-path]      (or set AQU_CONFIG_SIGNING_KEY)
// Run this after every edit to those files, then commit the JSON files together with config.sig.json.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  CONFIG_DIR,
  ROOT,
  SIGNATURE_CONTEXT,
  SIGNATURE_FORMAT,
  SIGNATURE_PATH,
  SIGNED_CONFIG_FILES,
  rawPublicKeyB64,
  readEmbeddedPublicKeyB64,
  resolvePrivateKeyPath,
  sha256HexOfConfigText
} from './config-signing-lib.mjs';

const keyPath = resolvePrivateKeyPath(process.argv[2]);
if (!fs.existsSync(keyPath)) {
  console.error(`Private key not found: ${keyPath}`);
  console.error('Pass its path as an argument or set AQU_CONFIG_SIGNING_KEY.');
  process.exit(1);
}

const privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath));
const pubB64 = rawPublicKeyB64(crypto.createPublicKey(privateKey));
if (pubB64 !== readEmbeddedPublicKeyB64()) {
  console.error('This private key does not match the public key embedded in src/security/configSigningKey.ts.');
  console.error('Installed apps would reject the signature. Aborting.');
  process.exit(1);
}

const files = {};
for (const name of SIGNED_CONFIG_FILES) {
  const text = fs.readFileSync(path.join(CONFIG_DIR, name), 'utf-8');
  try {
    JSON.parse(text);
  } catch (err) {
    console.error(`${name} is not valid JSON: ${err.message}`);
    process.exit(1);
  }
  files[name] = sha256HexOfConfigText(text);
}

const manifest = JSON.stringify({ issuedAt: new Date().toISOString(), files });
const signature = crypto
  .sign(null, Buffer.from(SIGNATURE_CONTEXT + manifest, 'utf8'), privateKey)
  .toString('base64');

fs.writeFileSync(
  SIGNATURE_PATH,
  JSON.stringify({ format: SIGNATURE_FORMAT, manifest, signature }, null, 2) + '\n',
  'utf-8'
);

console.log(`Signed ${SIGNED_CONFIG_FILES.join(', ')}`);
console.log(`Wrote ${path.relative(ROOT, SIGNATURE_PATH)} — commit it together with the JSON files.`);
