import { execFileSync } from 'node:child_process';

/**
 * Future deprecation helper for @norescan/* packages.
 * NEVER run automatically — requires explicit human confirmation AFTER
 * @coderecall/* v0.2.0 is published and verified on npm.
 */
const PACKAGES = [
  'shared',
  'fingerprint',
  'scanner',
  'database',
  'analyzer',
  'dependency-graph',
  'ecosystems',
  'context-engine',
  'core',
  'fixer',
  'agent-adapters',
  'mcp',
  'cli',
];

const confirmed = process.argv.includes('--i-confirm-coderecall-is-live');
const dryRun = !confirmed || process.argv.includes('--dry-run');

for (const pkg of PACKAGES) {
  const oldName = `@norescan/${pkg}`;
  const newName = `@coderecall/${pkg}`;
  const message = `Renamed to ${newName}. Install ${newName} instead (maintained by LostGit Solutions).`;
  if (dryRun) {
    console.log(`[DRY-RUN] npm deprecate ${oldName}@<=0.1.3 "${message}"`);
  } else {
    execFileSync('npm', ['deprecate', `${oldName}@<=0.1.3`, message], { stdio: 'inherit' });
  }
}

if (dryRun) {
  console.log('\nDry-run only. Re-run with --i-confirm-coderecall-is-live after publishing @coderecall/*.');
}
