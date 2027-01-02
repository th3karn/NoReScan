# Third-Party Notices

CodeRecall (`@coderecall/*`) is developed and maintained by LostGit Solutions under the Apache License, Version 2.0.

## Runtime & Build Dependencies

All third-party dependencies retain their respective copyrights and open-source licenses:

- `@modelcontextprotocol/sdk` — MIT
- `commander` — MIT
- `ignore` — MIT
- `picocolors` — ISC
- `zod` — MIT
- `chokidar` — MIT (if present in package manifests)
- `typescript` — Apache-2.0
- `vitest` — MIT
- `turbo` — MIT / MPL-2.0 (build tool)

## Python SDK Licensing Note (Owner Review Required)

The Python SDK under `sdk/python/` currently declares `license = { text = "MIT" }` in `sdk/python/pyproject.toml`, while the TypeScript monorepo packages use `Apache-2.0`.

Per repository policy, the existing MIT license declaration on `sdk/python/` has been **preserved pending explicit owner confirmation** before any relicensing to Apache-2.0.

## Legacy Attribution

Historical releases (`<= 0.1.3`) were published under `@norescan/*` (NoReScan) by LostGit Solutions under Apache-2.0.
