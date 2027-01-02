# CodeRecall Migration Report

**Branch:** `feat/coderecall-complete-migration`  
**Base Commit:** `947992cef02f96dd9e02e31886ef2065acf10cad` (`v0.1.3`)  
**Target Version:** `0.2.0`  
**Maintainer:** LostGit Solutions  
**License:** Apache-2.0 (`sdk/python/` retains MIT pending explicit owner confirmation)

## Summary of Changes

- **13 Packages Renamed:** All `@norescan/*` packages renamed to `@coderecall/*` at `0.2.0`, root renamed to `coderecall-monorepo`, `pnpm-lock.yaml` regenerated.
- **No `@lostgit/` npm prefix used.** LostGit Solutions is credited as author, copyright holder (`© 2026–2027 LostGit Solutions`), and maintainer.
- **Licensing Added:** Official Apache License 2.0 `LICENSE`, `NOTICE`, `TRADEMARKS.md`, `SECURITY.md`, `THIRD_PARTY_NOTICES.md`, synced into all 13 packages and included in tarballs.
- **Executable Aliases:** `coderecall`, collision-safe `cr-memory`, legacy `norescan` and `no-rescan`; MCP binary `coderecall-mcp` and legacy `norescan-mcp`.
- **Safe Migration:** `.norescan/` and `.repomind/` → `.coderecall/` (`coderecall.db`, `.coderecallignore`) with SQLite-consistent snapshots (`VACUUM INTO`), `PRAGMA integrity_check`, migration lock, conflict refusal, `--dry-run`, `--status`, and `--rollback`.
- **Environment Compatibility:** `CODERECALL_*` variables added with legacy `NORESCAN_*` fallback (`packages/shared/src/env.ts`).
- **Cloud Compatibility Preserved:** Deployed Supabase tables, RPCs (`norescan_register`, `norescan_revoke`, `norescan_team`), and `norescan-billing` edge function were intentionally NOT renamed.
- **Organic Promotion & DX:** Added `stats`, `report` (`--markdown`/`--json`/`--svg`), `badge` (`--variant`/`--markdown`/`--svg`), `benchmark`, `version`, and global flags `--no-color`, `--offline`, `--no-update-check`, `--no-branding`.
- **CLI Update Manager:** `packages/cli/src/update-manager.ts` with 24h cache, 4s timeout, semver prerelease filtering, offline safety, and notification suppression.
- **Safe Auto-Fix Guards:** Added Level A/B/C classification, forbidden path rejection, max files/lines bounds, and rollback snapshots in `packages/fixer/src/fixer-engine.ts`.
- **Future Deprecation Script:** `scripts/deprecate-norescan.mjs` (dry-run by default; requires `--i-confirm-coderecall-is-live`).

## Test Results

| Check | Result |
| :--- | :--- |
| Baseline Node tests (`v0.1.3`) | **93 passed** |
| Post-migration Node tests (`v0.2.0`) | **108 passed (+15 new)** |
| Python SDK tests (`unittest`) | **4 passed** |
| `pnpm format:check` | **PASS** |
| `pnpm lint` (94 source/script files) | **PASS** |
| `pnpm check:branding` | **PASS** |
| `pnpm check:licenses` | **PASS** |
| `pnpm build` (13 packages) | **PASS** |
| `pnpm typecheck` (13 packages) | **PASS** |
| `pnpm check:packages` (13 tarballs) | **PASS** |
| `pnpm check:release` | **PASS** |
| `node scripts/test-packed-install.mjs` | **PASS** |
| Published to npm | **NOT RUN (by design)** |

## Remaining Manual Actions

1. Review & merge PR for `feat/coderecall-complete-migration` after GitHub Actions CI passes.
2. Confirm whether `sdk/python/` should remain `MIT` or be relicensed to `Apache-2.0`.
3. Configure GitHub repository variables (`CODERECALL_AUTO_PUBLISH=false` initially, `CODERECALL_AUTO_FIX`, `CODERECALL_AUTO_MERGE=false`, `CODERECALL_RELEASE_CHANNEL=stable`, `CODERECALL_RELEASE_MODE=automatic`).
4. Configure npm Trusted Publishers (GitHub Actions OIDC) for each of the 13 `@coderecall/*` packages pointing to `release.yml`.
5. When ready for initial publication, set `CODERECALL_AUTO_PUBLISH=true` (or publish initial `0.2.0` once and verify with `node scripts/check-registry.mjs --require-all`).
6. Optionally run `node scripts/deprecate-norescan.mjs --i-confirm-coderecall-is-live` after verifying `@coderecall/*`.
7. Optionally rename the GitHub repository from `th3karn/NoReScan` to `th3karn/CodeRecall` once all publishing/CI references are ready.
