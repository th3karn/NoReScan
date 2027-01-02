# Installation & Quick Start

## Global Installation

```bash
npm install -g @coderecall/cli
```

If another tool already uses `coderecall`, invoke the collision-safe alias:

```bash
cr-memory --version
```

## Without Global Installation

```bash
npx @coderecall/cli init
npx @coderecall/cli scan
npx @coderecall/cli context "authentication flow"
```

## Programmatic Usage

```bash
npm install @coderecall/core
```

## MCP Server

```bash
npx @coderecall/mcp
```

## Common Flags

- `--json` — pure JSON stdout
- `--quiet` — suppress non-essential output
- `--verbose` — verbose logging
- `--no-color` — disable ANSI colors
- `--offline` — skip network/update checks
- `--no-update-check` — suppress update notifications
- `--no-branding` — suppress optional branding footer
