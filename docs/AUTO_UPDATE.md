# CLI Update Manager (`coderecall update`)

Checks the official npm registry for `@coderecall/cli` updates with a 4-second timeout, 24-hour local cache (`$CODERECALL_HOME/update-check.json`), and strict offline safety.

```bash
coderecall update --check
coderecall update --dry-run
coderecall update --yes
coderecall update --target-version 0.2.1 --yes
coderecall update --channel stable
```

- Never installs silently without `--yes`.
- Never uses `sudo`.
- For `npx` or project-local installs, prints the appropriate manual command instead of modifying global packages.
- Automatically suppressed in CI, `--json`, `--quiet`, `--offline`, `--no-update-check`, `--no-branding`, non-TTY stdout, and MCP stdio mode.
