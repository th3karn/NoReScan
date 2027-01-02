import fs from 'node:fs';
import path from 'node:path';

const root = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const dirs = fs.readdirSync('packages').filter((d) => fs.statSync(path.join('packages', d)).isDirectory()).sort();
const errors = [];

if (dirs.length !== 13) errors.push(`Expected 13 packages, found ${dirs.length}`);
for (const dir of dirs) {
  const pkg = JSON.parse(fs.readFileSync(path.join('packages', dir, 'package.json'), 'utf8'));
  if (pkg.version !== root.version) errors.push(`${pkg.name}: version ${pkg.version} !== root ${root.version}`);
  if (pkg.private) errors.push(`${pkg.name}: must not be private`);
  if (!pkg.name.startsWith('@coderecall/')) errors.push(`${pkg.name}: must use @coderecall/ scope`);
}

if (errors.length > 0) {
  console.error('Package version check FAILED:\n' + errors.map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`Package version check PASSED (13 packages at v${root.version}).`);
