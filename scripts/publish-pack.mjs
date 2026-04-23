#!/usr/bin/env node
/**
 * Sign and publish a Yonsoon Pack into this registry.
 *
 * Usage:
 *   node scripts/publish-pack.mjs <pack-source-path> [--version X.Y.Z]
 *                                 [--publisher yonsoon-official|yonsoon-ci]
 *                                 [--skills <dir>]   (default: <source-dir>/skills)
 *                                 [--no-bundle]      (skip bundle.zip)
 *                                 [--dry-run]
 *
 * <pack-source-path> may be either:
 *   - a path to a *-pack.json (recommended; siblings count as the source dir)
 *   - a path to a directory containing pack.json
 *
 * Side effects (under registry root):
 *   - packs/<slug>/v<version>/manifest.json    (signed)
 *   - packs/<slug>/v<version>/manifest.sig     (detached base64 signature)
 *   - packs/<slug>/v<version>/bundle.zip       (skills tree, optional)
 *   - packs/<slug>/index.json                  (latest pointers)
 *   - index.json                               (root registry, packs[] upserted)
 */
import {
  sign as cryptoSign,
  createPrivateKey,
  createHash,
  randomUUID,
} from 'node:crypto';
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  statSync,
  readdirSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

import { canonicalizeManifestForSigning } from './canonical.mjs';
import { loadSigningKeyPem } from './keysource.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY_ROOT = path.resolve(__dirname, '..');

const parseArgs = (argv) => {
  const out = {
    source: null,
    version: null,
    publisher: 'yonsoon-official',
    skills: null,
    bundle: true,
    dryRun: false,
  };
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === '--version') {
      out.version = argv[++i];
    } else if (arg === '--publisher') {
      out.publisher = argv[++i];
    } else if (arg === '--skills') {
      out.skills = argv[++i];
    } else if (arg === '--no-bundle') {
      out.bundle = false;
    } else if (arg === '--dry-run') {
      out.dryRun = true;
    } else if (!out.source) {
      out.source = arg;
    } else {
      throw new Error(`unexpected argument: ${arg}`);
    }
    i += 1;
  }
  if (!out.source) {
    throw new Error(
      'usage: publish-pack.mjs <pack-source> [--version X.Y.Z] [--publisher id]',
    );
  }
  return out;
};

const resolveManifestPath = (source) => {
  if (!existsSync(source)) {
    throw new Error(`source does not exist: ${source}`);
  }
  const stat = statSync(source);
  if (stat.isFile()) return path.resolve(source);
  if (stat.isDirectory()) {
    const candidates = ['pack.json'];
    for (const entry of readdirSync(source)) {
      if (entry.endsWith('-pack.json')) candidates.push(entry);
    }
    for (const c of candidates) {
      const p = path.join(source, c);
      if (existsSync(p)) return p;
    }
    throw new Error(
      `no pack.json or *-pack.json found under directory: ${source}`,
    );
  }
  throw new Error(`source must be file or directory: ${source}`);
};

const collectSkillsFiles = (skillsDir) => {
  if (!existsSync(skillsDir) || !statSync(skillsDir).isDirectory()) {
    return null;
  }
  const files = {};
  const walk = (dir, rel) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      const childRel = rel ? `${rel}/${entry}` : entry;
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full, childRel);
      } else if (st.isFile()) {
        files[childRel] = readFileSync(full);
      }
    }
  };
  walk(skillsDir, '');
  return Object.keys(files).length > 0 ? files : null;
};

const ensureDir = (dir) => mkdirSync(dir, { recursive: true });

const writeJson = (file, json) => {
  ensureDir(path.dirname(file));
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`, 'utf8');
};

const sha256Hex = (buf) =>
  createHash('sha256').update(buf).digest('hex');

const signEd25519 = (canonicalJson, privateKeyPem) => {
  const key = createPrivateKey(privateKeyPem);
  return cryptoSign(null, Buffer.from(canonicalJson, 'utf8'), key);
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  const manifestPath = resolveManifestPath(args.source);
  const sourceDir = path.dirname(manifestPath);

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (typeof manifest !== 'object' || manifest === null) {
    throw new Error('manifest is not a JSON object');
  }
  const version = args.version ?? manifest.version;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(
      'a semver version is required (--version X.Y.Z or manifest.version)',
    );
  }
  manifest.version = version;
  if (manifest.schemaVersion === undefined) {
    manifest.schemaVersion = '1.0';
  }
  if (typeof manifest.slug !== 'string') {
    throw new Error('manifest.slug is required');
  }
  const slug = manifest.slug;

  const packDir = path.join(REGISTRY_ROOT, 'packs', slug);
  const versionDir = path.join(packDir, `v${version}`);

  // Build bundle.zip from <source-dir>/skills (or --skills override).
  let bundleBytes = null;
  let bundleHash = null;
  if (args.bundle) {
    const skillsDir = args.skills
      ? path.resolve(args.skills)
      : path.join(sourceDir, 'skills');
    const files = collectSkillsFiles(skillsDir);
    if (files) {
      bundleBytes = Buffer.from(zipSync(files, { level: 6 }));
      bundleHash = sha256Hex(bundleBytes);
      manifest.bundleHash = `sha256-${bundleHash}`;
    }
  }

  const canonical = canonicalizeManifestForSigning(manifest);
  const privateKeyPem = loadSigningKeyPem();
  const sigBytes = signEd25519(canonical, privateKeyPem);
  manifest.signature = {
    algorithm: 'ed25519',
    publicKeyId: args.publisher,
    value: sigBytes.toString('base64'),
    signedAt: new Date().toISOString(),
  };

  if (args.dryRun) {
    console.log('--dry-run; would write:');
    console.log(`  ${path.relative(REGISTRY_ROOT, path.join(versionDir, 'manifest.json'))}`);
    if (bundleBytes) {
      console.log(`  ${path.relative(REGISTRY_ROOT, path.join(versionDir, 'bundle.zip'))} (${bundleBytes.length} bytes)`);
    }
    console.log(`  ${path.relative(REGISTRY_ROOT, path.join(packDir, 'index.json'))}`);
    console.log(`  ${path.relative(REGISTRY_ROOT, path.join(REGISTRY_ROOT, 'index.json'))}`);
    return;
  }

  ensureDir(versionDir);
  writeJson(path.join(versionDir, 'manifest.json'), manifest);
  writeFileSync(
    path.join(versionDir, 'manifest.sig'),
    `${sigBytes.toString('base64')}\n`,
    'utf8',
  );
  if (bundleBytes) {
    writeFileSync(path.join(versionDir, 'bundle.zip'), bundleBytes);
  }

  // Update packs/<slug>/index.json
  const packIndex = {
    slug,
    latestVersion: version,
    publisherId: args.publisher,
    versions: [version],
    updatedAt: new Date().toISOString(),
  };
  if (existsSync(path.join(packDir, 'index.json'))) {
    const prev = JSON.parse(readFileSync(path.join(packDir, 'index.json'), 'utf8'));
    const merged = new Set([...(prev.versions ?? []), version]);
    packIndex.versions = Array.from(merged).sort();
    packIndex.latestVersion = packIndex.versions[packIndex.versions.length - 1];
  }
  writeJson(path.join(packDir, 'index.json'), packIndex);

  // Update root index.json
  const rootIndexPath = path.join(REGISTRY_ROOT, 'index.json');
  const rootIndex = JSON.parse(readFileSync(rootIndexPath, 'utf8'));
  const baseUrl = `https://registry.yonsoon.ai/packs/${slug}/v${version}`;
  const entry = {
    slug,
    latestVersion: packIndex.latestVersion,
    publisherId: args.publisher,
    title: manifest.title ?? slug,
    category: manifest.category ?? 'Other',
    description: manifest.description ?? '',
    tags: Array.isArray(manifest.tags) ? manifest.tags : [],
    minDesktopVersion: manifest.minDesktopVersion ?? '0.0.0',
    manifestUrl: `${baseUrl}/manifest.json`,
    bundleUrl: bundleBytes ? `${baseUrl}/bundle.zip` : null,
    publicEndpoint: manifest.publicEndpoint ?? null,
    publicTools: Array.isArray(manifest.publicTools) ? manifest.publicTools : [],
    signed: true,
  };
  const idx = (rootIndex.packs ?? []).findIndex((p) => p.slug === slug);
  if (idx >= 0) {
    rootIndex.packs[idx] = entry;
  } else {
    rootIndex.packs = [...(rootIndex.packs ?? []), entry];
  }
  rootIndex.updatedAt = new Date().toISOString();
  rootIndex.publishRunId = randomUUID();
  writeJson(rootIndexPath, rootIndex);

  console.log(`✓ published ${slug} v${version}`);
  console.log(`  signed by   : ${args.publisher}`);
  console.log(`  manifest    : ${path.relative(REGISTRY_ROOT, path.join(versionDir, 'manifest.json'))}`);
  if (bundleBytes) {
    console.log(`  bundle.zip  : ${bundleBytes.length} bytes (sha256-${bundleHash.slice(0, 12)}...)`);
  }
  console.log(`  registry    : index.json updated (run id ${rootIndex.publishRunId})`);
};

main().catch((err) => {
  console.error(`publish-pack failed: ${err.message}`);
  process.exit(1);
});
