/**
 * Resolve an Ed25519 PEM private key from one of three locations, in order:
 *   1. env var YONSOON_SIGNING_KEY (base64 of the PEM body)
 *   2. env var YONSOON_SIGNING_KEY_PEM (the PEM string itself, multi-line)
 *   3. macOS Keychain (service: yonsoon-pack-registry, account: yonsoon-pack-signer)
 *
 * Throws with a clear message if none of these resolve. Never echoes the
 * key bytes anywhere visible.
 */
import { execFileSync } from 'node:child_process';

const KEYCHAIN_SERVICE = 'yonsoon-pack-registry';
const KEYCHAIN_ACCOUNT = 'yonsoon-pack-signer';

const fromEnvBase64 = () => {
  const b64 = process.env.YONSOON_SIGNING_KEY;
  if (!b64) return null;
  try {
    return Buffer.from(b64, 'base64').toString('utf8');
  } catch {
    return null;
  }
};

const fromEnvPem = () => {
  const pem = process.env.YONSOON_SIGNING_KEY_PEM;
  if (!pem) return null;
  return pem.includes('BEGIN') ? pem : null;
};

const fromKeychain = () => {
  if (process.platform !== 'darwin') return null;
  try {
    const out = execFileSync(
      'security',
      [
        'find-generic-password',
        '-s',
        KEYCHAIN_SERVICE,
        '-a',
        KEYCHAIN_ACCOUNT,
        '-w',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' },
    );
    return out.trim();
  } catch {
    return null;
  }
};

export const loadSigningKeyPem = () => {
  const sources = [
    ['YONSOON_SIGNING_KEY env', fromEnvBase64],
    ['YONSOON_SIGNING_KEY_PEM env', fromEnvPem],
    [`macOS Keychain (${KEYCHAIN_SERVICE}/${KEYCHAIN_ACCOUNT})`, fromKeychain],
  ];
  for (const [, resolver] of sources) {
    const pem = resolver();
    if (pem && pem.includes('BEGIN')) return pem;
  }
  const tried = sources.map(([label]) => `  - ${label}`).join('\n');
  throw new Error(
    `Could not load a signing private key. Tried:\n${tried}\n\n` +
      'Run yonsoon-desktop/scripts/setup-signing-keys.mjs first, or set ' +
      'YONSOON_SIGNING_KEY (base64 PEM) in your environment.',
  );
};
