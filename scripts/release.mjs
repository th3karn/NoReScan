import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const root = read('package.json');
const packages = fs
  .readdirSync('packages')
  .filter((d) => fs.statSync(path.join('packages', d)).isDirectory())
  .sort()
  .map((dir) => {
    const pkgPath = path.join('packages', dir);
    return { path: pkgPath, manifest: read(path.join(pkgPath, 'package.json')) };
  });

if (packages.length !== 13 || packages.some(({ manifest }) => manifest.version !== root.version || manifest.private)) {
  throw new Error('Expected 13 public @coderecall/* packages at the root version');
}

export function classifyCommits(messages) {
  let bump = null;
  let breaking = false;
  for (const msg of messages) {
    const first = msg.split(/\r?\n/)[0].trim();
    if (/BREAKING[ -]CHANGE|^[a-z]+(\([^)]+\))?!:/i.test(msg)) {
      breaking = true;
      bump = 'major';
    } else if (/^feat(\([^)]+\))?:/i.test(first) && bump !== 'major') {
      bump = 'minor';
    } else if (/^(fix|perf)(\([^)]+\))?:/i.test(first) && !bump) {
      bump = 'patch';
    }
  }
  return { bump, breaking };
}

function nextVersion(current, bump) {
  const index = ['major', 'minor', 'patch'].indexOf(bump);
  if (index < 0) throw new Error(`Unknown version bump: ${bump}`);
  return current
    .split('.')
    .map((s, i) => (i < index ? s : i === index ? Number(s) + 1 : 0))
    .join('.');
}

function orderTopologically() {
  const pending = new Map(packages.map((p) => [p.manifest.name, p]));
  const ordered = [];
  while (pending.size > 0) {
    const next = [...pending.values()].find(
      (p) => !Object.keys(p.manifest.dependencies ?? {}).some((d) => pending.has(d))
    );
    if (!next) throw new Error('Circular workspace dependencies');
    pending.delete(next.manifest.name);
    ordered.push(next);
  }
  return ordered;
}

function packAndVerify(ordered) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'coderecall-pack-'));
  const pnpmBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  for (const { path: pkgPath, manifest } of ordered) {
    execFileSync(pnpmBin, ['pack', '--pack-destination', out], {
      cwd: pkgPath,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    const tar = path.join(out, `${manifest.name.slice(1).replace('/', '-')}-${root.version}.tgz`);
    const packed = JSON.parse(execFileSync('tar', ['-xOf', tar, 'package/package.json'], { encoding: 'utf8' }));
    if (
      packed.name !== manifest.name ||
      packed.version !== root.version ||
      Object.values(packed.dependencies ?? {}).some((v) => String(v).startsWith('workspace:'))
    ) {
      throw new Error(`Invalid tarball ${tar}`);
    }
  }
  return out;
}

const [mode = 'dry-run', arg] = process.argv.slice(2);

if (mode === 'check') {
  if (arg && arg !== `v${root.version}`) throw new Error(`Tag ${arg} does not match package versions v${root.version}`);
  console.log(`Release check PASSED: 13 @coderecall/* packages at v${root.version}`);
} else if (mode === 'dry-run' || mode === 'automatic') {
  let range = 'HEAD~5..HEAD';
  try {
    const lastTag = execFileSync('git', ['describe', '--tags', '--abbrev=0'], { encoding: 'utf8' }).trim();
    range = `${lastTag}..HEAD`;
  } catch {
    // fallback range
  }
  let messages = [];
  try {
    const raw = execFileSync('git', ['log', '--format=%B%x1e', range], { encoding: 'utf8' });
    messages = raw.split('\x1e').map((s) => s.trim()).filter(Boolean);
  } catch {
    messages = [];
  }
  const { bump, breaking } = classifyCommits(messages);
  const proposed = bump ? nextVersion(root.version, bump) : root.version;
  console.log(JSON.stringify({ mode, currentVersion: root.version, range, bump: bump ?? 'none', breaking, proposedVersion: proposed }, null, 2));
  if (mode === 'automatic' && bump && !breaking) {
    // Only bump automatically when explicitly invoked in release workflow with AUTO_PUBLISH=true
    if (process.env.CODERECALL_AUTO_PUBLISH === 'true') {
      for (const { path: pkgPath, manifest } of [...packages, { path: '.', manifest: root }]) {
        fs.writeFileSync(path.join(pkgPath, 'package.json'), JSON.stringify({ ...manifest, version: proposed }, null, 2) + '\n');
      }
      fs.appendFileSync('CHANGELOG.md', `\n## v${proposed}\n\nSee the generated GitHub release notes for changes.\n`);
    } else {
      console.log('Dry-run protection active (CODERECALL_AUTO_PUBLISH != true); no manifests modified.');
    }
  }
} else if (mode === 'bump') {
  const version = nextVersion(root.version, arg);
  for (const { path: pkgPath, manifest } of [...packages, { path: '.', manifest: root }]) {
    fs.writeFileSync(path.join(pkgPath, 'package.json'), JSON.stringify({ ...manifest, version }, null, 2) + '\n');
  }
  fs.appendFileSync('CHANGELOG.md', `\n## v${version}\n\nSee the generated GitHub release notes for changes.\n`);
  console.log(`Bumped all 13 packages to v${version}`);
} else if (mode === 'pack') {
  const out = packAndVerify(orderTopologically());
  console.log(`Packed & verified 13 tarballs in ${out}`);
} else if (mode === 'publish' || mode === 'retry') {
  const ordered = orderTopologically();
  const out = packAndVerify(ordered);
  const failed = [];
  for (const { manifest: { name } } of ordered) {
    const url = `https://registry.npmjs.org/${name.replace('/', '%2f')}/${root.version}`;
    async function present() {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (response.status === 404) return false;
      if (!response.ok) throw new Error(`Registry returned ${response.status}`);
      const metadata = await response.json();
      return metadata.version === root.version && metadata.name === name;
    }
    try {
      if (!(await present())) {
        const tar = path.join(out, `${name.slice(1).replace('/', '-')}-${root.version}.tgz`);
        const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
        const publishArgs = ['publish', tar, '--access', 'public'];
        if (process.env.GITHUB_ACTIONS === 'true') publishArgs.push('--provenance');
        execFileSync(npmBin, publishArgs, { stdio: 'inherit', shell: process.platform === 'win32' });
        for (let n = 0; n < 36 && !(await present()); n++) {
          if (n === 0 || (n + 1) % 3 === 0) {
            console.log(`Waiting for npm registry to process ${name}@${root.version} (${(n + 1) * 5}s)...`);
          }
          await sleep(5000);
        }
        if (!(await present())) throw new Error('Missing published package after retries');
      }
      console.log('Verified', name, root.version);
    } catch (err) {
      failed.push(name);
      console.error(name, err.message);
      // Stop dependent package publication immediately on failure
      break;
    }
  }
  fs.rmSync(out, { recursive: true, force: true });
  if (failed.length > 0) throw new Error(`Release incomplete: ${failed.join(', ')}`);
} else {
  throw new Error(`Unknown release operation: ${mode}`);
}
