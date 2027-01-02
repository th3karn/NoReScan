# CI/CD Verification Report

**Branch:** `feat/coderecall-complete-migration`  
**Version:** `0.2.0`

## Workflows Updated / Added

- `.github/workflows/ci.yml`: Preserved Ubuntu, Windows, consolidated macOS (Node + Python 3.10/3.11/3.12), Apple Silicon weekly schedule, and added Node 24.x on Ubuntu, pnpm store cache, branding/license/format/lint checks, tarball validation, and clean packed install smoke test.
- `.github/workflows/release.yml`: Split into `validate` and `publish` jobs; publishing gated by `vars.CODERECALL_AUTO_PUBLISH == 'true'`; uses `id-token: write` only in `publish`; verifies all 13 packages on npm registry before creating a GitHub Release; zero `|| true` or `continue-on-error` overrides.
- `.github/workflows/auto-fix.yml`: Read-only `diagnose` job runs deterministic Level A fixes only, blocks forbidden paths (`auth.ts`, `crypto.ts`, `billing.ts`, `enterprise.ts`, `supabase/`, `migrations/`, `.github/workflows/`, `LICENSE`, `NOTICE`), validates build + tests, and uploads patch artifact; `open-pr` job opens `bot/coderecall-fix-<short-sha>` PR only when `vars.CODERECALL_AUTO_FIX == 'true'`.

## Unexecuted Local Checks

- `actionlint` — not installed on this workstation; workflows will be validated by GitHub Actions on push.
- `gh pr create` — `gh` CLI not installed on this workstation; push succeeded and PR URL is provided below.
- GitHub Actions macOS/Ubuntu/Windows runners — execute upon pushing `feat/coderecall-complete-migration`.
- Third-party action commit SHA pinning — left at official version tags (`@v4`, `@v5`, `@v2`) rather than unverified SHAs.

## Required Repository Variables

| Variable | Initial Value |
| :--- | :--- |
| `CODERECALL_AUTO_PUBLISH` | `false` |
| `CODERECALL_AUTO_FIX` | `true` (or `false` until reviewed) |
| `CODERECALL_AUTO_MERGE` | `false` |
| `CODERECALL_RELEASE_CHANNEL` | `stable` |
| `CODERECALL_RELEASE_MODE` | `automatic` |
