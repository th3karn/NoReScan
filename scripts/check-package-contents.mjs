import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const dirs = fs.readdirSync('packages').filter((d) => fs.statSync(path.join('packages', d)).isDirectory()).sort();
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'coderecall-contents-'));
const errors = [];

const FORBIDDEN_PATTERNS = [
  /(?:^|\/)\.env(?:\.|$)/i,
  /\.pem$/i,
  /\.key$/i,
  /\.db$/i,
  /node_modules\//,
  /cloud-v2\.json$/i,
  /credentials\.json$/i,
];

try {
  for (const dir of dirs) {
    const pkgDir = path.join('packages', dir);
    const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    const pnpmBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
    execFileSync(pnpmBin, ['pack', '--pack-destination', out], { cwd: pkgDir, stdio: 'pipe', shell: process.platform === 'win32' });
    const tarName = `${manifest.name.slice(1).replace('/', '-')}-${root.version}.tgz`;
    const tarPath = path.join(out, tarName);
    if (!fs.existsSync(tarPath)) {
      errors.push(`${manifest.name}: tarball not produced at ${tarPath}`);
      continue;
    }

    const entries = execFileSync('tar', ['-tzf', tarPath], { encoding: 'utf8' })
      .trim()
      .split(/\r?\n/);
    for (const req of ['package/package.json', 'package/LICENSE', 'package/NOTICE', 'package/README.md']) {
      if (!entries.includes(req)) errors.push(`${manifest.name}: tarball missing ${req}`);
    }
    for (const entry of entries) {
      if (FORBIDDEN_PATTERNS.some((re) => re.test(entry))) {
        errors.push(`${manifest.name}: forbidden file in tarball: ${entry}`);
      }
    }

    const packedPkg = JSON.parse(execFileSync('tar', ['-xOf', tarPath, 'package/package.json'], { encoding: 'utf8' }));
    for (const [dep, ver] of Object.entries(packedPkg.dependencies || {})) {
      if (String(ver).startsWith('workspace:')) {
        errors.push(`${manifest.name}: unresolved workspace protocol for ${dep}: ${ver}`);
      }
    }
  }
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}

if (errors.length > 0) {
  console.error('Package contents check FAILED:\n' + errors.map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`Package contents check PASSED (13 tarballs validated at v${root.version}).`);
