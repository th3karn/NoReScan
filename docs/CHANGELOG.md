# Changelog

All notable changes to norescan will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-11-14

### Added
- **Product Identity:** Transitioned to **norescan** under [https://github.com/th3karn/CodeRecall](https://github.com/th3karn/CodeRecall) (LostGit Solutions).
- **Legacy Migration Engine:** Automated non-destructive migration from legacy `.repomind/` to `.norescan/` with timestamped backups.
- **Monorepo Foundation:** Turbo + pnpm workspaces with strict TypeScript strict mode.
- **Fingerprint Engine (`@coderecall/fingerprint`):** Deterministic SHA-256 content hashing with CRLF-to-LF line ending normalization.
- **File Scanner (`@coderecall/scanner`):** Recursive file walker with `.gitignore`, `.norescanignore`, and hardcoded secret exclusions (`.env*`, `*.pem`, `*.key`).
- **Persistence Engine (`@coderecall/database`):** Native `node:sqlite` database in WAL mode with forward migration runner and typed repositories in `.norescan/norescan.db`.
- **AST Analyzer (`@coderecall/analyzer`):** Multi-language structural parsers for TypeScript, JavaScript, Python, SQL, and JSON.
- **Dependency Graph (`@coderecall/dependency-graph`):** Module dependency graph with transitive blast-radius calculation and conservative invalidation.
- **Context Engine (`@coderecall/context-engine`):** Natural-language task context ranking and token budgeting engine.
- **CLI (`norescan`):** Comprehensive developer CLI with 20+ commands (`init`, `scan`, `status`, `context`, `analyze`, `explain`, `diff`, `deps`, `search`, `decisions`, `history`, `watch`, `mcp`, `agent`, `skill`, `doctor`, `clean`, `export`, `import`, `db`, `config`).
- **MCP Server (`@coderecall/mcp`):** Model Context Protocol server exposing 14 tools and 6 resources over stdio.
- **Portable Agent Skill (`skills/coderecall-memory`):** Open Agent Skills specification standard for persistent codebase memory.
- **Universal Agent Adapters (`@coderecall/agent-adapters`):** Installers for Google Antigravity, Cursor, Claude Code, OpenAI Codex, and VS Code.

