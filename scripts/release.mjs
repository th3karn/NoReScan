import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const root = read('package.json');
const packages = fs.readdirSync('packages').map(dir => {
  const path = 'packages/' + dir;
  return { path, manifest: read(path + '/package.json') };
});
if (packages.length !== 13 || packages.some(({manifest}) => manifest.version !== root.version || manifest.private))
  throw Error('Expected 13 public packages at the root version');
const [mode, arg] = process.argv.slice(2);
if (mode === 'check') {
  if (arg && arg !== 'v' + root.version) throw Error('Tag does not match package versions');
} else if (mode === 'bump') {
  const index = ['major','minor','patch'].indexOf(arg);
  if (index < 0) throw Error('Unknown version bump');
  const version = root.version.split('.').map((s,i) => i < index ? s : i === index ? Number(s)+1 : 0).join('.');
  for (const {path,manifest} of [...packages,{path:'.',manifest:root}]) {
    fs.writeFileSync(path + '/package.json', JSON.stringify({...manifest,version},null,2)+'\n');
  }
  fs.appendFileSync('CHANGELOG.md', '\n## v' + version + '\n\nSee the generated GitHub release notes for changes.\n');
} else if (mode === 'publish' || mode === 'pack') {
  const out = fs.mkdtempSync('/tmp/norescan-pack-');
  const pending = new Map(packages.map(p => [p.manifest.name,p]));
  const ordered = [];
  while (pending.size) {
    const next = [...pending.values()].find(p => !Object.keys(p.manifest.dependencies ?? {}).some(d => pending.has(d)));
    if (!next) throw Error('Circular workspace dependencies');
    pending.delete(next.manifest.name);
    ordered.push(next);
  }
  for (const {path,manifest} of ordered) {
    execFileSync('pnpm',['pack','--pack-destination',out],{cwd:path,stdio:'inherit'});
    const tar = out + '/' + manifest.name.slice(1).replace('/','-') + '-' + root.version + '.tgz';
    const packed = JSON.parse(execFileSync('tar',['-xOf',tar,'package/package.json'],{encoding:'utf8'}));
    if (packed.name !== manifest.name || packed.version !== root.version ||
        Object.values(packed.dependencies ?? {}).some(v => v.startsWith('workspace:'))) throw Error('Invalid tarball ' + tar);
  }
  if (mode === 'publish') {
    const failed = [];
    for (const {manifest:{name}} of ordered) {
      const url = 'https://registry.npmjs.org/' + name.replace('/','%2f') + '/' + root.version;
      async function present() {
        const response = await fetch(url,{signal:AbortSignal.timeout(15000)});
        if (response.status === 404) return false;
        if (!response.ok) throw Error('Registry returned ' + response.status);
        const metadata = await response.json();
        return metadata.version === root.version && metadata.name === name;
      }
      try {
        if (!await present()) {
          const tar = out + '/' + name.slice(1).replace('/','-') + '-' + root.version + '.tgz';
          execFileSync('npm',['publish',tar,'--access','public','--provenance'],{stdio:'inherit'});
          for (let n=0; n<6 && !await present(); n++) await sleep(5000);
          if (!await present()) throw Error('Missing published package');
        }
        console.log('Verified',name,root.version);
      } catch (err) { failed.push(name); console.error(name,err.message); }
    }
    if (failed.length) throw Error('Release incomplete: ' + failed.join(', '));
  }
} else throw Error('Unknown release operation');
