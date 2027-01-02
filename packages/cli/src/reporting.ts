import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NoReScanCore } from '@coderecall/core';
import { NoReScanCore as CodeRecallCore } from '@coderecall/core';

export interface MeasuredReport {
  product: 'CodeRecall';
  maintainer: 'LostGit Solutions';
  version: string;
  generatedAt: string;
  measured: {
    totalFiles: number;
    validAnalyses: number;
    staleAnalyses: number;
    cacheHitRatioPercent: number;
    decisions: number;
    sessions: number;
    dependencyEdges: number;
    databaseSizeBytes: number;
    languages: Array<{ language: string; fileCount: number }>;
  };
  estimated: {
    contextTokensNote: string;
    estimatedAvoidedTokensPerQuery: number;
  };
}

export async function buildReport(core: NoReScanCore, version: string): Promise<MeasuredReport> {
  const status = core.getStatus();
  const dbPath = path.join(core.projectRoot, '.coderecall', 'coderecall.db');
  let databaseSizeBytes = 0;
  try {
    databaseSizeBytes = (await fs.stat(dbPath)).size;
  } catch {
    databaseSizeBytes = 0;
  }
  const projectId = core.config.projectId;
  const dependencyEdges = core.depRepo.getAllEdgesByProject(projectId).length;
  const langStats = await core.getLanguages();
  const languages = langStats.stats.map((s) => ({ language: s.language, fileCount: s.fileCount }));

  const cacheHitRatioPercent =
    status.totalFiles > 0 ? Number(((status.validAnalyses / status.totalFiles) * 100).toFixed(2)) : 0;

  // Conservative estimate clearly labelled as estimate (not measured model billing)
  const estimatedAvoidedTokensPerQuery = Math.max(0, status.validAnalyses - 10) * 120;

  return {
    product: 'CodeRecall',
    maintainer: 'LostGit Solutions',
    version,
    generatedAt: new Date().toISOString(),
    measured: {
      totalFiles: status.totalFiles,
      validAnalyses: status.validAnalyses,
      staleAnalyses: status.staleAnalyses,
      cacheHitRatioPercent,
      decisions: status.decisionsCount,
      sessions: status.sessionsCount,
      dependencyEdges,
      databaseSizeBytes,
      languages,
    },
    estimated: {
      contextTokensNote: 'Estimated only — assumes ~120 tokens per avoided file summary beyond a 10-file query window. Not measured against a live LLM billing baseline.',
      estimatedAvoidedTokensPerQuery,
    },
  };
}

export function formatReportMarkdown(report: MeasuredReport): string {
  const langRows =
    report.measured.languages.length > 0
      ? report.measured.languages.map((l) => `| ${l.language} | ${l.fileCount} |`).join('\n')
      : '| (none) | 0 |';

  return [
    `# CodeRecall Memory Report`,
    ``,
    `**Product:** CodeRecall v${report.version}  `,
    `**Maintained by:** LostGit Solutions  `,
    `**Generated At:** ${report.generatedAt}`,
    ``,
    `## Measured Metrics`,
    ``,
    `| Metric | Value |`,
    `| :--- | ---: |`,
    `| Total Indexed Files | ${report.measured.totalFiles} |`,
    `| Reusable Valid Analyses | ${report.measured.validAnalyses} |`,
    `| Stale Analyses | ${report.measured.staleAnalyses} |`,
    `| Analysis Reuse Ratio | ${report.measured.cacheHitRatioPercent}% |`,
    `| Dependency Edges | ${report.measured.dependencyEdges} |`,
    `| Architectural Decisions (ADRs) | ${report.measured.decisions} |`,
    `| Recorded Sessions | ${report.measured.sessions} |`,
    `| Database Size (bytes) | ${report.measured.databaseSizeBytes} |`,
    ``,
    `## Languages`,
    ``,
    `| Language | Files |`,
    `| :--- | ---: |`,
    langRows,
    ``,
    `## Estimated Metrics`,
    ``,
    `- **Estimated Context Tokens Avoided / Query:** ~${report.estimated.estimatedAvoidedTokensPerQuery} tokens`,
    `- *Note:* ${report.estimated.contextTokensNote}`,
    ``,
  ].join('\n');
}

function escapeXml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function generateBadgeSvg(label: string, value: string, color = '#0e7490'): string {
  const safeLabel = escapeXml(label);
  const safeValue = escapeXml(value);
  const labelW = Math.max(60, label.length * 7 + 16);
  const valueW = Math.max(50, value.length * 7 + 16);
  const totalW = labelW + valueW;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="20" role="img" aria-label="${safeLabel}: ${safeValue}">
  <linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
  <clipPath id="r"><rect width="${totalW}" height="20" rx="3" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelW}" height="20" fill="#1e293b"/>
    <rect x="${labelW}" width="${valueW}" height="20" fill="${color}"/>
    <rect width="${totalW}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
    <text x="${Math.round(labelW / 2)}" y="14">${safeLabel}</text>
    <text x="${Math.round(labelW + valueW / 2)}" y="14">${safeValue}</text>
  </g>
</svg>`;
}

export function formatReportSvg(report: MeasuredReport): string {
  return generateBadgeSvg('CodeRecall reuse', `${report.measured.cacheHitRatioPercent}% (${report.measured.totalFiles} files)`);
}

export type BadgeVariant = 'powered' | 'enabled' | 'maintained';

export function getBadgeSpec(variant: BadgeVariant): { label: string; value: string; color: string; markdown: string } {
  switch (variant) {
    case 'enabled':
      return {
        label: 'CodeRecall',
        value: 'enabled',
        color: '#059669',
        markdown: '[![CodeRecall Enabled](https://img.shields.io/badge/CodeRecall-enabled-059669)](https://github.com/th3karn/CodeRecall)',
      };
    case 'maintained':
      return {
        label: 'Maintained by',
        value: 'LostGit Solutions',
        color: '#334155',
        markdown: '[![Maintained by LostGit Solutions](https://img.shields.io/badge/Maintained%20by-LostGit%20Solutions-334155)](https://github.com/th3karn/CodeRecall)',
      };
    case 'powered':
    default:
      return {
        label: 'Powered by',
        value: 'CodeRecall',
        color: '#0e7490',
        markdown: '[![Powered by CodeRecall](https://img.shields.io/badge/Powered%20by-CodeRecall-0e7490)](https://github.com/th3karn/CodeRecall)',
      };
  }
}

export interface BenchmarkResult {
  fileCount: number;
  coldScanMs: number;
  warmScanMs: number;
  singleModifyMs: number;
  multiModifyMs: number;
  deleteMs: number;
  renameMs: number;
  forceVerifyMs: number;
  warmReused: number;
}

export async function runBenchmark(fileCount: number): Promise<BenchmarkResult> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `coderecall-bench-${fileCount}-`));
  const core = new CodeRecallCore(dir);
  try {
    await fs.mkdir(path.join(dir, 'src'), { recursive: true });
    const writes: Promise<void>[] = [];
    for (let i = 0; i < fileCount; i++) {
      const code = `export function fn${i}(x: number): number { return x + ${i}; }\n`;
      writes.push(fs.writeFile(path.join(dir, 'src', `file_${i}.ts`), code, 'utf8'));
    }
    await Promise.all(writes);
    await core.init(`bench-${fileCount}`);

    const cold = await core.scan();
    const warm = await core.scan();

    await fs.writeFile(path.join(dir, 'src', 'file_0.ts'), 'export function fn0(x: number): number { return x * 2; }\n', 'utf8');
    const single = await core.scan();

    const multiCount = Math.min(5, fileCount);
    for (let i = 1; i < multiCount; i++) {
      await fs.writeFile(path.join(dir, 'src', `file_${i}.ts`), `export function fn${i}(x: number): number { return x + ${i + 10}; }\n`, 'utf8');
    }
    const multi = await core.scan();

    const delTarget = path.join(dir, 'src', `file_${fileCount - 1}.ts`);
    await fs.unlink(delTarget);
    const del = await core.scan();

    let renameMs = 0;
    if (fileCount >= 3) {
      await fs.rename(path.join(dir, 'src', 'file_0.ts'), path.join(dir, 'src', 'file_0_renamed.ts'));
      renameMs = (await core.scan()).durationMs;
    }

    const forced = await core.scan({ force: true });

    return {
      fileCount,
      coldScanMs: cold.durationMs,
      warmScanMs: warm.durationMs,
      singleModifyMs: single.durationMs,
      multiModifyMs: multi.durationMs,
      deleteMs: del.durationMs,
      renameMs,
      forceVerifyMs: forced.durationMs,
      warmReused: warm.unchanged,
    };
  } finally {
    core.close();
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
