import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  compareSemver,
  detectInstallMethod,
  checkForUpdates,
  shouldSuppressNotifications,
  formatUpdateNotification,
  runPackageUpdate,
} from '../src/update-manager.js';

describe('CLI Update Manager', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'coderecall-update-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('compares semantic versions accurately including prereleases', () => {
    expect(compareSemver('0.2.1', '0.2.0')).toBeGreaterThan(0);
    expect(compareSemver('0.2.0', '0.2.0')).toBe(0);
    expect(compareSemver('0.2.0-beta.1', '0.2.0')).toBeLessThan(0);
    expect(compareSemver('1.0.0', '0.9.9')).toBeGreaterThan(0);
  });

  it('detects install methods cleanly', () => {
    expect(detectInstallMethod('/Users/dev/.npm/_npx/123/node_modules/@coderecall/cli/dist/bin.js')).toBe('npx');
    expect(detectInstallMethod('/Users/dev/.pnpm-global/5/node_modules/@coderecall/cli/dist/bin.js')).toBe('pnpm-global');
    expect(detectInstallMethod('/repo/node_modules/@coderecall/cli/dist/bin.js')).toBe('local');
  });

  it('handles offline mode gracefully without throwing', async () => {
    const res = await checkForUpdates({
      currentVersion: '0.2.0',
      offline: true,
      cachePath: path.join(tempDir, 'cache.json'),
    });
    expect(res.updateAvailable).toBe(false);
    expect(res.offline).toBe(true);
  });

  it('ignores prerelease versions on stable channel and caches results', async () => {
    const cachePath = path.join(tempDir, 'cache.json');
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls++;
      return new Response(
        JSON.stringify({
          'dist-tags': { latest: '0.3.0-beta.1' },
          versions: { '0.2.0': {}, '0.2.1': {}, '0.3.0-beta.1': {} },
        }),
        { status: 200 }
      );
    };

    const res1 = await checkForUpdates({ currentVersion: '0.2.0', cachePath, fetchImpl: mockFetch });
    expect(res1.latestVersion).toBe('0.2.1');
    expect(res1.updateAvailable).toBe(true);
    expect(res1.cached).toBe(false);

    const res2 = await checkForUpdates({ currentVersion: '0.2.0', cachePath, fetchImpl: mockFetch });
    expect(res2.cached).toBe(true);
    expect(calls).toBe(1);
    expect(formatUpdateNotification(res2)).toContain('CodeRecall update available');
  });

  it('handles invalid registry responses safely', async () => {
    const res = await checkForUpdates({
      currentVersion: '0.2.0',
      cachePath: path.join(tempDir, 'err.json'),
      fetchImpl: async () => new Response('Server Error', { status: 500 }),
    });
    expect(res.updateAvailable).toBe(false);
    expect(res.error).toContain('500');
  });

  it('suppresses notifications in json/quiet/offline/no-update-check modes', () => {
    expect(shouldSuppressNotifications({ json: true })).toBe(true);
    expect(shouldSuppressNotifications({ quiet: true })).toBe(true);
    expect(shouldSuppressNotifications({ noUpdateCheck: true })).toBe(true);
    expect(shouldSuppressNotifications({ isMcp: true })).toBe(true);
  });

  it('never executes updates on dry-run or npx/local methods', () => {
    expect(runPackageUpdate('npx', '0.2.1', false).executed).toBe(false);
    expect(runPackageUpdate('local', '0.2.1', false).executed).toBe(false);
    expect(runPackageUpdate('npm-global', '0.2.1', true).executed).toBe(false);
  });
});
