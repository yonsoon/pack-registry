# Yonsoon Pack Registry

> Public registry of signed [Yonsoon Pack v1](https://yonsoon.ai/) manifests.
> Powered by GitHub Pages, served at `https://registry.yonsoon.ai`
> (and from the `<owner>.github.io/pack-registry/` fallback URL until the
> custom domain is wired).

## What is this?

A Yonsoon Pack is a portable bundle of system prompts, MCP skills, and
optional store-level public endpoints (see
[YWKSD v1 spec](https://github.com/yonsoon/yonsoon-desktop/blob/main/docs/specs/ywksd-v1.md)).

This repository holds the **signed manifests** of every pack published
under the official channel. Yonsoon Desktop's Marketplace Discover
section pulls `index.json` from this registry on startup and verifies
each pack's Ed25519 signature against the publisher list in
`yonsoon-desktop/apps/ui-tars/resources/trusted-publishers.json`.

## Layout

```
.
├── index.json                                    ← root index (consumed by Yonsoon Desktop)
├── keys/
│   ├── yonsoon-official.pub                      ← public key (base64 SPKI)
│   └── yonsoon-ci.pub
├── packs/
│   └── <slug>/
│       ├── index.json                            ← pack-level metadata
│       └── v<X.Y.Z>/
│           ├── manifest.json                     ← signed pack manifest
│           ├── manifest.sig                      ← detached Ed25519 signature
│           └── bundle.zip                        ← skill + assets bundle
├── scripts/
│   └── publish-pack.mjs                          ← signing + publishing script
└── .github/workflows/
    ├── publish.yml                               ← CI: sign + push on tag
    └── pages.yml                                 ← CI: deploy to GitHub Pages
```

## Publishing a new pack version

```bash
# 1. Make sure the signing private key is in the macOS Keychain or in
#    the YONSOON_SIGNING_KEY environment variable (base64 PEM).
#    See yonsoon-desktop/scripts/setup-signing-keys.mjs.

# 2. Run the publish script against a pack source directory.
#    The directory must contain a pack.json (or *-pack.json) manifest
#    plus an optional skills/ subtree.
node scripts/publish-pack.mjs \
  ../yonsoon-desktop/apps/ui-tars/resources/expert-packs/fenghua-beef-noodle-pack.json \
  --version 0.1.0

# 3. Inspect the diff, commit, push.
git add packs/ index.json
git commit -m "publish(fenghua-beef-noodle): v0.1.0"
git push
```

## Verification

```bash
node scripts/verify-pack.mjs packs/fenghua-beef-noodle/v0.1.0/manifest.json
```

The script re-canonicalizes the manifest (strip `signature`, sort all
keys recursively, no whitespace, UTF-8) and verifies the signature
bytes against `keys/<publicKeyId>.pub`.

## License

Manifests are released under the same license as the pack itself
(typically Apache-2.0). Registry tooling is Apache-2.0.
