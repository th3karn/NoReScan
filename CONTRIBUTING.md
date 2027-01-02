# Contributing to CodeRecall

Thank you for contributing to **CodeRecall**, developed and maintained by **LostGit Solutions**.

## Development Setup

- Node.js 22+
- pnpm 12.16.1
- Python 3.10–3.12 (for `sdk/python` tests)

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
pnpm check:branding
pnpm check:licenses
pnpm format:check
pnpm lint
```

## Guidelines

- Keep all 13 npm packages under `@coderecall/*`.
- Never weaken `assertPathContained` or `isSensitivePath`.
- Never commit credentials, tokens, `.env*`, or local SQLite databases.
- Use conventional commits (`feat:`, `fix:`, `perf:`, `docs:`, `test:`, `ci:`, `chore:`).
- Submit pull requests against `main` with passing tests.
