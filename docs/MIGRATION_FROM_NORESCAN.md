# Migrating from NoReScan (`@norescan/*`) to CodeRecall (`@coderecall/*`)

CodeRecall (`@coderecall/*`) is the successor to NoReScan (`@norescan/*`), developed and maintained by **LostGit Solutions**.

## Package Rename Mapping

All 13 packages moved from `@norescan/*` to `@coderecall/*`:

| Legacy Package | New Package |
| :--- | :--- |
| `@norescan/cli` | `@coderecall/cli` |
| `@norescan/core` | `@coderecall/core` |
| `@norescan/mcp` | `@coderecall/mcp` |
| `@norescan/database` | `@coderecall/database` |
| `@norescan/scanner` | `@coderecall/scanner` |
| `@norescan/analyzer` | `@coderecall/analyzer` |
| `@norescan/fingerprint` | `@coderecall/fingerprint` |
| `@norescan/dependency-graph` | `@coderecall/dependency-graph` |
| `@norescan/context-engine` | `@coderecall/context-engine` |
| `@norescan/ecosystems` | `@coderecall/ecosystems` |
| `@norescan/fixer` | `@coderecall/fixer` |
| `@norescan/agent-adapters` | `@coderecall/agent-adapters` |
| `@norescan/shared` | `@coderecall/shared` |

## Safe Workspace Migration

Existing `.norescan/` and `.repomind/` directories migrate automatically and safely to `.coderecall/` (`coderecall.db`, `.coderecallignore`):

```bash
coderecall migrate --status
coderecall migrate --dry-run
coderecall migrate
```

If both legacy and `.coderecall/` directories exist, CodeRecall refuses to overwrite either and reports a conflict. To roll back:

```bash
coderecall migrate --rollback
```

## Environment Variables

`CODERECALL_*` takes precedence; legacy `NORESCAN_*` remains supported during transition:

- `NORESCAN_HOME` → `CODERECALL_HOME`
- `NORESCAN_TOKEN` → `CODERECALL_TOKEN`
- `NORESCAN_PROJECT` → `CODERECALL_PROJECT`
- `NORESCAN_BACKUP_PASSPHRASE` → `CODERECALL_BACKUP_PASSPHRASE`
- `NORESCAN_BACKUP_KEYRING` → `CODERECALL_BACKUP_KEYRING`
- `NORESCAN_SUPABASE_URL` → `CODERECALL_SUPABASE_URL`
- `NORESCAN_SUPABASE_PUBLISHABLE_KEY` → `CODERECALL_SUPABASE_PUBLISHABLE_KEY`

## Binary Compatibility

- Primary CLI: `coderecall`
- Collision-safe alias: `cr-memory`
- Legacy aliases retained: `norescan`, `no-rescan`
- MCP server binary: `coderecall-mcp` (legacy alias: `norescan-mcp`)

## Cloud Compatibility

Deployed Supabase table names, RPC functions (`norescan_register`, `norescan_revoke`, `norescan_team`), and the `norescan-billing` edge function remain unchanged for backward compatibility.
