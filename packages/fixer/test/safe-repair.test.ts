import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NoReScanCore } from '@coderecall/core';
import { FixerEngine, isForbiddenRepairPath, classifyDiagnosticLevel } from '../src/fixer-engine.js';

describe('Safe Repair Guards (Level A/B/C)', () => {
  let tempDir: string;
  let core: NoReScanCore;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'coderecall-safe-fix-'));
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    core = new NoReScanCore(tempDir);
    await core.init('safe-fix-app');
  });

  afterEach(async () => {
    core.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('rejects forbidden Level C files', () => {
    expect(isForbiddenRepairPath('packages/core/src/auth.ts')).toBe(true);
    expect(isForbiddenRepairPath('packages/core/src/billing.ts')).toBe(true);
    expect(isForbiddenRepairPath('supabase/migrations/20270101000000_norescan.sql')).toBe(true);
    expect(isForbiddenRepairPath('.github/workflows/release.yml')).toBe(true);
    expect(isForbiddenRepairPath('LICENSE')).toBe(true);
    expect(isForbiddenRepairPath('src/utils/helper.ts')).toBe(false);
  });

  it('classifies diagnostic levels accurately', () => {
    expect(
      classifyDiagnosticLevel({
        filePath: 'packages/core/src/auth.ts',
        message: 'Cannot find module',
        rawText: '',
        errorType: 'import_not_found',
      })
    ).toBe('C');
    expect(
      classifyDiagnosticLevel({
        filePath: 'src/index.ts',
        message: "Cannot find module '@bugbrain/shared'",
        rawText: '',
        errorType: 'import_not_found',
      })
    ).toBe('A');
  });

  it('applies Level A fixes, refuses forbidden files, and supports rollback', async () => {
    const safeFile = path.join(tempDir, 'src', 'index.ts');
    const authFile = path.join(tempDir, 'src', 'auth.ts');
    await fs.writeFile(safeFile, "import { x } from '@bugbrain/shared';\n", 'utf8');
    await fs.writeFile(authFile, "import { x } from '@bugbrain/shared';\n", 'utf8');

    const fixer = new FixerEngine(core);
    const report = await fixer.applySafeFixes([
      { filePath: 'src/index.ts', message: 'Cannot find module', rawText: '', errorType: 'import_not_found' },
      { filePath: 'src/auth.ts', message: 'Cannot find module', rawText: '', errorType: 'import_not_found' },
    ]);

    expect(report.appliedCount).toBe(1);
    expect(report.rejectedForbidden).toContain('src/auth.ts');
    expect(await fs.readFile(safeFile, 'utf8')).toContain('@norescan/shared');
    expect(await fs.readFile(authFile, 'utf8')).toContain('@bugbrain/shared');

    const restored = await fixer.rollbackFixes(report.snapshots);
    expect(restored).toBe(1);
    expect(await fs.readFile(safeFile, 'utf8')).toContain('@bugbrain/shared');
  });
});
