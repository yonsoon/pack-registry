import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { canonicalizeManifestForSigning } from './canonical.mjs';

describe('canonicalizeManifestForSigning', () => {
  it('produces identical bytes regardless of key order', () => {
    const a = canonicalizeManifestForSigning({
      slug: 'p',
      title: 'T',
      meta: { z: 1, a: 2 },
    });
    const b = canonicalizeManifestForSigning({
      meta: { a: 2, z: 1 },
      title: 'T',
      slug: 'p',
    });
    assert.equal(a, b);
  });

  it('strips signature field before serializing', () => {
    const withoutSig = canonicalizeManifestForSigning({
      slug: 'p',
      title: 'T',
    });
    const withSig = canonicalizeManifestForSigning({
      slug: 'p',
      title: 'T',
      signature: { algorithm: 'ed25519', publicKeyId: 'k', value: 'v' },
    });
    assert.equal(withoutSig, withSig);
  });

  it('matches the desktop canonicalizer byte-for-byte (regression)', () => {
    const sample = {
      schemaVersion: '1.0',
      slug: 'fenghua-beef-noodle',
      title: '\u5949\u5316\u725b\u8089\u9762',
      version: '0.1.0',
      tags: ['catering', 'ningbo'],
      author: { name: 'Yonsoon', url: 'https://yonsoon.ai' },
      publicTools: ['menu_list', 'order_place'],
    };
    const out = canonicalizeManifestForSigning(sample);
    // This expected blob is the output of the desktop canonicalize() in
    // packSignature.ts at commit d4b00da; if you change either side you
    // MUST update both. Sorted keys, no whitespace, JSON.stringify
    // semantics for primitives (which means non-ASCII stays raw UTF-8).
    const expected =
      '{"author":{"name":"Yonsoon","url":"https://yonsoon.ai"},' +
      '"publicTools":["menu_list","order_place"],' +
      '"schemaVersion":"1.0","slug":"fenghua-beef-noodle",' +
      '"tags":["catering","ningbo"],"title":"\u5949\u5316\u725b\u8089\u9762",' +
      '"version":"0.1.0"}';
    assert.equal(out, expected);
  });
});
