import { describe, it, expect, afterEach } from 'vitest';
import { getEnv } from '../src/env.js';

describe('Environment variable compatibility', () => {
  const keys = ['CODERECALL_HOME', 'NORESCAN_HOME'];
  afterEach(() => {
    for (const k of keys) delete process.env[k];
  });

  it('prefers CODERECALL_* over legacy NORESCAN_*', () => {
    process.env.NORESCAN_HOME = '/legacy/path';
    expect(getEnv('CODERECALL_HOME', 'NORESCAN_HOME')).toBe('/legacy/path');

    process.env.CODERECALL_HOME = '/new/path';
    expect(getEnv('CODERECALL_HOME', 'NORESCAN_HOME')).toBe('/new/path');
  });
});
