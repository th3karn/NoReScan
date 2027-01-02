# Changelog

All notable changes to CodeRecall (formerly NoReScan) by LostGit Solutions are documented here.

## [0.2.0] - 2027-01-02

### Changed
- Renamed all 13 npm packages from `@norescan/*` to `@coderecall/*` under the `coderecall` npm organization (authored and maintained by **LostGit Solutions**).
- Adopted `.coderecall/` workspace directory, `coderecall.db` SQLite database, `.coderecallignore`, and `CODERECALL_*` environment variables (retaining `NORESCAN_*` fallback).
- Updated root monorepo package name to `coderecall-monorepo` and MCP server identity to `coderecall`.
- Added official Apache License 2.0 `LICENSE`, `NOTICE`, `TRADEMARKS.md`, `SECURITY.md`, and `THIRD_PARTY_NOTICES.md` (preserving existing MIT declaration on `sdk/python/` pending owner review).

### Added
- Collision-safe binary alias `cr-memory` alongside `coderecall`, `norescan`, and `no-rescan`.
- Safe migration engine supporting `.norescan/` → `.coderecall/` and `.repomind/` → `.coderecall/` with SQLite-consistent backups, integrity checks, lock file, conflict refusal, `--dry-run`, `--status`, and `--rollback`.
- CLI commands: `migrate`, `stats`, `report`, `badge`, `benchmark`, `version`, and `update`.
- CLI update manager (`packages/cli/src/update-manager.ts`) with 24-hour cache, offline safety, semver filtering, and notification suppression.
- Level A/B/C safe repair guards and rollback snapshots in `@coderecall/fixer`.
- Validation scripts: `sync-licenses.mjs`, `check-licenses.mjs`, `check-branding.mjs`, `check-format.mjs`, `check-lint.mjs`, `check-package-versions.mjs`, `check-package-exports.mjs`, `check-package-contents.mjs`, `check-registry.mjs`, `test-packed-install.mjs`, and explicit-only `deprecate-norescan.mjs`.
- GitHub Actions: updated `ci.yml`, `release.yml` (gated by `CODERECALL_AUTO_PUBLISH`), and added `auto-fix.yml`.

## [0.1.3] - Historical (NoReScan)
- Reliability, metadata fingerprint reuse, stale snapshot recovery, persistent cloud teams, verified billing webhooks, and CI consolidation.
