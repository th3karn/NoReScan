# Safe Automatic Repair (`coderecall fix`)

CodeRecall classifies repair proposals into three strict levels:

- **Level A (Automatically Correctable):** Deterministic formatting, lint fixes, license/metadata synchronization, unambiguous internal scope typos.
- **Level B (Review Required):** TypeScript type changes, test assertion updates, runtime logic, complex imports.
- **Level C (Never Automatically Modified):** `auth`, `crypto`, `billing`, `enterprise`, `migrations/`, `supabase/`, `.github/workflows/`, `LICENSE`, `NOTICE`, `.env*`, credentials, keys.

## Commands

```bash
coderecall fix --diagnose
coderecall fix --dry-run
coderecall fix --safe
coderecall fix --report
coderecall fix --rollback
```

Bounds enforced in `FixerEngine.applySafeFixes()`: max files per run (`10`), max changed lines (`120`), rollback snapshots written to `.coderecall/last-fix-snapshots.json`. Error text is treated as untrusted data and never executed.
