# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `0.2.x` (`@coderecall/*`) | Yes |
| `0.1.3` (`@norescan/*`, legacy) | Security fixes during migration |
| `< 0.1.3` | No |

## Reporting a Vulnerability

Do **not** open a public GitHub issue for security vulnerabilities.

Please report vulnerabilities privately to **security@lostgit.com** or via GitHub Private Vulnerability Reporting on the repository (`th3karn/CodeRecall` / `th3karn/NoReScan`).

Include:
1. Affected package(s) and version(s).
2. Minimal reproduction steps.
3. Expected vs. actual security impact.

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.

## Security Guarantees

- Local-first storage: source code never leaves the developer's workstation by default.
- Secret exclusion: `.env*`, `*.pem`, `*.key`, credentials, and private keys are excluded from scanning.
- Path traversal defense: all file operations validate containment inside the repository root.
- Client-side encryption: backup archives use AES-256-GCM with `scrypt` key derivation.
- Credentials handling: passphrases and tokens are never logged or stored in repository databases.
