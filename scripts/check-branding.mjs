import fs from 'node:fs';
import path from 'node:path';

const errors = [];
const root = JSON.parse(fs.readFileSync('package.json', 'utf8'));

if (root.name !== 'coderecall-monorepo') {
  errors.push(`Root package.json name should be "coderecall-monorepo", got "${root.name}"`);
}
if (root.author !== 'LostGit Solutions') {
  errors.push(`Root package.json author should be "LostGit Solutions", got "${root.author}"`);
}

const packagesDir = 'packages';
const dirs = fs.readdirSync(packagesDir).filter((d) => fs.statSync(path.join(packagesDir, d)).isDirectory());
if (dirs.length !== 13) {
  errors.push(`Expected 13 packages, found ${dirs.length}`);
}

for (const dir of dirs) {
  const pkgPath = path.join(packagesDir, dir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const expectedName = `@coderecall/${dir}`;
  if (pkg.name !== expectedName) errors.push(`${pkgPath}: expected name "${expectedName}", got "${pkg.name}"`);
  if (pkg.name.includes('@lostgit')) errors.push(`${pkgPath}: forbidden @lostgit scope detected`);
  if (pkg.author !== 'LostGit Solutions') errors.push(`${pkgPath}: missing author "LostGit Solutions"`);
  if (!pkg.homepage?.includes('th3karn/CodeRecall')) errors.push(`${pkgPath}: homepage should point to th3karn/CodeRecall`);
  if (!pkg.repository?.url?.includes('th3karn/CodeRecall')) errors.push(`${pkgPath}: repository.url should point to th3karn/CodeRecall`);
  if (!pkg.bugs?.url?.includes('th3karn/CodeRecall')) errors.push(`${pkgPath}: bugs.url should point to th3karn/CodeRecall`);

  for (const depField of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const depName of Object.keys(pkg[depField] || {})) {
      if (depName.startsWith('@norescan/')) {
        errors.push(`${pkgPath}: legacy dependency "${depName}" in ${depField}`);
      }
      if (depName.startsWith('@lostgit/')) {
        errors.push(`${pkgPath}: forbidden dependency "${depName}" in ${depField}`);
      }
    }
  }
}

// Ensure no @lostgit/ or @norescan/ imports remain in packages/*/src
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.ts')) {
      const text = fs.readFileSync(full, 'utf8');
      if (/@lostgit\//.test(text)) errors.push(`${full}: forbidden @lostgit/ reference`);
      if (/(?:from|import\()\s*['"]@norescan\//.test(text)) errors.push(`${full}: legacy @norescan/ import`);
    }
  }
}
for (const dir of dirs) {
  const srcDir = path.join(packagesDir, dir, 'src');
  if (fs.existsSync(srcDir)) walk(srcDir);
}

if (errors.length > 0) {
  console.error('Branding check FAILED:\n' + errors.map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log('Branding check PASSED across root and all 13 @coderecall/* packages.');
