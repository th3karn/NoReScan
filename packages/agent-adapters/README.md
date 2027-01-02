# @coderecall/agent-adapters

> **Scan once. Remember everything. Code faster.**

Reversible configuration installers and validators for Google Antigravity, Cursor, Claude Code, OpenAI Codex, and VS Code.

Part of **CodeRecall** — developed and maintained by **LostGit Solutions**.

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](https://github.com/th3karn/CodeRecall/blob/main/LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.0.0-brightgreen.svg)](https://nodejs.org)
[![GitHub](https://img.shields.io/badge/repo-th3karn%2FCodeRecall-181717?logo=github)](https://github.com/th3karn/CodeRecall)

## Why This Package Is Needed

Every AI coding agent expects rules and MCP configuration in a different file and format. Manually keeping them synced is tedious and error-prone.

## Problems Solved

- One-command setup for Antigravity, Cursor, Claude Code, Codex, and VS Code
- Idempotent managed sections (`<!-- coderecall:...:START/END -->`) that never overwrite unrelated user instructions
- Cleanly validates and uninstalls generated integrations

## Installation

```bash
npm install @coderecall/agent-adapters
```

## Quick Usage

```ts
import { getAdapter } from '@coderecall/agent-adapters';

const adapter = getAdapter('cursor');
await adapter?.install(process.cwd());
```

## Privacy & Local-First Guarantee

- **100% local by default:** Repository memory lives in `.coderecall/coderecall.db` (SQLite WAL mode).
- **Zero source code upload:** Proprietary source files never leave your machine.
- **Secret exclusion:** `.env*`, `*.pem`, `*.key`, and credentials are automatically skipped.

## CodeRecall Ecosystem

| Package | Role |
| :--- | :--- |
| [`@coderecall/cli`](https://www.npmjs.com/package/@coderecall/cli) | Command-line interface (`coderecall`, `cr-memory`) |
| [`@coderecall/mcp`](https://www.npmjs.com/package/@coderecall/mcp) | MCP server for AI coding agents |
| [`@coderecall/core`](https://www.npmjs.com/package/@coderecall/core) | Central memory, sync, backup, and migration coordinator |
| [`@coderecall/database`](https://www.npmjs.com/package/@coderecall/database) | Native `node:sqlite` persistence and migrations |
| [`@coderecall/scanner`](https://www.npmjs.com/package/@coderecall/scanner) | Incremental scanner with secret/ignore filtering |
| [`@coderecall/analyzer`](https://www.npmjs.com/package/@coderecall/analyzer) | Polyglot AST structural extraction |
| [`@coderecall/fingerprint`](https://www.npmjs.com/package/@coderecall/fingerprint) | CRLF/LF-normalized SHA-256 diffing |
| [`@coderecall/dependency-graph`](https://www.npmjs.com/package/@coderecall/dependency-graph) | Module graph and blast-radius invalidation |
| [`@coderecall/context-engine`](https://www.npmjs.com/package/@coderecall/context-engine) | Task relevance ranking and token budgeting |
| [`@coderecall/ecosystems`](https://www.npmjs.com/package/@coderecall/ecosystems) | Runtime discovery and safe command runner |
| [`@coderecall/fixer`](https://www.npmjs.com/package/@coderecall/fixer) | Error parsing and Level A/B/C safe repair |
| [`@coderecall/agent-adapters`](https://www.npmjs.com/package/@coderecall/agent-adapters) | Antigravity, Cursor, Claude Code, Codex, VS Code setup |
| [`@coderecall/shared`](https://www.npmjs.com/package/@coderecall/shared) | Types, schemas, path security, and env helpers |

## Links

- Repository: https://github.com/th3karn/CodeRecall
- Issues: https://github.com/th3karn/CodeRecall/issues
- Migrating from NoReScan (`@norescan/*`): https://github.com/th3karn/CodeRecall/blob/main/docs/MIGRATION_FROM_NORESCAN.md

## License

Copyright 2026–2027 **LostGit Solutions**. Licensed under the [Apache License, Version 2.0](https://github.com/th3karn/CodeRecall/blob/main/LICENSE).
