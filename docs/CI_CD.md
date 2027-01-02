# CI/CD & npm Publishing Guide

## Workflows

1. **`.github/workflows/ci.yml`** — Runs on push, PR, schedule (Apple Silicon macOS), and manual dispatch across Ubuntu, Windows, macOS (consolidated Node + Python 3.10/3.11/3.12), Node 22.x and 24.x (Ubuntu). Validates branding, licenses, formatting, lint, build, typecheck, tests, tarball contents, and clean packed install smoke test.
2. **`.github/workflows/auto-fix.yml`** — Read-only diagnosis generates verified Level A patch artifacts; PR creation runs only when `vars.CODERECALL_AUTO_FIX == 'true'`. Auto-merge is disabled.
3. **`.github/workflows/release.yml`** — Validates release candidate and saves artifacts. Publishes to npm ONLY when `vars.CODERECALL_AUTO_PUBLISH == 'true'`, in topological dependency order, stopping immediately on failure, verifying registry presence before creating the GitHub Release.

## Required GitHub Repository Variables

| Variable | Initial Value |
| :--- | :--- |
| `CODERECALL_AUTO_PUBLISH` | `false` |
| `CODERECALL_AUTO_FIX` | `true` (optional; default false until enabled) |
| `CODERECALL_AUTO_MERGE` | `false` |
| `CODERECALL_RELEASE_CHANNEL` | `stable` |
| `CODERECALL_RELEASE_MODE` | `automatic` |

## One-Time npm Organization Setup

1. Confirm ownership of the `@coderecall` organization on npm (2FA enabled).
2. Configure **Trusted Publishers (GitHub Actions OIDC)** for each of the 13 `@coderecall/*` packages pointing to `release.yml` (or provide a granular `NPM_TOKEN` secret only if OIDC is unavailable for initial publication).
3. Run a dry-run first: `node scripts/release.mjs dry-run`.
4. After publishing `@coderecall/*` v0.2.0 and verifying with `node scripts/check-registry.mjs --require-all`, optionally run `node scripts/deprecate-norescan.mjs --i-confirm-coderecall-is-live`.

## Release Recovery

If a release partially publishes, trigger `Release & Publish` with `mode: retry` (or `node scripts/release.mjs retry`). Already-published versions are verified and skipped; only missing packages are published.
