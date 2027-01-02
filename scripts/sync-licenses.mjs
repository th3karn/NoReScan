import fs from 'node:fs';
import path from 'node:path';

const rootLicense = fs.readFileSync('LICENSE', 'utf8');
const rootNotice = fs.readFileSync('NOTICE', 'utf8');
const packagesDir = 'packages';

for (const dir of fs.readdirSync(packagesDir)) {
  const pkgDir = path.join(packagesDir, dir);
  if (!fs.statSync(pkgDir).isDirectory()) continue;
  const manifestPath = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(manifestPath)) continue;

  const licensePath = path.join(pkgDir, 'LICENSE');
  const noticePath = path.join(pkgDir, 'NOTICE');
  if (!fs.existsSync(licensePath) || fs.readFileSync(licensePath, 'utf8') !== rootLicense) {
    fs.writeFileSync(licensePath, rootLicense, 'utf8');
  }
  if (!fs.existsSync(noticePath) || fs.readFileSync(noticePath, 'utf8') !== rootNotice) {
    fs.writeFileSync(noticePath, rootNotice, 'utf8');
  }
}

console.log('Synchronized LICENSE and NOTICE into all workspace packages.');
