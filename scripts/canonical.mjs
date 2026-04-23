/**
 * Canonical JSON helper — kept in its own module so both publish-pack.mjs
 * and verify-pack.mjs import the EXACT same canonicalization. This MUST
 * stay byte-identical to canonicalize() in
 * yonsoon-desktop/apps/ui-tars/src/main/services/packSignature.ts.
 */

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const canonicalize = (input) => {
  if (input === null || typeof input !== 'object') {
    return JSON.stringify(input);
  }
  if (Array.isArray(input)) {
    return `[${input.map((item) => canonicalize(item)).join(',')}]`;
  }
  const obj = input;
  const keys = Object.keys(obj).sort();
  const parts = keys.map(
    (key) => `${JSON.stringify(key)}:${canonicalize(obj[key])}`,
  );
  return `{${parts.join(',')}}`;
};

export const canonicalizeManifestForSigning = (manifest) => {
  if (!isPlainObject(manifest)) {
    throw new TypeError('manifest must be a plain object');
  }
  // eslint-disable-next-line no-unused-vars
  const { signature, ...rest } = manifest;
  return canonicalize(rest);
};
