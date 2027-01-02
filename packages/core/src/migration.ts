import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface MigrationResult {
  migrated: boolean;
  dryRun?: boolean;
  conflict?: boolean;
  sourceDir?: string;
  targetDir?: string;
  backupPath?: string;
  integrityOk?: boolean;
  schemaVersion?: number;
  projectId?: string;
  message: string;
}

export interface MigrationStatus {
  hasCodeRecall: boolean;
  hasNoRescan: boolean;
  hasRepoMind: boolean;
  conflict: boolean;
  dbPath?: string;
  integrityOk?: boolean;
  schemaVersion?: number;
  lastMigration?: {
    sourceDir: string;
    backupPath: string;
    migratedAt: string;
  };
  backups: string[];
}

export interface MigrationOptions {
  dryRun?: boolean;
}

const LEGACY_SOURCES = [
  { dirName: '.norescan', dbName: 'norescan.db', ignoreName: '.norescanignore' },
  { dirName: '.repomind', dbName: 'memory.db', ignoreName: '.repomindignore' },
] as const;

export const CODERECALL_DIR = '.coderecall';
export const CODERECALL_DB = 'coderecall.db';
export const CODERECALL_IGNORE = '.coderecallignore';
const LOCK_FILE = '.coderecall.migrate.lock';
const MANIFEST_FILE = 'migration-manifest.json';

async function isDirectory(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function inspectSqlite(dbPath: string): { integrityOk: boolean; schemaVersion: number; projectId?: string } {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const row = db.prepare('PRAGMA integrity_check;').get() as Record<string, unknown> | undefined;
    const integrityOk = Object.values(row ?? {})[0] === 'ok';
    let schemaVersion = 0;
    try {
      const m = db.prepare('SELECT MAX(version) AS v FROM schema_migrations;').get() as { v?: number } | undefined;
      schemaVersion = Number(m?.v ?? 0);
    } catch {
      schemaVersion = 0;
    }
    let projectId: string | undefined;
    try {
      const p = db.prepare('SELECT id FROM projects LIMIT 1;').get() as { id?: string } | undefined;
      projectId = p?.id;
    } catch {
      projectId = undefined;
    }
    return { integrityOk, schemaVersion, projectId };
  } catch {
    return { integrityOk: false, schemaVersion: 0 };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors on invalid db
    }
  }
}

function sqliteConsistentCopy(srcDbPath: string, destDbPath: string): void {
  const escaped = destDbPath.replace(/'/g, "''");
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(srcDbPath);
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // may fail on read-only or non-WAL db; VACUUM INTO still produces a consistent snapshot
    }
    db.exec(`VACUUM INTO '${escaped}';`);
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

async function acquireLock(projectRoot: string): Promise<string> {
  const lockPath = path.join(projectRoot, LOCK_FILE);
  try {
    const handle = await fs.open(lockPath, 'wx');
    await handle.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), 'utf8');
    await handle.close();
    return lockPath;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`Migration lock already held at ${lockPath}. Wait for the active migration to finish or remove a stale lock.`);
    }
    throw err;
  }
}

async function releaseLock(lockPath: string): Promise<void> {
  await fs.rm(lockPath, { force: true });
}

export async function getMigrationStatus(projectRoot: string): Promise<MigrationStatus> {
  const targetDir = path.join(projectRoot, CODERECALL_DIR);
  const hasCodeRecall = await isDirectory(targetDir);
  const hasNoRescan = await isDirectory(path.join(projectRoot, '.norescan'));
  const hasRepoMind = await isDirectory(path.join(projectRoot, '.repomind'));
  const conflict = hasCodeRecall && (hasNoRescan || hasRepoMind);

  let entries: string[] = [];
  try {
    entries = await fs.readdir(projectRoot);
  } catch {
    entries = [];
  }
  const backups = entries
    .filter((name) => /^\.(?:norescan|repomind)\.backup-/.test(name))
    .sort()
    .map((name) => path.join(projectRoot, name));

  const status: MigrationStatus = {
    hasCodeRecall,
    hasNoRescan,
    hasRepoMind,
    conflict,
    backups,
  };

  const dbPath = path.join(targetDir, CODERECALL_DB);
  if (hasCodeRecall && (await exists(dbPath))) {
    const info = inspectSqlite(dbPath);
    status.dbPath = dbPath;
    status.integrityOk = info.integrityOk;
    status.schemaVersion = info.schemaVersion;
  }

  const manifestPath = path.join(targetDir, MANIFEST_FILE);
  if (await exists(manifestPath)) {
    try {
      const m = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
      if (m?.sourceDir && m?.backupPath && m?.migratedAt) {
        status.lastMigration = {
          sourceDir: m.sourceDir,
          backupPath: m.backupPath,
          migratedAt: m.migratedAt,
        };
      }
    } catch {
      // ignore corrupted manifest
    }
  }

  return status;
}

/**
 * Safely migrates legacy .norescan/ or .repomind/ workspaces to .coderecall/.
 * Creates a SQLite-consistent backup, verifies integrity, prevents concurrent
 * migrations with a lock file, and refuses to overwrite conflicting directories.
 */
export async function migrateLegacy(projectRoot: string, options: MigrationOptions = {}): Promise<MigrationResult> {
  const targetDir = path.join(projectRoot, CODERECALL_DIR);
  const targetExists = await isDirectory(targetDir);

  let detected: (typeof LEGACY_SOURCES)[number] | undefined;
  for (const candidate of LEGACY_SOURCES) {
    if (await isDirectory(path.join(projectRoot, candidate.dirName))) {
      detected = candidate;
      break;
    }
  }

  if (!detected) {
    return {
      migrated: false,
      targetDir,
      message: targetExists
        ? 'Workspace already uses .coderecall. No legacy directory detected.'
        : 'No legacy .norescan or .repomind directory detected.',
    };
  }

  const sourceDir = path.join(projectRoot, detected.dirName);
  const sourceDb = path.join(sourceDir, detected.dbName);

  // Conflict check: never overwrite either directory automatically
  if (targetExists) {
    return {
      migrated: false,
      conflict: true,
      sourceDir,
      targetDir,
      message:
        `Conflict detected: both ${detected.dirName}/ and ${CODERECALL_DIR}/ exist. ` +
        'Neither directory was modified. Inspect with "coderecall migrate --status" and ' +
        'back up or remove one directory explicitly before migrating.',
    };
  }

  if (options.dryRun) {
    const dbExists = await exists(sourceDb);
    const info = dbExists ? inspectSqlite(sourceDb) : { integrityOk: true, schemaVersion: 0 };
    return {
      migrated: false,
      dryRun: true,
      sourceDir,
      targetDir,
      integrityOk: info.integrityOk,
      schemaVersion: info.schemaVersion,
      projectId: info.projectId,
      message: `[dry-run] Would back up ${detected.dirName}/ and migrate to ${CODERECALL_DIR}/ (schema v${info.schemaVersion}, integrity=${info.integrityOk}).`,
    };
  }

  const lockPath = await acquireLock(projectRoot);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(projectRoot, `${detected.dirName}.backup-${timestamp}`);
  const stagingDir = path.join(projectRoot, `${CODERECALL_DIR}.staging-${timestamp}`);

  try {
    // 1. Validate source database before touching anything
    const hasDb = await exists(sourceDb);
    let sourceInfo: { integrityOk: boolean; schemaVersion: number; projectId?: string } = { integrityOk: true, schemaVersion: 0 };
    if (hasDb) {
      sourceInfo = inspectSqlite(sourceDb);
      if (!sourceInfo.integrityOk) {
        throw new Error(`Source database ${sourceDb} failed SQLite integrity_check. Aborting migration.`);
      }
    }

    // 2. Copy legacy directory to backup and staging
    await fs.cp(sourceDir, backupDir, { recursive: true });
    await fs.cp(sourceDir, stagingDir, { recursive: true });

    // 3. Replace raw copied DB with SQLite-consistent snapshot in both backup & staging
    if (hasDb) {
      const stagedOldDb = path.join(stagingDir, detected.dbName);
      const stagedNewDb = path.join(stagingDir, CODERECALL_DB);
      const backupDb = path.join(backupDir, detected.dbName);
      await fs.rm(stagedOldDb, { force: true });
      await fs.rm(`${stagedOldDb}-wal`, { force: true });
      await fs.rm(`${stagedOldDb}-shm`, { force: true });
      await fs.rm(backupDb, { force: true });
      await fs.rm(`${backupDb}-wal`, { force: true });
      await fs.rm(`${backupDb}-shm`, { force: true });
      sqliteConsistentCopy(sourceDb, backupDb);
      sqliteConsistentCopy(sourceDb, stagedNewDb);

      const verify = inspectSqlite(stagedNewDb);
      if (!verify.integrityOk) {
        throw new Error('Migrated database failed SQLite integrity_check; staging discarded.');
      }
      sourceInfo = verify;
    }

    // 4. Write migration manifest for rollback
    const manifest = {
      sourceDir: detected.dirName,
      targetDir: CODERECALL_DIR,
      backupPath: backupDir,
      migratedAt: new Date().toISOString(),
      schemaVersion: sourceInfo.schemaVersion,
      projectId: sourceInfo.projectId,
    };
    await fs.writeFile(path.join(stagingDir, MANIFEST_FILE), JSON.stringify(manifest, null, 2), 'utf8');

    // 5. Commit atomically into .coderecall/
    await fs.rename(stagingDir, targetDir);

    // 6. Copy ignore file if absent
    const oldIgnore = path.join(projectRoot, detected.ignoreName);
    const newIgnore = path.join(projectRoot, CODERECALL_IGNORE);
    if ((await exists(oldIgnore)) && !(await exists(newIgnore))) {
      await fs.copyFile(oldIgnore, newIgnore);
    }

    return {
      migrated: true,
      sourceDir,
      targetDir,
      backupPath: backupDir,
      integrityOk: sourceInfo.integrityOk,
      schemaVersion: sourceInfo.schemaVersion,
      projectId: sourceInfo.projectId,
      message: `Successfully migrated ${detected.dirName}/ to ${CODERECALL_DIR}/. Consistent backup saved at ${backupDir}`,
    };
  } catch (err) {
    await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  } finally {
    await releaseLock(lockPath);
  }
}

/**
 * Rolls back the most recent migration using its recorded manifest and backup.
 */
export async function rollbackMigration(projectRoot: string): Promise<MigrationResult> {
  const targetDir = path.join(projectRoot, CODERECALL_DIR);
  const manifestPath = path.join(targetDir, MANIFEST_FILE);
  if (!(await exists(manifestPath))) {
    return {
      migrated: false,
      message: 'No migration manifest found in .coderecall/; nothing to roll back.',
    };
  }

  const lockPath = await acquireLock(projectRoot);
  try {
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as {
      sourceDir: string;
      backupPath: string;
    };
    if (!(await isDirectory(manifest.backupPath))) {
      throw new Error(`Backup directory missing: ${manifest.backupPath}`);
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const archivedTarget = path.join(projectRoot, `${CODERECALL_DIR}.rolled-back-${timestamp}`);
    await fs.rename(targetDir, archivedTarget);
    const restoredPath = path.join(projectRoot, manifest.sourceDir);
    if (!(await isDirectory(restoredPath))) {
      await fs.cp(manifest.backupPath, restoredPath, { recursive: true });
    }
    return {
      migrated: true,
      sourceDir: archivedTarget,
      targetDir: restoredPath,
      backupPath: manifest.backupPath,
      message: `Rolled back ${CODERECALL_DIR}/ to ${manifest.sourceDir}/. Previous state archived at ${archivedTarget}`,
    };
  } finally {
    await releaseLock(lockPath);
  }
}
