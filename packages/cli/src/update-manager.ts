import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { getEnv } from '@coderecall/shared';

export interface UpdateConfig {
  enabled: boolean;
  automaticInstall: boolean;
  channel: 'stable' | 'prerelease';
  checkIntervalHours: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  installMethod: 'npm-global' | 'pnpm-global' | 'npx' | 'local' | 'unknown';
  recommendedCommand: string;
  checkedAt: string;
  cached: boolean;
  offline?: boolean;
  error?: string;
}

export const DEFAULT_UPDATE_CONFIG: UpdateConfig = {
  enabled: true,
  automaticInstall: false,
  channel: 'stable',
  checkIntervalHours: 24,
};

interface CachePayload {
  latestVersion: string;
  channel: string;
  checkedAt: string;
}

export function compareSemver(a: string, b: string): number {
  const clean = (v: string) => v.trim().replace(/^v/, '');
  const [aMain, aPre] = clean(a).split('-');
  const [bMain, bPre] = clean(b).split('-');
  const aParts = aMain.split('.').map((n) => parseInt(n, 10) || 0);
  const bParts = bMain.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (aParts[i] || 0) - (bParts[i] || 0);
    if (diff !== 0) return diff;
  }
  if (!aPre && bPre) return 1;
  if (aPre && !bPre) return -1;
  if (aPre && bPre) return aPre.localeCompare(bPre);
  return 0;
}

export function isPrerelease(version: string): boolean {
  return version.includes('-');
}

export function detectInstallMethod(argv1 = process.argv[1] || ''): UpdateCheckResult['installMethod'] {
  const p = argv1.replace(/\\/g, '/').toLowerCase();
  if (process.env.npm_execpath?.includes('npx') || p.includes('/_npx/')) return 'npx';
  if (p.includes('/pnpm/') || p.includes('/.pnpm-global/') || p.includes('pnpm/global')) return 'pnpm-global';
  if (p.includes('/node_modules/@coderecall/cli') && !p.includes('/lib/node_modules/') && !p.includes('/appdata/roaming/npm/')) {
    return 'local';
  }
  if (p.includes('/lib/node_modules/') || p.includes('/appdata/roaming/npm/')) return 'npm-global';
  return 'unknown';
}

export function getRecommendedUpdateCommand(method: UpdateCheckResult['installMethod'], version = 'latest'): string {
  const spec = `@coderecall/cli@${version}`;
  switch (method) {
    case 'npx':
      return `npx ${spec}`;
    case 'pnpm-global':
      return `pnpm add -g ${spec}`;
    case 'local':
      return `npm install --save-dev ${spec}`;
    case 'npm-global':
    default:
      return `npm install -g ${spec}`;
  }
}

export function getCacheFilePath(): string {
  const home = getEnv('CODERECALL_HOME', 'NORESCAN_HOME') || path.join(os.homedir(), '.coderecall');
  return path.join(home, 'update-check.json');
}

export function shouldSuppressNotifications(opts: {
  json?: boolean;
  quiet?: boolean;
  noUpdateCheck?: boolean;
  noBranding?: boolean;
  offline?: boolean;
  isMcp?: boolean;
}): boolean {
  if (opts.json || opts.quiet || opts.noUpdateCheck || opts.noBranding || opts.offline || opts.isMcp) return true;
  if (process.env.CI === 'true' || process.env.CI === '1') return true;
  if (!process.stdout.isTTY) return true;
  return false;
}

export async function checkForUpdates(options: {
  currentVersion: string;
  channel?: 'stable' | 'prerelease';
  timeoutMs?: number;
  offline?: boolean;
  forceRefresh?: boolean;
  cachePath?: string;
  registryUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<UpdateCheckResult> {
  const channel = options.channel ?? 'stable';
  const method = detectInstallMethod();
  const cachePath = options.cachePath ?? getCacheFilePath();
  const now = Date.now();
  const maxAgeMs = DEFAULT_UPDATE_CONFIG.checkIntervalHours * 3600 * 1000;

  if (!options.forceRefresh && fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as CachePayload;
      if (cached.channel === channel && cached.latestVersion && now - Date.parse(cached.checkedAt) < maxAgeMs) {
        const updateAvailable = compareSemver(cached.latestVersion, options.currentVersion) > 0;
        return {
          currentVersion: options.currentVersion,
          latestVersion: cached.latestVersion,
          updateAvailable,
          installMethod: method,
          recommendedCommand: getRecommendedUpdateCommand(method, cached.latestVersion),
          checkedAt: cached.checkedAt,
          cached: true,
        };
      }
    } catch {
      // ignore corrupted cache
    }
  }

  if (options.offline) {
    return {
      currentVersion: options.currentVersion,
      latestVersion: options.currentVersion,
      updateAvailable: false,
      installMethod: method,
      recommendedCommand: getRecommendedUpdateCommand(method),
      checkedAt: new Date(now).toISOString(),
      cached: false,
      offline: true,
    };
  }

  const registryUrl = options.registryUrl ?? 'https://registry.npmjs.org/@coderecall%2fcli';
  const fetchFn = options.fetchImpl ?? fetch;

  try {
    const res = await fetchFn(registryUrl, {
      signal: AbortSignal.timeout(options.timeoutMs ?? 4000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return {
        currentVersion: options.currentVersion,
        latestVersion: options.currentVersion,
        updateAvailable: false,
        installMethod: method,
        recommendedCommand: getRecommendedUpdateCommand(method),
        checkedAt: new Date(now).toISOString(),
        cached: false,
        error: `Registry returned HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      'dist-tags'?: Record<string, string>;
      versions?: Record<string, unknown>;
    };
    const tagLatest = data['dist-tags']?.latest;
    let latestVersion = typeof tagLatest === 'string' ? tagLatest : options.currentVersion;

    if (channel === 'stable' && isPrerelease(latestVersion) && data.versions) {
      const stable = Object.keys(data.versions)
        .filter((v) => !isPrerelease(v))
        .sort(compareSemver);
      latestVersion = stable.at(-1) ?? options.currentVersion;
    }

    if (channel === 'prerelease' && data.versions) {
      const all = Object.keys(data.versions).sort(compareSemver);
      latestVersion = all.at(-1) ?? latestVersion;
    }

    const checkedAt = new Date(now).toISOString();
    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true, mode: 0o700 });
      fs.writeFileSync(cachePath, JSON.stringify({ latestVersion, channel, checkedAt }, null, 2), { mode: 0o600 });
    } catch {
      // non-fatal cache write error
    }

    const updateAvailable = compareSemver(latestVersion, options.currentVersion) > 0;
    return {
      currentVersion: options.currentVersion,
      latestVersion,
      updateAvailable,
      installMethod: method,
      recommendedCommand: getRecommendedUpdateCommand(method, latestVersion),
      checkedAt,
      cached: false,
    };
  } catch (err) {
    return {
      currentVersion: options.currentVersion,
      latestVersion: options.currentVersion,
      updateAvailable: false,
      installMethod: method,
      recommendedCommand: getRecommendedUpdateCommand(method),
      checkedAt: new Date(now).toISOString(),
      cached: false,
      offline: true,
      error: (err as Error).message,
    };
  }
}

export function runPackageUpdate(
  method: UpdateCheckResult['installMethod'],
  version = 'latest',
  dryRun = false
): { executed: boolean; command: string; message: string } {
  const safeVersion = /^(latest|\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)$/.test(version) ? version : 'latest';
  const spec = `@coderecall/cli@${safeVersion}`;

  if (method === 'npx' || method === 'local') {
    const command = getRecommendedUpdateCommand(method, safeVersion);
    return {
      executed: false,
      command,
      message: `Detected ${method} execution. Run manually: ${command}`,
    };
  }

  const bin = method === 'pnpm-global' ? 'pnpm' : 'npm';
  const args = method === 'pnpm-global' ? ['add', '-g', spec] : ['install', '-g', spec];
  const command = `${bin} ${args.join(' ')}`;

  if (dryRun) {
    return {
      executed: false,
      command,
      message: `[dry-run] Would execute: ${command}`,
    };
  }

  execFileSync(bin, args, { stdio: 'inherit' });
  return {
    executed: true,
    command,
    message: `Updated @coderecall/cli to ${safeVersion} using ${bin}.`,
  };
}

export function formatUpdateNotification(result: UpdateCheckResult): string {
  return [
    'CodeRecall update available',
    `Current: ${result.currentVersion}`,
    `Latest:  ${result.latestVersion}`,
    `Run:     coderecall update`,
  ].join('\n');
}
