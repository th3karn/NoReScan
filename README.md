# CodeRecall

**Scan once. Remember everything. Code faster.**

Persistent codebase memory for AI coding agents with incremental analysis, dependency intelligence, intelligent context retrieval, and local-first storage — developed and maintained by **LostGit Solutions**.

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.0.0-brightgreen.svg)](https://nodejs.org)
[![Powered by CodeRecall](https://img.shields.io/badge/Powered%20by-CodeRecall-0e7490)](https://github.com/th3karn/CodeRecall)

## Quick Installation

```bash
npm install -g @coderecall/cli
```

Or run directly without global installation:

```bash
npx @coderecall/cli init
npx @coderecall/cli scan
npx @coderecall/cli context "authentication flow"
```

Collision-safe executable alias (if another tool uses `coderecall`):

```bash
cr-memory --version
```

## Architecture

```mermaid
flowchart LR
  Repo["Local Repository"] --> Scanner["@coderecall/scanner"]
  Scanner --> FP["@coderecall/fingerprint (SHA-256)"]
  FP --> Analyzer["@coderecall/analyzer (AST)"]
  Analyzer --> Graph["@coderecall/dependency-graph"]
  Graph --> DB[("SQLite WAL (.coderecall/coderecall.db)")]
  DB --> Context["@coderecall/context-engine"]
  Context --> CLI["@coderecall/cli"]
  Context --> MCP["@coderecall/mcp"]
```

## Packages (`@coderecall/*`)

| Package | Purpose |
| :--- | :--- |
| `@coderecall/cli` | CLI executable (`coderecall`, `cr-memory`, legacy `norescan`) |
| `@coderecall/core` | Central coordinator, migration, auth, sync, backup, billing, teams |
| `@coderecall/mcp` | Model Context Protocol (MCP) server over stdio |
| `@coderecall/database` | Native `node:sqlite` WAL persistence and migrations |
| `@coderecall/scanner` | Incremental scanner with `.gitignore` and secret exclusions |
| `@coderecall/analyzer` | Multi-language AST analysis |
| `@coderecall/fingerprint` | Metadata reuse and deterministic SHA-256 diffing |
| `@coderecall/dependency-graph` | Module graph, cycle detection, blast-radius invalidation |
| `@coderecall/context-engine` | Relevance ranking and token-budgeted context manifests |
| `@coderecall/ecosystems` | Polyglot runtime/package-manager detection |
| `@coderecall/fixer` | Error parsing, Level A/B/C safe repair, and rollback |
| `@coderecall/agent-adapters` | Integrations for Antigravity, Cursor, Claude Code, Codex, VS Code |
| `@coderecall/shared` | Shared types, schemas, errors, path security, and env helpers |

## Common Commands

```bash
coderecall init
coderecall scan [--force]
coderecall context "<task>"
coderecall remember <filePath>
coderecall stats
coderecall report --markdown | --json | --svg
coderecall badge --variant powered|enabled|maintained --markdown|--svg
coderecall benchmark --files 100
coderecall migrate [--dry-run | --status | --rollback]
coderecall fix [--diagnose | --dry-run | --safe | --report | --rollback]
coderecall update [--check | --dry-run | --yes]
coderecall doctor
```

## MCP Server

```bash
npx @coderecall/mcp
```

## Documentation

- [Installation & Quick Start](docs/INSTALLATION.md)
- [Migration from NoReScan](docs/MIGRATION_FROM_NORESCAN.md)
- [Safe Automatic Repair](docs/AUTO_FIX.md)
- [CLI Update Manager](docs/AUTO_UPDATE.md)
- [CI/CD & npm Publishing](docs/CI_CD.md)
- [Security Policy](SECURITY.md)
- [Trademarks](TRADEMARKS.md)
- [Third-Party Notices](THIRD_PARTY_NOTICES.md)

## License

Copyright 2026–2027 **LostGit Solutions**. Licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
