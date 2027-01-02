import fs from 'node:fs/promises';
import path from 'node:path';
import { NoReScanCore } from '@coderecall/core';
import { normalizePath } from '@coderecall/shared';
import { DiagnosticError } from './error-parser.js';

export type RepairLevel = 'A' | 'B' | 'C';

export interface FixProposal {
  filePath: string;
  originalText: string;
  replacementText: string;
  reason: string;
  confidence: number;
  level?: RepairLevel;
  category?: string;
}

export interface SafeFixSnapshot {
  filePath: string;
  previousContent: string;
}

export interface SafeFixReport {
  diagnosedErrors: number;
  levelA: FixProposal[];
  levelB: FixProposal[];
  levelC: FixProposal[];
  rejectedForbidden: string[];
  appliedCount: number;
  changedLines: number;
  snapshots: SafeFixSnapshot[];
}

export interface FixResult {
  diagnosedErrors: number;
  proposals: FixProposal[];
  appliedCount: number;
  affectedBlastRadius: string[];
}

const FORBIDDEN_PATTERNS = [
  /(?:^|\/)(?:auth|crypto|billing|enterprise)\.(?:ts|js|mjs)$/i,
  /(?:^|\/)migrations?\//i,
  /(?:^|\/)supabase\//i,
  /(?:^|\/)\.github\/workflows\//i,
  /(?:^|\/)(?:LICENSE|NOTICE|THIRD_PARTY_NOTICES\.md)$/i,
  /(?:^|\/)\.env/i,
  /(?:credentials|secret|token|private|\.pem$|\.key$)/i,
];

export function isForbiddenRepairPath(filePath: string): boolean {
  const normalized = normalizePath(filePath);
  return FORBIDDEN_PATTERNS.some((re) => re.test(normalized));
}

export function classifyDiagnosticLevel(err: DiagnosticError): RepairLevel {
  if (err.filePath && isForbiddenRepairPath(err.filePath)) return 'C';
  if (err.errorType === 'import_not_found' && /@(norescan|bugbrain|code-cache)/.test(err.message)) return 'A';
  if (err.errorType === 'syntax' || err.errorType === 'type_mismatch' || err.errorType === 'test_failure' || err.errorType === 'assertion_failure') {
    return 'B';
  }
  if (err.errorType === 'runtime') return 'C';
  return 'B';
}

export class FixerEngine {
  constructor(private core: NoReScanCore) {}

  /**
   * Analyzes diagnostic errors against NoReScan memory and dependency graph,
   * producing fix proposals.
   */
  public async diagnose(errors: DiagnosticError[]): Promise<FixProposal[]> {
    const proposals: FixProposal[] = [];

    for (const err of errors) {
      if (!err.filePath) continue;

      const normalized = normalizePath(err.filePath);
      const absPath = path.isAbsolute(normalized)
        ? normalized
        : path.join(this.core.projectRoot, normalized);

      let content = '';
      try {
        content = await fs.readFile(absPath, 'utf8');
      } catch {
        continue;
      }

      // Rule 1: Typo in scope import (e.g. @norescanhared -> @norescan/shared)
      const typoMatch = content.match(/@norescan([a-z]+)/);
      if (typoMatch) {
        let pkgName = typoMatch[1];
        if (pkgName === 'hared') pkgName = 'shared';
        proposals.push({
          filePath: normalized,
          originalText: typoMatch[0],
          replacementText: `@norescan/${pkgName}`,
          reason: `Fixed missing slash in scoped import ${typoMatch[0]}`,
          confidence: 0.95,
          level: isForbiddenRepairPath(normalized) ? 'C' : 'A',
          category: 'broken-internal-import',
        });
      }

      // Rule 2: Legacy package imports (@bugbrain/* or @code-cache/*)
      const legacyScopeMatch = content.match(/@(bugbrain|code-cache)\/([a-zA-Z0-9_\-]+)/);
      if (legacyScopeMatch) {
        proposals.push({
          filePath: normalized,
          originalText: legacyScopeMatch[0],
          replacementText: `@norescan/${legacyScopeMatch[2]}`,
          reason: `Migrated legacy import ${legacyScopeMatch[0]} to @norescan/${legacyScopeMatch[2]}`,
          confidence: 0.99,
          level: isForbiddenRepairPath(normalized) ? 'C' : 'A',
          category: 'legacy-scope-import',
        });
      }

      // Rule 3: Hyphenated unquoted object keys (e.g. code- cache: -> 'code-cache':)
      const hyphenKeyMatch = content.match(/([a-zA-Z0-9]+)\s*-\s*([a-zA-Z0-9]+)\s*:\s*\{/);
      if (hyphenKeyMatch) {
        proposals.push({
          filePath: normalized,
          originalText: hyphenKeyMatch[0],
          replacementText: `'${hyphenKeyMatch[1]}-${hyphenKeyMatch[2]}': {`,
          reason: `Quoted hyphenated object key ${hyphenKeyMatch[1]}-${hyphenKeyMatch[2]}`,
          confidence: 0.90,
        });
      }

      // Rule 4: Renamed legacy client (CodeCacheClient -> NoReScanClient)
      if (content.includes('CodeCacheClient')) {
        proposals.push({
          filePath: normalized,
          originalText: 'CodeCacheClient',
          replacementText: 'NoReScanClient',
          reason: 'Updated legacy CodeCacheClient to NoReScanClient',
          confidence: 0.95,
        });
      }

      // Rule 5: Renamed legacy core class (CodeCacheCore -> NoReScanCore)
      if (content.includes('CodeCacheCore')) {
        proposals.push({
          filePath: normalized,
          originalText: 'CodeCacheCore',
          replacementText: 'NoReScanCore',
          reason: 'Updated legacy CodeCacheCore to NoReScanCore',
          confidence: 0.95,
        });
      }
    }

    // Deduplicate proposals
    const unique = new Map<string, FixProposal>();
    for (const p of proposals) {
      const key = `${p.filePath}:${p.originalText}`;
      if (!unique.has(key) || unique.get(key)!.confidence < p.confidence) {
        unique.set(key, p);
      }
    }

    return Array.from(unique.values());
  }

  /**
   * Applies the proposed fixes directly to source files on physical disk.
   */
  public async applyFixes(proposals: FixProposal[]): Promise<number> {
    let applied = 0;
    const filesToTouch = new Set<string>();

    for (const p of proposals) {
      const absPath = path.isAbsolute(p.filePath)
        ? p.filePath
        : path.join(this.core.projectRoot, p.filePath);

      try {
        const content = await fs.readFile(absPath, 'utf8');
        if (content.includes(p.originalText)) {
          const updated = content.replaceAll(p.originalText, p.replacementText);
          await fs.writeFile(absPath, updated, 'utf8');
          applied++;
          filesToTouch.add(p.filePath);
        }
      } catch {
        // Skip unwriteable files
      }
    }

    // Immediately refresh NoReScan's memory for modified files so cache is fresh
    for (const file of filesToTouch) {
      try {
        await this.core.refreshFile(file);
      } catch {
        // non-fatal
      }
    }

    return applied;
  }

  /**
   * Calculates the overall blast radius cone across all diagnosed files.
   */
  public getBlastRadius(proposals: FixProposal[]): string[] {
    const seedFiles = Array.from(new Set(proposals.map((p) => p.filePath)));
    return this.core.cartographer.calculateBlastRadius(seedFiles).blastCone;
  }

  /**
   * Applies only Level A (safe, deterministic) proposals within strict bounds,
   * rejecting any forbidden Level C paths and returning rollback snapshots.
   */
  public async applySafeFixes(
    errors: DiagnosticError[],
    options: { dryRun?: boolean; maxFiles?: number; maxChangedLines?: number } = {}
  ): Promise<SafeFixReport> {
    const maxFiles = options.maxFiles ?? 10;
    const maxChangedLines = options.maxChangedLines ?? 120;
    const proposals = await this.diagnose(errors);

    const levelA: FixProposal[] = [];
    const levelB: FixProposal[] = [];
    const levelC: FixProposal[] = [];
    const rejectedForbidden: string[] = [];

    for (const p of proposals) {
      if (isForbiddenRepairPath(p.filePath) || p.level === 'C') {
        levelC.push({ ...p, level: 'C' });
        rejectedForbidden.push(p.filePath);
      } else if ((p.level ?? 'B') === 'A') {
        levelA.push({ ...p, level: 'A' });
      } else {
        levelB.push({ ...p, level: 'B' });
      }
    }

    const snapshots: SafeFixSnapshot[] = [];
    let appliedCount = 0;
    let changedLines = 0;
    const touched = new Set<string>();

    if (!options.dryRun) {
      for (const p of levelA) {
        if (!touched.has(p.filePath) && touched.size >= maxFiles) break;
        const absPath = path.isAbsolute(p.filePath) ? p.filePath : path.join(this.core.projectRoot, p.filePath);
        try {
          const content = await fs.readFile(absPath, 'utf8');
          if (!content.includes(p.originalText)) continue;
          const updated = content.replaceAll(p.originalText, p.replacementText);
          const deltaLines = Math.abs(updated.split('\n').length - content.split('\n').length) + 1;
          if (changedLines + deltaLines > maxChangedLines) break;
          if (!touched.has(p.filePath)) {
            snapshots.push({ filePath: p.filePath, previousContent: content });
          }
          await fs.writeFile(absPath, updated, 'utf8');
          touched.add(p.filePath);
          changedLines += deltaLines;
          appliedCount++;
        } catch {
          // skip unreadable/unwritable file
        }
      }
      for (const file of touched) {
        try {
          await this.core.refreshFile(file);
        } catch {
          // non-fatal
        }
      }
    }

    return {
      diagnosedErrors: errors.length,
      levelA,
      levelB,
      levelC,
      rejectedForbidden: Array.from(new Set(rejectedForbidden)),
      appliedCount,
      changedLines,
      snapshots,
    };
  }

  /**
   * Restores files modified by applySafeFixes using captured snapshots.
   */
  public async rollbackFixes(snapshots: SafeFixSnapshot[]): Promise<number> {
    let restored = 0;
    for (const s of snapshots) {
      const absPath = path.isAbsolute(s.filePath) ? s.filePath : path.join(this.core.projectRoot, s.filePath);
      await fs.writeFile(absPath, s.previousContent, 'utf8');
      restored++;
    }
    return restored;
  }
}
