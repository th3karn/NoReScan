# norescan — System Architecture & Component Specification

**Product:** norescan  
**Organization:** LostGit Solutions  
**Repository:** [https://github.com/th3karn/CodeRecall](https://github.com/th3karn/CodeRecall)  

---

## 1. System Architecture

```
                      +-----------------------------+
                      |     DEVELOPER WORKSPACE     |
                      |   (Source Files, Git Repo)  |
                      +--------------+--------------+
                                     |
                      +--------------+--------------+
                      |                             |
                      v                             v
             [ norescan CLI ]              [ CodeRecall MCP Server ]
             (norescan executable)         (stdio / HTTP transport)
                      |                             |
                      +--------------+--------------+
                                     |
                                     v
                      +-----------------------------+
                      |        norescan Core        |
                      +-----------------------------+
                      | * Scanner & Ignore Engine   |
                      | * SHA-256 Hasher & Diff     |
                      | * Multi-Language AST Parser |
                      | * Dependency Blast Radius   |
                      | * Task Context & Budgeter   |
                      | * Legacy Migration Engine   |
                      +--------------+--------------+
                                     |
                                     v
                      +-----------------------------+
                      |     Local SQLite Store      |
                      |   (.norescan/norescan.db)   |
                      +-----------------------------+
```

---

## 2. Monorepo Package Topology (`pnpm` workspaces)

All packages are strictly named using lowercase `@coderecall/<pkg>`:

- **`@coderecall/shared`:** Domain models, typed error hierarchy, path security containment, configuration schemas.
- **`@coderecall/fingerprint`:** SHA-256 content hasher, file stat extractor, rename/diff engine.
- **`@coderecall/scanner`:** Recursive directory walker, ignore rules, secret and binary exclusions.
- **`@coderecall/database`:** SQLite persistence (`node:sqlite`) in WAL mode, forward migrations, 6 typed DAOs.
- **`@coderecall/analyzer`:** AST parsers for TypeScript, JavaScript, Python, SQL, and JSON.
- **`@coderecall/dependency-graph`:** Directed graph, cycle detection, blast-radius calculation, conservative invalidator.
- **`@coderecall/context-engine`:** Task query tokenizer, multi-vector relevance scoring, token budgeter.
- **`@coderecall/core`:** Workflow coordinator (`init`, `scan`, `getStatus`, `doctor`, `clean`, `migrateLegacy`).
- **`norescan` (CLI):** Commander.js developer CLI binary.
- **`@coderecall/mcp`:** Universal Model Context Protocol (MCP) server for AI coding agents.
- **`@coderecall/agent-adapters`:** Installers for Antigravity, Cursor, Claude Code, Codex, and VS Code.
- **`skills/coderecall-memory`:** Portable Agent Skill adhering to the Open Agent Skills specification.
