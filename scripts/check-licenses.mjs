import fs from 'node:fs';
import path from 'node:path';

const errors = [];
const requireFile = (p, label) => {
  if (!fs.existsSync(p)) errors.push(`Missing ${label}: ${p}`);
};

requireFile('LICENSE', 'root LICENSE');
requireFile('NOTICE', 'root NOTICE');
requireFile('TRADEMARKS.md', 'TRADEMARKS.md');
requireFile('SECURITY.md', 'SECURITY.md');
requireFile('THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md');

const rootLicense = fs.existsSync('LICENSE') ? fs.readFileSync('LICENSE', 'utf8') : '';
const rootNotice = fs.existsSync('NOTICE') ? fs.readFileSync('NOTICE', 'utf8') : '';

if (!rootLicense.includes('Apache License') || !rootLicense.includes('Version 2.0, January 2004')) {
  errors.push('Root LICENSE does not contain the official Apache License 2.0 header.');
}
if (!rootNotice.includes('LostGit Solutions') || !rootNotice.includes('CodeRecall')) {
  errors.push('Root NOTICE is missing LostGit Solutions / CodeRecall attribution.');
}

const packagesDir = 'packages';
for (const dir of fs.readdirSync(packagesDir)) {
  const pkgDir = path.join(packagesDir, dir);
  if (!fs.statSync(pkgDir).isDirectory()) continue;
  const manifestPath = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(manifestPath)) continue;

  const pkg = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (pkg.license !== 'Apache-2.0') errors.push(`${pkg.name}: expected license Apache-2.0, got ${pkg.license}`);
  if (pkg.author !== 'LostGit Solutions') errors.push(`${pkg.name}: expected author "LostGit Solutions"`);

  const files = pkg.files || [];
  for (const required of ['LICENSE', 'NOTICE']) {
    if (!files.includes(required)) errors.push(`${pkg.name}: package.json "files" missing ${required}`);
  }

  const lic = path.join(pkgDir, 'LICENSE');
  const not = path.join(pkgDir, 'NOTICE');
  if (!fs.existsSync(lic) || fs.readFileSync(lic, 'utf8') !== rootLicense) {
    errors.push(`${pkg.name}: LICENSE missing or out of sync (run node scripts/sync-licenses.mjs)`);
  }
  if (!fs.existsSync(not) || fs.readFileSync(not, 'utf8') !== rootNotice) {
    errors.push(`${pkg.name}: NOTICE missing or out of sync (run node scripts/sync-licenses.mjs)`);
  }
}

if (errors.length > 0) {
  console.error('License check FAILED:\n' + errors.map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log('License check PASSED across root and all 13 packages.');
