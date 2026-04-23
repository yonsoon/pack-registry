#!/usr/bin/env node
/**
 * Verify a signed Yonsoon Pack manifest.
 *
 * Usage:
 *   node scripts/verify-pack.mjs <manifest.json> [--keys <keys-dir>]
 *
 * Looks up signature.publicKeyId in <keys-dir>/<id>.pub (default keys/),
 * which contains a base64 SPKI public key (or the placeholder string used
 * before keys are bootstrapped). Returns exit 0 on success, 1 on failure,
 * 2 on placeholder/unbootstrapped keys.
 */
import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { canonicalizeManifestForSigning } from './canonical.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY_ROOT = path.resolve(__dirname, '..');

const parseArgs = (argv) => {
  let manifest = null;
  let keysDir = path.join(REGISTRY_ROOT, 'keys');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--keys') {
      keysDir = path.resolve(argv[++i]);
    } else if (!manifest) {
      manifest = argv[i];
    }
  }
  if (!manifest) {
    throw new Error('usage: verify-pack.mjs <manifest.json> [--keys <dir>]');
  }
  return { manifest, keysDir };
};

const importPublicKey = (raw) => {
  const trimmed = raw.trim();
  if (trimmed.startsWith('PLACEHOLDER')) {
    const err = new Error(
      'public key file contains the bootstrap placeholder; ' +
        'run yonsoon-desktop/scripts/setup-signing-keys.mjs first',
    );
    err.code = 'PLACEHOLDER';
    throw err;
  }
  if (trimmed.includes('BEGIN PUBLIC KEY')) {
    return createPublicKey({ key: trimmed, format: 'pem' });
  }
  // Treat as base64 SPKI body or 32-byte raw key.
  const body = trimmed.replace(/\s+/g, '');
  const bytes = Buffer.from(body, 'base64');
  if (bytes.length === 32) {
    const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
    return createPublicKey({
      key: Buffer.concat([spkiPrefix, bytes]),
      format: 'der',
      type: 'spki',
    });
  }
  return createPublicKey({ key: bytes, format: 'der', type: 'spki' });
};

const main = () => {
  const { manifest: manifestPath, keysDir } = parseArgs(process.argv.slice(2));
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const sig = manifest.signature;
  if (!sig || sig.algorithm !== 'ed25519') {
    console.error('manifest is missing an Ed25519 signature block');
    process.exit(1);
  }
  const keyPath = path.join(keysDir, `${sig.publicKeyId}.pub`);
  if (!existsSync(keyPath)) {
    console.error(`unknown publisher key: ${sig.publicKeyId} (looked at ${keyPath})`);
    process.exit(1);
  }
  let publicKey;
  try {
    publicKey = importPublicKey(readFileSync(keyPath, 'utf8'));
  } catch (err) {
    console.error(`could not load key ${sig.publicKeyId}: ${err.message}`);
    process.exit(err.code === 'PLACEHOLDER' ? 2 : 1);
  }
  const canonical = canonicalizeManifestForSigning(manifest);
  const ok = cryptoVerify(
    null,
    Buffer.from(canonical, 'utf8'),
    publicKey,
    Buffer.from(sig.value, 'base64'),
  );
  if (!ok) {
    console.error('✗ signature does not match canonical manifest');
    process.exit(1);
  }
  console.log(`✓ verified ${manifest.slug}@${manifest.version} by ${sig.publicKeyId}`);
};

main();
