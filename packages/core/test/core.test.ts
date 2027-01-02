import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NoReScanCore } from '../src/index.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

describe('NoReScanCore Integration Lifecycle', { timeout: 30000 }, () => {
  let tempDir: string;
  let core: NoReScanCore;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'norescan-core-test-'));

    // Create a mock mini-codebase
    await fs.mkdir(path.join(tempDir, 'src', 'auth'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, 'src', 'auth', 'auth.service.ts'),
      'export class AuthService { login() { return true; } }'
    );
    await fs.writeFile(
      path.join(tempDir, 'src', 'auth', 'auth.controller.ts'),
      "import { AuthService } from './auth.service.js';\nexport class AuthController { constructor(private s: AuthService) {} }"
    );
    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      '{"name": "demo-app", "version": "1.0.0"}'
    );

    core = new NoReScanCore(tempDir);
  });

  afterEach(async () => {
    core.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('initializes workspace, creates .coderecall files, and registers project', async () => {
    const config = await core.init('demo-app');

    expect(config.projectName).toBe('demo-app');
    expect(config.projectId).toBeDefined();

    const configExists = await fs.stat(path.join(tempDir, '.coderecall', 'config.json'));
    expect(configExists.isFile()).toBe(true);
    const dbExists = await fs.stat(path.join(tempDir, '.coderecall', 'coderecall.db'));
    expect(dbExists.isFile()).toBe(true);
  });

  it('scans codebase, caches analyses, and reuses unchanged files on subsequent scan', async () => {
    await core.init('demo-app');

    // Run 1: Initial Scan
    const scan1 = await core.scan();
    expect(scan1.scanned).toBe(3);
    expect(scan1.added).toBe(3);
    expect(scan1.unchanged).toBe(0);

    const status1 = core.getStatus();
    expect(status1.totalFiles).toBe(3);
    expect(status1.validAnalyses).toBe(3);

    // Run 2: Immediate subsequent scan without file edits -> 100% REUSED!
    const scan2 = await core.scan();
    expect(scan2.scanned).toBe(3);
    expect(scan2.unchanged).toBe(3);
    expect(scan2.modified).toBe(0);
    expect(scan2.added).toBe(0);
  });

  it('repairs missing analyses and reconstructs backed up edges', async () => {
    const { EncryptedMemoryEngine } = await import('../src/crypto.js');
    await core.init('demo-app');
    await core.scan();
    const archive = await EncryptedMemoryEngine.createBackup(core, 'temporary-pass');
    expect(archive.metadata.edgesCount).toBeGreaterThan(0);
    core.db.db.exec('DELETE FROM dependencies; DELETE FROM analyses;');
    await EncryptedMemoryEngine.restoreBackup(core, archive, 'temporary-pass');
    expect(core.graph.getDirectDependencies('src/auth/auth.controller.ts')).toContain('src/auth/auth.service.ts');
    core.db.db.exec('DELETE FROM analyses;');
    expect((await core.scan()).modified).toBe(3);
    expect((await core.scan({force:true})).modified).toBe(3);
  });

  it('detects single file modification and applies conservative invalidation', async () => {
    await core.init('demo-app');
    await core.scan();

    // Modify auth.service.ts by adding a new export (public interface change)
    await fs.writeFile(
      path.join(tempDir, 'src', 'auth', 'auth.service.ts'),
      'export class AuthService { login() { return true; } }\nexport const AUTH_VERSION = 2;'
    );

    // Scan again
    const scan3 = await core.scan();
    expect(scan3.modified).toBe(1);
    expect(scan3.unchanged).toBe(2); // auth.controller.ts and package.json unchanged!
    expect(scan3.invalidatedDependents).toBe(1); // auth.controller.ts marked stale!

    const status3 = core.getStatus();
    expect(status3.staleAnalyses).toBe(1);
    await core.scan();
    expect(core.getStatus().staleAnalyses).toBe(0); // auth.controller.ts is stale
  });

  it('computes diff, hot files, and blast radius accurately', async () => {
    await core.init('demo-app');
    await core.scan();

    const hotFiles = core.getHotFiles();
    expect(hotFiles.length).toBeGreaterThan(0);
    // auth.service.ts is imported by auth.controller.ts, so inDegree is at least 1
    const serviceHot = hotFiles.find((h) => h.relativePath === 'src/auth/auth.service.ts');
    expect(serviceHot?.inDegree).toBe(1);

    const blastRadius = core.getBlastRadius(['src/auth/auth.service.ts']);
    expect(blastRadius).toContain('src/auth/auth.controller.ts');

    const diff = await core.getDiff();
    expect(diff.unchanged).toBe(3);
    expect(diff.modified.length).toBe(0);
  });

  it('searches project memory and records decisions', async () => {
    await core.init('demo-app');
    await core.scan();

    const adr = core.recordDecision({
      title: 'Use JWT Tokens',
      decision: 'Implement stateless JWT authentication for API',
      rationale: 'Avoid database lookups on every request',
      affectedFiles: ['src/auth/auth.service.ts'],
    });
    expect(adr.id).toBeDefined();

    const searchResults = core.search('JWT');
    expect(searchResults.decisions.length).toBe(1);
    expect(searchResults.decisions[0].title).toBe('Use JWT Tokens');

    const symbolSearch = core.search('AuthService');
    expect(symbolSearch.symbols.length).toBeGreaterThan(0);
  });

  it('exports and backs up database cleanly', async () => {
    await core.init('demo-app');
    await core.scan();

    const memoryDump = (await core.exportMemory()) as any;
    expect(memoryDump.files.length).toBe(3);
    expect(memoryDump.version).toBe(1);

    const backupFile = await core.backupDatabase();
    const backupStat = await fs.stat(backupFile);
    expect(backupStat.isFile()).toBe(true);
  });

  it('retrieves task context directly from stored memory', async () => {
    await core.init('demo-app');
    await core.scan();

    const manifest = core.contextEngine.getContext('Refactor auth service login logic');
    expect(manifest.files.map((f) => f.relativePath)).toContain('src/auth/auth.service.ts');

    const markdown = core.contextEngine.getContextMarkdown('Refactor auth service login logic');
    expect(markdown).toContain('norescan Context Manifest');
    expect(markdown).toContain('src/auth/auth.service.ts');
  });

  it('passes system doctor diagnostics', async () => {
    await core.init('demo-app');
    const doctorResult = core.doctor();

    expect(doctorResult.healthy).toBe(true);
    expect(doctorResult.checks.every((c) => c.passed)).toBe(true);
  });

  it('detects polyglot languages, ecosystems, commands, and environment', async () => {
    // Add python and rust mock files to codebase
    await fs.writeFile(
      path.join(tempDir, 'requirements.txt'),
      'fastapi==0.110.0\nuvicorn>=0.28.0\n'
    );
    await fs.writeFile(
      path.join(tempDir, 'main.py'),
      'from fastapi import FastAPI\napp = FastAPI()\n@app.get("/")\ndef root(): return {"status": "ok"}\n'
    );
    await fs.writeFile(
      path.join(tempDir, 'Cargo.toml'),
      '[package]\nname = "cli-helper"\nversion = "0.1.0"\nedition = "2021"\n[dependencies]\nserde = "1.0"\n'
    );
    await fs.mkdir(path.join(tempDir, 'src', 'bin'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, 'src', 'bin', 'main.rs'),
      'fn main() { println!("Hello norescan"); }'
    );

    await core.init('demo-app');
    await core.scan();

    // Check languages
    const languages = await core.getLanguages();
    const langNames = languages.stats.map((l) => l.language);
    expect(langNames).toContain('typescript');
    expect(langNames).toContain('python');
    expect(langNames).toContain('rust');

    // Check ecosystems
    const ecosystems = await core.getEcosystems();
    const activeEcosystems = ecosystems.filter((e) => e.active).map((e) => e.id);
    expect(activeEcosystems).toContain('python');
    expect(activeEcosystems).toContain('cargo');

    // Check package dependencies
    const deps = await core.getPackageDependencies();
    expect(deps.some((d) => d.name === 'fastapi')).toBe(true);
    expect(deps.some((d) => d.name === 'serde')).toBe(true);

    // Check project commands
    const commands = await core.getProjectCommands();
    expect(commands.some((c) => c.rawCommand.includes('cargo build'))).toBe(true);

    // Check environment status
    const envStatus = await core.getEnvironmentStatus();
    expect(envStatus.length).toBeGreaterThan(0);
    expect(envStatus.some((r) => r.ecosystemId === 'javascript' && r.tool === 'node')).toBe(true);
  }, 15000);

  it('remembers created or edited files instantly without full re-scan', async () => {
    await core.init('demo-app');
    await core.scan();

    // Agent writes a new helper file
    const helperPath = path.join(tempDir, 'src', 'auth', 'token.helper.ts');
    await fs.writeFile(
      helperPath,
      'export function generateToken(userId: string): string { return "jwt_" + userId; }'
    );

    // Real-time memory registration
    const result = await core.rememberFile('src/auth/token.helper.ts');
    expect(result.path).toBe('src/auth/token.helper.ts');
    expect(result.cached).toBe(false);
    expect(result.symbolsCount).toBeGreaterThanOrEqual(1);

    // Check that memory contains the file immediately
    const context = core.contextEngine.getContext('token');
    expect(context.files.some((f) => f.relativePath.includes('token.helper.ts'))).toBe(true);
  });
});
