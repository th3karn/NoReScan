import fs from 'node:fs';
import path from 'node:path';

const write = process.argv.includes('--write');
const roots = ['scripts', 'packages'];
const exts = new Set(['.ts', '.mjs', '.js', '.json', '.yml', '.yaml']);
const issues = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.turbo') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (exts.has(path.extname(entry.name))) {
      const raw = fs.readFileSync(full, 'utf8');
      let next = raw.replace(/\r\n/g, '\n');
      if (path.extname(entry.name) === '.mjs' || path.extname(entry.name) === '.yml' || path.extname(entry.name) === '.yaml') {
        next = next.split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n');
      }
      if (next.length > 0 && !next.endsWith('\n')) next += '\n';
      if (next !== raw) {
        if (write) fs.writeFileSync(full, next, 'utf8');
        else issues.push(full);
      }
    }
  }
}

for (const r of roots) {
  if (fs.existsSync(r)) walk(r);
}

if (issues.length > 0) {
  console.error('Formatting issues found (run pnpm format to fix):\n' + issues.map((f) => '  - ' + f).join('\n'));
  process.exit(1);
}
console.log(write ? 'Formatting applied cleanly.' : 'Format check PASSED.');
