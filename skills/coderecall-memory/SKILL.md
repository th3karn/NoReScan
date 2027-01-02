---
name: coderecall-memory
description: Persistent codebase-memory layer for AI coding agents. Uses coderecall to retrieve verified file analyses, identify modified files, track dependencies, and record technical decisions without redundant full-codebase rescans.
---

# coderecall Persistent Memory Protocol

coderecall maintains cryptographic SHA-256 fingerprints, AST analyses, module dependencies, and architectural decisions in `.coderecall/coderecall.db`.

## Before Starting Any Non-Trivial Task

1. **Verify Workspace Memory:**
   Query the CodeRecall MCP server using `get_project_status` or run:
   ```bash
   coderecall status
   ```
2. **Retrieve Task-Specific Context:**
   Call `get_task_context` with your task description or run:
   ```bash
   coderecall context "<your task description>" --budget 8000
   ```
3. **Inspect Context Freshness:**
   - Files marked `valid` have unmodified source fingerprints. You can safely trust their exports and architectural summaries without re-reading the entire file.
   - Files marked `stale` or `requiresFreshInspection: true` had their hashes or upstream dependencies changed. **You MUST read their current physical source code.**

## When Creating or Modifying Files (Fast Memory)
1. **Instant Memory Indexing:**
   Immediately after creating or editing any source file, call the MCP tool `remember_file` or run:
   ```bash
   coderecall remember <relative-file-path>
   ```
   This instantly updates SHA-256 fingerprints, AST symbols, and dependency edges in SQLite so you never need to repeatedly analyze the same file.

2. **Inspect File Structure without Re-reading:**
   Instead of using `read_file` repeatedly, query stored structure with `inspect_file_memory` or run:
   ```bash
   coderecall explain <file-path>
   ```

## Automated Error Recovery & Bug Fixing
If tests, builds, or typechecks fail:
Run the autonomous fixer to diagnose the failure blast radius and heal errors:
```bash
coderecall fix
# Or run with test command:
coderecall test --fix
```
Or call the MCP tool `diagnose_and_fix(autoFix: true)`.

## Golden Rule of Verification
> [!IMPORTANT]
> **Never assume a cached summary replaces live source inspection before writing modifications.**
> coderecall eliminates the 90% of redundant scans on unchanged files. However, before editing a specific file, you MUST always read the actual file from disk to ensure precision.

## After Completing Work

1. **Refresh Index & Blast Radius:**
   Run an incremental scan to index your changes and update the dependency graph:
   ```bash
   coderecall scan
   ```
2. **Document Architectural Decisions (ADRs):**
   If you introduced a new pattern, library, database column, or route, record it:
   ```bash
   coderecall decisions add --title "<Decision Title>" --decision "<What was decided>" --rationale "<Why>"
   ```
   Or call the MCP tool `record_decision`.
3. **Log Session Accomplishments:**
   Call `record_session` with a concise summary of touched files and fixed issues.
