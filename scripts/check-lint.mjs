import fs from 'node:fs';
import path from 'node:path';

const fix = process.argv.includes('--fix');
const errors = [];
const warnings = [];
let checkedFiles = 0;

const FORBIDDEN_SNIPPETS = [
  { name: 'eval() call', re: /\beval\s*\(/ },
  { name: 'new Function() call', re: /\bnew\s+Function\s*\(/ },
  { name: 'forbidden @lostgit scope', re: /@lostgit\// },
  { name: 'legacy @norescan import', re: /(?:from|import\()\s*['"]@norescan\// },
];

function scanFile(full) {
  const base = path.basename(full);
  if (base === 'check-lint.mjs' || base === 'check-branding.mjs') return;
  checkedFiles++;
  let content = fs.readFileSync(full, 'utf8');
  if (fix && !content.endsWith('\n')) {
    content += '\n';
    fs.writeFileSync(full, content, 'utf8');
  }
  for (const rule of FORBIDDEN_SNIPPETS) {
    if (rule.re.test(content)) {
      errors.push(`${full}: ${rule.name}`);
    }
  }
  if (/\/\/\s*TODO:/i.test(content)) {
    warnings.push(`${full}: contains TODO comment`);
  }
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.turbo') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (full.endsWith('.ts') || full.endsWith('.mjs')) scanFile(full);
  }
}

for (const dir of fs.readdirSync('packages')) {
  const srcDir = path.join('packages', dir, 'src');
  if (fs.existsSync(srcDir)) walk(srcDir);
}
if (fs.existsSync('scripts')) walk('scripts');

if (warnings.length > 0) {
  console.warn(`Lint warnings (${warnings.length}):\n` + warnings.map((w) => '  - ' + w).join('\n'));
}
if (errors.length > 0) {
  console.error('Lint check FAILED:\n' + errors.map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`Lint check PASSED (${checkedFiles} source & script files checked).`);
