import fs from 'node:fs';
import path from 'node:path';

const root = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const versionArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
const targetVersion = versionArg || root.version;
const dirs = fs.readdirSync('packages').filter((d) => fs.statSync(path.join('packages', d)).isDirectory()).sort();

const results = [];
for (const dir of dirs) {
  const pkg = JSON.parse(fs.readFileSync(path.join('packages', dir, 'package.json'), 'utf8'));
  const url = `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/${encodeURIComponent(targetVersion)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (res.status === 404) {
      results.push({ name: pkg.name, version: targetVersion, published: false });
    } else if (res.ok) {
      results.push({ name: pkg.name, version: targetVersion, published: true });
    } else {
      results.push({ name: pkg.name, version: targetVersion, published: false, error: `HTTP ${res.status}` });
    }
  } catch (err) {
    results.push({ name: pkg.name, version: targetVersion, published: false, error: err.message });
  }
}

console.log(JSON.stringify(results, null, 2));
if (process.argv.includes('--require-all') && results.some((r) => !r.published)) {
  process.exit(1);
}
