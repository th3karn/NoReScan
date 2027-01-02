import crypto from 'node:crypto';
import { EncryptedPayload, BackupArchive, defaultLogger } from '@coderecall/shared';
import type { NoReScanCore } from './core.js';
import type { SyncPayload } from './sync.js';

export class EncryptedMemoryEngine {
  private static readonly ALGORITHM = 'aes-256-gcm';
  private static readonly IV_LENGTH = 16;
  private static readonly SALT_LENGTH = 16;
  private static readonly TAG_LENGTH = 16;

  /**
   * Derives a 256-bit key using scrypt from a passphrase and salt.
   */
  public static deriveKey(passphrase: string, salt: Buffer): Buffer {
    if (!passphrase?.trim()) throw new Error('A nonempty passphrase is required');
    return crypto.scryptSync(passphrase, salt, 32);
  }

  /**
   * Encrypts any serializable object using client-side AES-256-GCM.
   */
  public static encryptPayload<T>(data: T, keyOrPassphrase: string | Buffer): EncryptedPayload {
    const salt = crypto.randomBytes(this.SALT_LENGTH);
    const key = Buffer.isBuffer(keyOrPassphrase)
      ? keyOrPassphrase
      : this.deriveKey(keyOrPassphrase, salt);

    const iv = crypto.randomBytes(this.IV_LENGTH);
    const cipher = crypto.createCipheriv(this.ALGORITHM, key, iv, {
      authTagLength: this.TAG_LENGTH,
    });

    const plaintext = JSON.stringify(data);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      version: 1,
      algorithm: 'aes-256-gcm',
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex'),
      ciphertext: encrypted.toString('base64'),
      salt: salt.toString('hex'),
      createdAt: new Date().toISOString(),
    };
  }

  /**
   * Decrypts an AES-256-GCM payload and verifies cryptographic integrity.
   */
  public static decryptPayload<T>(payload: EncryptedPayload, keyOrPassphrase: string | Buffer): T {
    if (payload.version !== 1 || ![payload.salt, payload.iv, payload.authTag].every(s => /^[a-f0-9]{32}$/i.test(s))) {
      throw new Error('Invalid or unsupported encrypted payload');
    }
    if (payload.algorithm !== 'aes-256-gcm') {
      throw new Error(`Unsupported encryption algorithm: ${payload.algorithm}`);
    }

    const salt = Buffer.from(payload.salt, 'hex');
    const key = Buffer.isBuffer(keyOrPassphrase)
      ? keyOrPassphrase
      : this.deriveKey(keyOrPassphrase, salt);

    const iv = Buffer.from(payload.iv, 'hex');
    const authTag = Buffer.from(payload.authTag, 'hex');
    const ciphertext = Buffer.from(payload.ciphertext, 'base64');

    const decipher = crypto.createDecipheriv(this.ALGORITHM, key, iv, {
      authTagLength: this.TAG_LENGTH,
    });
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8')) as T;
  }

  /**
   * Generates a complete encrypted backup archive of the repository memory.
   */
  public static async createBackup(core: NoReScanCore, passphrase: string): Promise<BackupArchive> {
    const projectId = core.config.projectId;
    const projectName = core.config?.projectName || 'app';
    const project = core.projectRepo.getById(projectId) || {
      id: projectId,
      name: projectName,
      rootPath: core.projectRoot,
      configHash: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Fetch memory records
    const filesMap = core.fileRepo.getAllByProject(projectId);
    const files = Array.from(filesMap.values()).filter(f => f.status !== 'deleted');
    const analyses = files.map(f => core.analysisRepo.getLatestByFileId(f.id)).filter(Boolean);
    const decisions = core.decisionRepo.listByProject(projectId);
    const edges = core.depRepo.getAllEdgesByProject(projectId);

    // Payload to encrypt
    const snapshotData = {
      version: 2,
      project,
      analyses,
      files,
      decisions,
      edges,
      exportedAt: new Date().toISOString(),
    };

    const encryptedData = this.encryptPayload(snapshotData, passphrase);

    return {
      projectId: project.id,
      projectName: project.name,
      createdAt: new Date().toISOString(),
      encryptedData,
      metadata: {
        filesCount: files.length,
        decisionsCount: decisions.length,
        edgesCount: edges.length,
      },
    };
  }

  /**
   * Restores an encrypted backup archive into the local SQLite memory database.
   */
  public static async restoreBackup(
    core: NoReScanCore,
    archive: BackupArchive,
    passphrase: string
  ): Promise<{ restoredFiles: number; restoredDecisions: number }> {
    const data = this.decryptPayload<{
      version?: number;
      analyses?: any[];
      project: any;
      files: any[];
      decisions: any[];
      edges: any[];
    }>(archive.encryptedData, passphrase);

    if ((data.version !== undefined && data.version !== 2) || !data.project?.id ||
        data.project.id !== archive.projectId || !Array.isArray(data.files) ||
        !Array.isArray(data.decisions) || !Array.isArray(data.edges) ||
        (data.version === 2 && !Array.isArray(data.analyses))) throw new Error('Invalid backup schema');
    const projectId = core.config.projectId;
    const restoredFiles = data.files.filter(f => f.status !== 'deleted').length;
    const restoredDecisions = data.decisions.length;
    const validPath = (p: string) => typeof p === 'string' && !!p && !/^[A-Za-z]:|^\/|\\|\0|(?:^|\/)\.\.(?:\/|$)/.test(p);
    core.db.transaction(() => {
      const ids = new Map<string, string>();
      const paths = new Map<string, string>();
      const analyses = new Map((data.analyses ?? []).map(a => [a.fileId, a]));
      for (const f of data.files) {
        if (f.status === 'deleted') continue;
        if (!validPath(f.relativePath) || !f.id || ids.has(f.id) || paths.has(f.relativePath) ||
            !/^[a-f0-9]{64}$/i.test(f.contentHash) || !Number.isSafeInteger(f.fileSize) || f.fileSize < 0)
          throw new Error('Invalid file snapshot');
        const analysis = analyses.get(f.id);
        const valid = f.status === 'valid' && analysis?.status === 'valid' && analysis.contentHash === f.contentHash;
        const saved = core.fileRepo.upsertFile({ projectId, relativePath: f.relativePath,
          contentHash: f.contentHash, fileSize: f.fileSize, language: f.language,
          status: valid ? 'valid' : 'stale', lastScannedAt: new Date().toISOString() });
        ids.set(f.id, saved.id);
        paths.set(f.relativePath, saved.id);
        core.analysisRepo.markStaleByFileId(saved.id);
        if (valid) core.analysisRepo.saveAnalysis({ ...analysis, fileId: saved.id });
      }
      const groups = new Map<string, any[]>();
      for (const edge of data.edges) {
        if (!validPath(edge.targetPath)) throw new Error('Invalid dependency path');
        const group = groups.get(edge.sourceFileId) ?? [];
        group.push({ ...edge, targetFileId: paths.get(edge.targetPath) });
        groups.set(edge.sourceFileId, group);
      }
      for (const [oldId, newId] of ids) core.depRepo.replaceFileDependencies(projectId, newId, groups.get(oldId) ?? []);
      const key = (d: any) => JSON.stringify([d.title, d.decision, d.rationale, d.affectedFiles]);
      const known = new Set(core.decisionRepo.listByProject(projectId).map(key));
      for (const d of data.decisions) {
        if (![d.title,d.decision,d.rationale].every(v => typeof v === 'string') ||
            !Array.isArray(d.affectedFiles)) throw new Error('Invalid decision');
        if (known.has(key(d))) continue;
        core.decisionRepo.recordDecision({ projectId, title: d.title, decision: d.decision,
          rationale: d.rationale, affectedFiles: d.affectedFiles });
        known.add(key(d));
      }
    });
    core.reloadDependencyGraph();
    defaultLogger.info(`Restored ${restoredFiles} files and ${restoredDecisions} ADRs from encrypted backup.`);
    return { restoredFiles, restoredDecisions };
  }
}
