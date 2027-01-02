# norescan — CLI Command Reference

**Executable:** `norescan`  

---

## Command Matrix

| Command | Usage | Description |
| :--- | :--- | :--- |
| `init` | `coderecall init [--path <path>] [--force] [--json]` | Initialize norescan in the repository |
| `scan` | `coderecall scan [--full] [--path <dir>] [--json]` | Incrementally scan and index files |
| `refresh` | `coderecall refresh [--force] [--file <path>]` | Re-analyze modified or stale files |
| `status` | `coderecall status [--verbose] [--json]` | Display cache freshness and stats |
| `context` | `coderecall context <query> [--budget <tokens>] [--format json\|markdown]` | Retrieve task-specific context manifest |
| `analyze` | `norescan analyze <path> [--all]` | Trigger explicit structural AST analysis |
| `explain` | `coderecall explain <path>` | Explain stored analysis, exports, dependencies |
| `diff` | `coderecall diff [--since <commit>]` | Display modified files and blast radius |
| `deps` | `coderecall deps <path> [--tree] [--circular]` | Inspect module dependency relationships |
| `search` | `coderecall search <query> [--limit <n>]` | Deterministic search across memory |
| `decisions`| `coderecall decisions [list\|add\|show\|delete]` | View or record architectural decisions (ADRs) |
| `history` | `coderecall history [--limit <n>]` | View session and task history |
| `watch` | `coderecall watch [--debounce <ms>]` | Continuously watch filesystem for changes |
| `mcp` | `coderecall mcp [start\|status]` | Launch Model Context Protocol server |
| `agent` | `coderecall agent [list\|install\|uninstall]` | Install agent configuration adapters |
| `skill` | `coderecall skill [list\|install\|validate]` | Manage and validate Agent Skills |
| `doctor` | `coderecall doctor [--fix]` | Run database and integrity diagnostics |
| `clean` | `coderecall clean [--stale\|--all\|--dry-run]` | Purge stale cache records or reset memory |
| `export` | `coderecall export [--output <file>]` | Export memory database to JSON backup |
| `import` | `coderecall import <file>` | Import memory database from JSON backup |
| `db` | `coderecall db [status\|migrate\|backup]` | Database status, migrations, and backups |
| `config` | `coderecall config [list\|get\|set\|reset]` | Read or update workspace configuration |

