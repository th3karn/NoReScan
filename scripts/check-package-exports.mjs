import fs from 'node:fs';
import path from 'node:path';

const errors = [];
const dirs = fs.readdirSync('packages').filter((d) => fs.statSync(path.join('packages', d)).isDirectory()).sort();

for (const dir of dirs) {
  const pkgDir = path.join('packages', dir);
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));

  const mainFile = pkg.main && path.join(pkgDir, pkg.main);
  if (!mainFile || !fs.existsSync(mainFile)) errors.push(`${pkg.name}: missing main entry ${pkg.main}`);

  const typesFile = pkg.types && path.join(pkgDir, pkg.types);
  if (!typesFile || !fs.existsSync(typesFile)) errors.push(`${pkg.name}: missing types entry ${pkg.types}`);

  const exp = pkg.exports?.['.'];
  if (!exp?.default || !fs.existsSync(path.join(pkgDir, exp.default))) {
    errors.push(`${pkg.name}: invalid exports["."].default`);
  }
  if (!exp?.types || !fs.existsSync(path.join(pkgDir, exp.types))) {
    errors.push(`${pkg.name}: invalid exports["."].types`);
  }

  for (const [binName, binTarget] of Object.entries(pkg.bin || {})) {
    const absBin = path.join(pkgDir, String(binTarget));
    if (!fs.existsSync(absBin)) errors.push(`${pkg.name}: bin "${binName}" missing target ${binTarget}`);
  }
}

if (errors.length > 0) {
  console.error('Package exports check FAILED:\n' + errors.map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log('Package exports check PASSED (all 13 packages).');
