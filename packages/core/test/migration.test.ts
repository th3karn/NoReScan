import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { migrateLegacy, getMigrationStatus, rollbackMigration, NoReScanCore } from '../src/index.js';
import { NoReScanDatabase, DatabaseMigrator } from '@coderecall/database';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

describe('Legacy Migration Subsystem (.repomind / .norescan -> .coderecall)', () => {
  let tempDir: string;
  let core: NoReScanCore | undefined;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'coderecall-migration-test-'));
  });

  afterEach(async () => {
    if (core) {
      core.close();
      core = undefined;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  async function seedLegacy(dirName: string, dbName: string, ignoreName: string, projectName: string, uuid: string) {
    const legacyDir = path.join(tempDir, dirName);
    await fs.mkdir(legacyDir, { recursive: true });
    await fs.writeFile(
      path.join(legacyDir, 'config.json'),
      JSON.stringify({
        version: 1,
        projectId: uuid,
        projectName,
        maxFileSizeKb: 2048,
        ignorePatterns: [],
        contextBudgetTokens: 8000,
        conservativeInvalidation: true,
        sync: { enabled: false },
      }, null, 2),
      'utf8'
    );
    const db = new NoReScanDatabase({ filename: path.join(legacyDir, dbName) });
    new DatabaseMigrator(db).migrate();
    db.close();
    await fs.writeFile(path.join(tempDir, ignoreName), 'dist/\n*.tmp\n', 'utf8');
  }

  it('migrates legacy .repomind directory to .coderecall with SQLite-consistent backup', async () => {
    const uuid = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
    await seedLegacy('.repomind', 'memory.db', '.repomindignore', 'legacy-app', uuid);

    const result = await migrateLegacy(tempDir);
    expect(result.migrated).toBe(true);
    expect(result.backupPath).toBeDefined();
    expect(result.integrityOk).toBe(true);

    expect((await fs.stat(result.backupPath!)).isDirectory()).toBe(true);
    expect((await fs.stat(path.join(tempDir, '.coderecall', 'config.json'))).isFile()).toBe(true);
    expect((await fs.stat(path.join(tempDir, '.coderecall', 'coderecall.db'))).isFile()).toBe(true);
    expect((await fs.stat(path.join(tempDir, '.coderecallignore'))).isFile()).toBe(true);

    core = new NoReScanCore(tempDir);
    const loaded = await core.loadConfig();
    expect(loaded?.projectName).toBe('legacy-app');
    expect(loaded?.projectId).toBe(uuid);
  });

  it('migrates legacy .norescan directory to .coderecall and supports rollback', async () => {
    const uuid = 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22';
    await seedLegacy('.norescan', 'norescan.db', '.norescanignore', 'norescan-app', uuid);

    const dry = await migrateLegacy(tempDir, { dryRun: true });
    expect(dry.migrated).toBe(false);
    expect(dry.dryRun).toBe(true);
    expect(dry.integrityOk).toBe(true);

    const result = await migrateLegacy(tempDir);
    expect(result.migrated).toBe(true);
    expect(result.integrityOk).toBe(true);

    const status = await getMigrationStatus(tempDir);
    expect(status.hasCodeRecall).toBe(true);
    expect(status.integrityOk).toBe(true);
    expect(status.lastMigration?.sourceDir).toBe('.norescan');

    // Remove original .norescan so rollback restores it from backup
    await fs.rm(path.join(tempDir, '.norescan'), { recursive: true, force: true });
    const rb = await rollbackMigration(tempDir);
    expect(rb.migrated).toBe(true);
    expect((await fs.stat(path.join(tempDir, '.norescan', 'norescan.db'))).isFile()).toBe(true);
  });

  it('refuses to overwrite when both .norescan and .coderecall exist', async () => {
    await seedLegacy('.norescan', 'norescan.db', '.norescanignore', 'old', 'c1eebc99-9c0b-4ef8-bb6d-6bb9bd380a33');
    await fs.mkdir(path.join(tempDir, '.coderecall'), { recursive: true });
    await fs.writeFile(path.join(tempDir, '.coderecall', 'marker.txt'), 'keep', 'utf8');

    const result = await migrateLegacy(tempDir);
    expect(result.migrated).toBe(false);
    expect(result.conflict).toBe(true);
    expect(await fs.readFile(path.join(tempDir, '.coderecall', 'marker.txt'), 'utf8')).toBe('keep');

    const status = await getMigrationStatus(tempDir);
    expect(status.conflict).toBe(true);
  });

  it('aborts migration when source database is corrupted', async () => {
    const dir = path.join(tempDir, '.norescan');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'norescan.db'), 'not-a-valid-sqlite-database', 'utf8');
    await expect(migrateLegacy(tempDir)).rejects.toThrow(/integrity_check/);
  });

  it('prevents concurrent migrations via lock file', async () => {
    await seedLegacy('.norescan', 'norescan.db', '.norescanignore', 'locked', 'd1eebc99-9c0b-4ef8-bb6d-6bb9bd380a44');
    await fs.writeFile(path.join(tempDir, '.coderecall.migrate.lock'), '{}', 'utf8');
    await expect(migrateLegacy(tempDir)).rejects.toThrow(/lock/i);
  });
});
