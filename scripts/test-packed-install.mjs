import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const dirs = fs.readdirSync('packages').filter((d) => fs.statSync(path.join('packages', d)).isDirectory()).sort();
const packDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coderecall-pack-'));
const installDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coderecall-clean-install-'));
const sampleRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'coderecall-smoke-repo-'));

try {
  const pnpmBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const tarballs = [];
  for (const dir of dirs) {
    const pkgDir = path.join('packages', dir);
    const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    execFileSync(pnpmBin, ['pack', '--pack-destination', packDir], { cwd: pkgDir, stdio: 'pipe', shell: process.platform === 'win32' });
    tarballs.push(path.join(packDir, `${manifest.name.slice(1).replace('/', '-')}-${root.version}.tgz`));
  }

  fs.writeFileSync(path.join(installDir, 'package.json'), JSON.stringify({ name: 'coderecall-smoke', private: true }, null, 2));
  execFileSync(npmBin, ['install', '--no-audit', '--no-fund', ...tarballs], {
    cwd: installDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  fs.mkdirSync(path.join(sampleRepo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(sampleRepo, 'src', 'index.ts'), 'export function hello(name: string) { return `hi ${name}`; }\n');
  fs.writeFileSync(path.join(sampleRepo, 'package.json'), JSON.stringify({ name: 'smoke-app', version: '1.0.0' }));

  const binPath = path.join(installDir, 'node_modules', '@coderecall', 'cli', 'dist', 'bin.js');
  const runCli = (args) =>
    execFileSync(process.execPath, [binPath, '-C', sampleRepo, ...args], {
      encoding: 'utf8',
      env: { ...process.env, CODERECALL_HOME: path.join(sampleRepo, '.home'), CI: '1' },
    });

  const ver = runCli(['--version']).trim();
  if (ver !== root.version) throw new Error(`Expected --version ${root.version}, got ${ver}`);
  runCli(['--help']);
  runCli(['--json', 'init', 'smoke-app']);
  runCli(['--json', 'scan']);
  runCli(['--json', 'status']);
  runCli(['--json', 'doctor']);
  runCli(['--json', 'context', 'hello']);
  runCli(['--json', 'stats']);
  runCli(['--json', 'version']);

  console.log(`Clean packed tarball install smoke test PASSED (v${root.version}).`);
} finally {
  fs.rmSync(packDir, { recursive: true, force: true });
  fs.rmSync(installDir, { recursive: true, force: true });
  fs.rmSync(sampleRepo, { recursive: true, force: true });
}
