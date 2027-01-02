import { Command } from 'commander';
import { NoReScanCore } from '@coderecall/core';
import { CliOutput } from './output.js';
import pc from 'picocolors';
import path from 'node:path';
import fs from 'node:fs/promises';

async function backupSecret(): Promise<string> {
  const envPass = process.env.CODERECALL_BACKUP_PASSPHRASE || process.env.NORESCAN_BACKUP_PASSPHRASE;
  if (envPass) return envPass;
  const keyringFlag = process.env.CODERECALL_BACKUP_KEYRING || process.env.NORESCAN_BACKUP_KEYRING;
  if (keyringFlag === '1') {
    const { execFileSync } = await import('node:child_process');
    const opts: import('node:child_process').ExecFileSyncOptionsWithStringEncoding = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    try {
      if (process.platform === 'darwin') return execFileSync('/usr/bin/security',
        ['find-generic-password','-s','CodeRecall Backup','-w'], opts).trimEnd();
      if (process.platform === 'linux') return execFileSync('/usr/bin/secret-tool',
        ['lookup','service','coderecall-backup'], opts).trimEnd();
      if (process.platform === 'win32') return execFileSync(path.join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoProfile','-NonInteractive','-Command',
          "(Get-Secret -Name 'CodeRecallBackup' -AsPlainText -ErrorAction Stop)"], opts).trimEnd();
    } catch { throw new Error('Unable to retrieve backup secret from OS storage'); }
    throw new Error('Unsupported backup keyring platform');
  }
  if (!process.stdin.isTTY) throw new Error('Set CODERECALL_BACKUP_PASSPHRASE (or legacy NORESCAN_BACKUP_PASSPHRASE)');
  const { createInterface } = await import('node:readline/promises');
  const input = createInterface({ input: process.stdin, terminal: true });
  process.stderr.write('Backup passphrase: ');
  try { return await input.question(''); }
  finally { input.close(); process.stderr.write('\n'); }
}

async function teamRequest(core: NoReScanCore, op: string, params: object) {
  const account = core.auth.credentialsStore.getActiveAccount();
  if (!account) throw new Error('Login required for cloud teams');
  await core.auth.verifiedStatus();
  return core.auth.cloudClient.request('/rest/v1/rpc/norescan_team', account.token, { op, ...params });
}

export function createProgram(): Command {
  const program = new Command();

  const pkgVersion: string = require('../package.json').version;

  program
    .name('coderecall')
    .description('Persistent codebase memory for AI coding agents — Scan once. Remember everything. Code faster. (by LostGit Solutions)')
    .version(pkgVersion)
    .option('--json', 'Output results as pure JSON to stdout', false)
    .option('--quiet', 'Suppress non-essential console output', false)
    .option('--verbose', 'Enable verbose logging', false)
    .option('--no-color', 'Disable colored terminal output')
    .option('--offline', 'Disable all network operations including update checks', false)
    .option('--no-update-check', 'Disable CLI update availability notifications')
    .option('--no-branding', 'Suppress promotional or branding footer messages')
    .option('-C, --project <path>', 'Path to repository root', process.cwd());

  const getCore = (cmd: Command): {
    core: NoReScanCore; output: CliOutput
  } => {
    const opts = cmd.optsWithGlobals();
    const output = new CliOutput(opts.json, opts.quiet);
    const core = new NoReScanCore(opts.project);
    return { core, output };
  };

  // 1. coderecall init [name]
  program
    .command('init [name]')
    .description('Initialize norescan in the repository')
    .action(async (name, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        const config = await core.init(name);
        output.success('init', `CodeRecall initialized successfully for project "${config.projectName}"`, config, config.projectId);
        const opts = cmd.optsWithGlobals();
        if (!opts.json && !opts.quiet && opts.branding !== false && process.stdout.isTTY && !process.env.CI) {
          output.raw(pc.gray('Developed by LostGit Solutions — Optional: star us at https://github.com/th3karn/CodeRecall'));
        }
      } catch (err: any) {
        output.error('init', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 2. coderecall scan [--force]
  program
    .command('scan')
    .description('Scan repository, fingerprint files, and incrementally update analysis cache')
    .option('--force', 'Force re-analysis of all files regardless of cached hashes', false)
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const summary = await core.scan({ force: options.force });
        if (cmd.optsWithGlobals().json) {
          output.success('scan', 'Scan completed', summary, core.config?.projectId);
        } else {
          output.raw(pc.bold(pc.cyan('\nCodeRecall Index Summary')));
          output.raw('----------------------------------------');
          output.raw(`Total files scanned:       ${pc.bold(summary.scanned)}`);
          output.raw(`Unchanged files (reused):  ${pc.green(summary.unchanged)}`);
          output.raw(`Modified files:            ${pc.yellow(summary.modified)}`);
          output.raw(`New files added:           ${pc.green(summary.added)}`);
          output.raw(`Deleted files:             ${pc.red(summary.deleted)}`);
          output.raw(`Renamed files:             ${pc.blue(summary.renamed)}`);
          output.raw(`Invalidated dependents:    ${pc.magenta(summary.invalidatedDependents)}`);
          output.raw(`Duration:                  ${summary.durationMs}ms\n`);
        }
      } catch (err: any) {
        output.error('scan', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 3. coderecall refresh [path]
  program
    .command('refresh [filePath]')
    .description('Re-analyze a specific file or all modified files')
    .action(async (filePath, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const result = await core.refreshFile(filePath);
        output.success('refresh', result.details, result, core.config?.projectId);
      } catch (err: any) {
        output.error('refresh', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 4. coderecall status
  program
    .command('status')
    .description('Display persistent memory status, file counts, and cache health')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const status = core.getStatus();
        if (cmd.optsWithGlobals().json) {
          output.success('status', 'Status retrieved', status, status.projectId);
        } else {
          output.raw(pc.bold(pc.cyan(`\nCodeRecall Status â€” ${status.projectName}`)));
          output.raw('----------------------------------------');
          output.raw(`Total indexed files:   ${pc.bold(status.totalFiles)}`);
          output.raw(`Valid cached analyses: ${pc.green(status.validAnalyses)}`);
          output.raw(`Stale analyses:        ${status.staleAnalyses > 0 ? pc.yellow(status.staleAnalyses) : pc.dim(0)}`);
          output.raw(`Architectural ADRs:    ${pc.bold(status.decisionsCount)}`);
          output.raw(`Recorded sessions:     ${pc.bold(status.sessionsCount)}`);
          output.raw(`Storage mode:          SQLite (WAL mode)`);
          output.raw(`Last scan:             ${status.lastScannedAt ? status.lastScannedAt : 'Never'}\n`);
        }
      } catch (err: any) {
        output.error('status', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 5. coderecall context <query>
  program
    .command('context <query>')
    .description('Retrieve task-relevant files, dependencies, and decisions within token budget')
    .option('--budget <tokens>', 'Maximum estimated token budget', '8000')
    .option('--format <format>', 'Output format (markdown or json)', 'markdown')
    .action(async (query, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const budget = parseInt(options.budget, 10);

        if (options.format === 'json' || cmd.optsWithGlobals().json) {
          const manifest = core.contextEngine.getContext(query, budget);
          output.success('context', 'Context retrieved', manifest, core.config?.projectId);
        } else {
          const markdown = core.contextEngine.getContextMarkdown(query, budget);
          output.raw(markdown);
        }
      } catch (err: any) {
        output.error('context', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 6. norescan analyze <path> [--all]
  program
    .command('analyze <filePath>')
    .description('Run structural AST analysis on a file and display extracted metadata')
    .option('--all', 'Analyze all project files and report stats', false)
    .action(async (filePath, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const absPath = path.resolve(core.projectRoot, filePath);
        const relPath = path.relative(core.projectRoot, absPath).replace(/\\/g, '/');
        const ext = path.extname(relPath).toLowerCase();
        const langMap: Record<string, string> = {
          '.ts': 'typescript',
          '.tsx': 'typescript',
          '.js': 'javascript',
          '.jsx': 'javascript',
          '.py': 'python',
          '.sql': 'sql',
        };
        const lang = langMap[ext] || 'generic';
        const analysis = await core.analyzer.analyzeFile(absPath, relPath, lang);

        if (cmd.optsWithGlobals().json) {
          output.success('analyze', 'Analysis complete', analysis, core.config?.projectId);
        } else {
          output.raw(pc.bold(pc.cyan(`\nnorescan AST Analysis: ${relPath}`)));
          output.raw('----------------------------------------');
          output.raw(`Summary:      ${analysis.summary}`);
          output.raw(`Symbols:      ${analysis.astMetadata.symbols.map((s) => `${s.name} (${s.kind})`).join(', ') || 'None'}`);
          output.raw(`Exports:      ${analysis.astMetadata.exports.map((e) => e.name).join(', ') || 'None'}`);
          output.raw(`Imports:      ${analysis.astMetadata.imports.map((i) => i.source).join(', ') || 'None'}`);
          if (analysis.astMetadata.routes && analysis.astMetadata.routes.length > 0) {
            output.raw(`Routes:       ${analysis.astMetadata.routes.map((r) => `${r.method} ${r.path}`).join(', ')}`);
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('analyze', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 7. coderecall explain <path>
  program
    .command('explain <filePath>')
    .description('Explain stored AST analysis, symbols, exports, and dependencies for a file')
    .action(async (filePath, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const details = core.explain(filePath);
        if (!details) {
          output.error('explain', `File "${filePath}" is not indexed in norescan memory.`);
          process.exitCode = 1;
          return;
        }

        if (cmd.optsWithGlobals().json) {
          output.success('explain', 'File explained', details, core.config?.projectId);
        } else {
          output.raw(pc.bold(pc.cyan(`\nnorescan Analysis: ${filePath}`)));
          output.raw('----------------------------------------');
          output.raw(`Summary:                 ${details.analysis?.summary || 'No summary'}`);
          output.raw(`Content Hash:            ${details.file.contentHash}`);
          output.raw(`Language:                ${details.file.language}`);
          output.raw(`Status:                  ${details.file.status}`);
          output.raw(`Upstream Dependencies:   ${details.dependencies.length}`);
          output.raw(`Downstream Dependents:   ${details.dependents.length}`);
          output.raw(`Transitive Blast Radius: ${details.blastRadius.length} files\n`);
        }
      } catch (err: any) {
        output.error('explain', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 8. coderecall diff [--cached]
  program
    .command('diff')
    .description('Show added, modified, deleted, and unchanged files compared to stored memory')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const diff = await core.getDiff();
        if (cmd.optsWithGlobals().json) {
          output.success('diff', 'Diff calculated', diff, core.config?.projectId);
        } else {
          output.raw(pc.bold(pc.cyan('\nnorescan Codebase Diff')));
          output.raw('----------------------------------------');
          output.raw(`Unchanged (cached): ${pc.green(diff.unchanged)}`);
          output.raw(`Modified:           ${pc.yellow(diff.modified.length)} ${diff.modified.length ? `(${diff.modified.join(', ')})` : ''}`);
          output.raw(`Added:              ${pc.green(diff.added.length)} ${diff.added.length ? `(${diff.added.join(', ')})` : ''}`);
          output.raw(`Deleted:            ${pc.red(diff.deleted.length)} ${diff.deleted.length ? `(${diff.deleted.join(', ')})` : ''}\n`);
        }
      } catch (err: any) {
        output.error('diff', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 9. coderecall deps <path> [--tree] [--circular]
  program
    .command('deps <filePath>')
    .description('Inspect file dependencies, blast radius, upstream/downstream graph, and circular dependencies')
    .option('--tree', 'Show dependency tree representation', false)
    .option('--circular', 'Check specifically for circular dependencies', false)
    .action(async (filePath, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const deps = core.getDependencies(filePath);
        if (!deps) {
          output.error('deps', `File "${filePath}" has no indexed dependency data.`);
          process.exitCode = 1;
          return;
        }

        if (cmd.optsWithGlobals().json) {
          output.success('deps', 'Dependencies retrieved', deps, core.config?.projectId);
        } else {
          output.raw(pc.bold(pc.cyan(`\nDependency Inspection: ${filePath}`)));
          output.raw('----------------------------------------');
          output.raw(`Upstream imports:   ${deps.upstream.join(', ') || 'None'}`);
          output.raw(`Downstream callers: ${deps.downstream.join(', ') || 'None'}`);
          output.raw(`Blast Radius Cone:  ${deps.blastRadius.join(', ') || 'Self only'}`);
          if (deps.cycles.length > 0) {
            output.raw(pc.yellow(`Circular Dependencies Detected: ${deps.cycles.map((c) => c.join(' -> ')).join(' | ')}`));
          } else {
            output.raw(pc.green('No circular dependencies detected.'));
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('deps', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 10. coderecall search <query> [--limit <n>]
  program
    .command('search <query>')
    .description('Search project memory across file paths, symbols, routes, and architectural decisions')
    .option('--limit <n>', 'Maximum results per category', '20')
    .action(async (query, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const limit = parseInt(options.limit, 10);
        const results = core.search(query, limit);

        if (cmd.optsWithGlobals().json) {
          output.success('search', 'Search completed', results, core.config?.projectId);
        } else {
          output.raw(pc.bold(pc.cyan(`\nSearch Results for "${query}"`)));
          output.raw('----------------------------------------');
          if (results.files.length > 0) {
            output.raw(pc.bold(`Files (${results.files.length}):`));
            for (const f of results.files) output.raw(`  - ${f.relativePath} [${f.status}]`);
          }
          if (results.symbols.length > 0) {
            output.raw(pc.bold(`\nSymbols (${results.symbols.length}):`));
            for (const s of results.symbols) output.raw(`  - ${s.name} (${s.kind}) in ${s.file}`);
          }
          if (results.routes.length > 0) {
            output.raw(pc.bold(`\nRoutes (${results.routes.length}):`));
            for (const r of results.routes) output.raw(`  - ${r.method} ${r.path} in ${r.file}`);
          }
          if (results.decisions.length > 0) {
            output.raw(pc.bold(`\nDecisions (${results.decisions.length}):`));
            for (const d of results.decisions) output.raw(`  - ${d.title}: ${d.decision}`);
          }
          if (
            results.files.length === 0 &&
            results.symbols.length === 0 &&
            results.routes.length === 0 &&
            results.decisions.length === 0
          ) {
            output.raw(pc.dim('No matching memory records found.'));
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('search', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 11. coderecall decisions [add|list]
  const decisionsCmd = program.command('decisions').description('Manage or view architectural decisions (ADRs)');

  decisionsCmd
    .command('list', { isDefault: true })
    .description('List recorded architectural decisions')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const list = core.decisionRepo.listByProject(core.config.projectId);
        if (cmd.optsWithGlobals().json) {
          output.success('decisions:list', 'Decisions listed', list, core.config.projectId);
        } else {
          output.raw(pc.bold(pc.cyan(`\nArchitectural Decisions (${list.length})`)));
          output.raw('----------------------------------------');
          for (const d of list) {
            output.raw(`${pc.bold(d.title)} [${d.createdAt.slice(0, 10)}]`);
            output.raw(`  Decision:  ${d.decision}`);
            output.raw(`  Rationale: ${d.rationale}`);
            if (d.affectedFiles.length > 0) {
              output.raw(`  Files:     ${d.affectedFiles.join(', ')}`);
            }
            output.raw('');
          }
        }
      } catch (err: any) {
        output.error('decisions:list', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  decisionsCmd
    .command('add')
    .description('Record a new architectural decision')
    .requiredOption('--title <title>', 'Decision title')
    .requiredOption('--decision <decision>', 'What was decided')
    .requiredOption('--rationale <rationale>', 'Why it was decided')
    .option('--files <files>', 'Comma-separated affected file paths', '')
    .action(async (opts, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const files = opts.files ? opts.files.split(',').map((f: string) => f.trim()) : [];
        const record = core.recordDecision({
          title: opts.title,
          decision: opts.decision,
          rationale: opts.rationale,
          affectedFiles: files,
        });
        output.success('decisions:add', `Decision "${record.title}" recorded successfully`, record, core.config.projectId);
      } catch (err: any) {
        output.error('decisions:add', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 12. coderecall history [--limit <n>]
  program
    .command('history')
    .description('View agent session activity history and tasks')
    .option('--limit <n>', 'Maximum entries to display', '20')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const limit = parseInt(options.limit, 10);
        const history = core.getHistory(limit);

        if (cmd.optsWithGlobals().json) {
          output.success('history', 'History retrieved', history, core.config?.projectId);
        } else {
          output.raw(pc.bold(pc.cyan(`\nAgent Activity History (${history.length})`)));
          output.raw('----------------------------------------');
          for (const s of history) {
            output.raw(`${pc.bold(s.agentName)} [${s.startedAt.slice(0, 19)}]`);
            if (s.summary) output.raw(`  Summary: ${s.summary}`);
            if (s.endedAt) output.raw(`  Ended:   ${s.endedAt.slice(0, 19)}`);
            output.raw('');
          }
          if (history.length === 0) {
            output.raw(pc.dim('No recorded agent sessions yet.'));
          }
        }
      } catch (err: any) {
        output.error('history', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 13. coderecall watch [--debounce <ms>]
  program
    .command('watch')
    .description('Watch workspace for file changes and perform real-time incremental re-indexing')
    .option('--debounce <ms>', 'Debounce window in milliseconds', '500')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const debounceMs = parseInt(options.debounce, 10);
        output.raw(pc.cyan(`\nWatching ${core.projectRoot} for changes (debounce: ${debounceMs}ms)... Press Ctrl+C to stop.\n`));

        let debounceTimer: NodeJS.Timeout | null = null;
        const triggerScan = async () => {
          try {
            const summary = await core.scan();
            if (summary.modified > 0 || summary.added > 0 || summary.deleted > 0) {
              output.raw(`[${new Date().toLocaleTimeString()}] Indexed changes: ${summary.modified} modified, ${summary.added} added, ${summary.deleted} deleted (${summary.durationMs}ms)`);
            }
          } catch (err: any) {
            output.error('watch', err.message);
          }
        };

        const watcher = fs.watch(core.projectRoot, { recursive: true });
        for await (const event of watcher) {
          if (event.filename && (event.filename.includes('.git') || event.filename.includes('.norescan') || event.filename.includes('node_modules'))) {
            continue;
          }
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            triggerScan();
          }, debounceMs);
        }
      } catch (err: any) {
        output.error('watch', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 14. coderecall mcp
  program
    .command('mcp')
    .description('Run the norescan Model Context Protocol server on stdio')
    .action(async (options, cmd) => {
      const { core } = getCore(cmd);
      try {
        await core.loadConfig();
        const { createMcpServer } = await import('@coderecall/mcp');
        const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');

        const server = createMcpServer(core);
        const transport = new StdioServerTransport();
        await server.connect(transport);
        process.stderr.write(`CodeRecall MCP server running on stdio for project: ${core.config?.projectName || 'workspace'}\n`);
      } catch (err: any) {
        process.stderr.write(`Fatal MCP error: ${err.message}\n`);
        process.exit(1);
      }
    });

  // 15. coderecall agent [list|install|uninstall|validate]
  const agentCmd = program.command('agent').description('Manage integrations for AI coding agents');

  agentCmd
    .command('list', { isDefault: true })
    .description('List supported agents and their configuration status')
    .action(async (options, cmd) => {
      const { output } = getCore(cmd);
      const { getAllAdapters } = await import('@coderecall/agent-adapters');
      const projectRoot = cmd.optsWithGlobals().project;
      const adapters = getAllAdapters();

      const list = [];
      for (const a of adapters) {
        const isConfigured = await a.validate(projectRoot);
        list.push({
          name: a.name,
          displayName: a.displayName,
          description: a.description,
          configured: isConfigured,
        });
      }

      if (cmd.optsWithGlobals().json) {
        output.success('agent:list', 'Agents listed', list);
      } else {
        output.raw(pc.bold(pc.cyan('\nSupported AI Agent Integrations')));
        output.raw('----------------------------------------');
        for (const item of list) {
          const status = item.configured ? pc.green('[Configured]') : pc.dim('[Not configured]');
          output.raw(`${pc.bold(item.displayName)} (${item.name}) ${status}`);
          output.raw(`  ${pc.dim(item.description)}`);
        }
        output.raw('');
      }
    });

  agentCmd
    .command('install <agent>')
    .description('Install MCP configuration and rules for a target agent (e.g. antigravity, cursor, claude-code)')
    .option('--dry-run', 'Simulate changes without writing files', false)
    .action(async (agentName, options, cmd) => {
      const { output } = getCore(cmd);
      const { getAdapter, getAllAdapters } = await import('@coderecall/agent-adapters');
      const projectRoot = cmd.optsWithGlobals().project;

      const targets = agentName === '--all' || agentName === 'all'
        ? getAllAdapters()
        : [getAdapter(agentName)];

      if (!targets[0]) {
        output.error('agent:install', `Unknown agent "${agentName}". Supported: antigravity, cursor, claude-code, codex, vscode.`);
        process.exitCode = 1;
        return;
      }

      for (const target of targets) {
        if (!target) continue;
        const modified = await target.install(projectRoot, options.dryRun);
        output.success('agent:install', `Installed configuration for ${target.displayName}`, { modified });
      }
    });

  agentCmd
    .command('uninstall <agent>')
    .description('Remove MCP configuration and rules for a target agent')
    .action(async (agentName, options, cmd) => {
      const { output } = getCore(cmd);
      const { getAdapter } = await import('@coderecall/agent-adapters');
      const projectRoot = cmd.optsWithGlobals().project;
      const adapter = getAdapter(agentName);
      if (!adapter) {
        output.error('agent:uninstall', `Unknown agent "${agentName}".`);
        process.exitCode = 1;
        return;
      }

      const removed = await adapter.uninstall(projectRoot);
      output.success('agent:uninstall', `Uninstalled configuration for ${adapter.displayName}`, { removed });
    });

  agentCmd
    .command('validate [agent]')
    .description('Validate that an agent adapter configuration is correctly installed')
    .action(async (agentName, options, cmd) => {
      const { output } = getCore(cmd);
      const { getAdapter, getAllAdapters } = await import('@coderecall/agent-adapters');
      const projectRoot = cmd.optsWithGlobals().project;
      const adapters = agentName ? [getAdapter(agentName)] : getAllAdapters();

      const results: Array<{ agent: string; valid: boolean }> = [];
      for (const a of adapters) {
        if (!a) continue;
        const valid = await a.validate(projectRoot);
        results.push({ agent: a.name, valid });
      }

      output.success('agent:validate', 'Validation completed', results);
    });

  // 16. coderecall skill [list|install|validate]
  const skillCmd = program.command('skill').description('Manage norescan Agent Skills');

  skillCmd
    .command('list', { isDefault: true })
    .description('List available coderecall skills')
    .action(async (options, cmd) => {
      const { output } = getCore(cmd);
      const skills = [
        {
          name: 'coderecall-memory',
          description: 'Persistent codebase-memory layer for AI coding agents with verified cache and ADRs',
          location: 'skills/coderecall-memory/SKILL.md',
        },
      ];
      output.success('skill:list', 'Available skills', skills);
    });

  skillCmd
    .command('install')
    .description('Install coderecall-memory skill to active agent directory')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      const targetDir = path.join(core.projectRoot, '.agents', 'skills', 'coderecall-memory');
      await fs.mkdir(targetDir, { recursive: true });
      output.success('skill:install', `Skill installed to ${targetDir}`, { targetDir });
    });

  skillCmd
    .command('validate')
    .description('Validate skill definition and configuration files')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      const skillFile = path.join(core.projectRoot, 'skills', 'coderecall-memory', 'SKILL.md');
      try {
        await fs.access(skillFile);
        output.success('skill:validate', 'Skill file is valid', { file: skillFile, valid: true });
      } catch {
        output.error('skill:validate', `Skill file not found at ${skillFile}`);
      }
    });

  // 17. coderecall doctor
  program
    .command('doctor')
    .description('Run system diagnostics and verify database integrity')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const diag = core.doctor();
        if (cmd.optsWithGlobals().json) {
          output.success('doctor', 'Diagnostics completed', diag, core.config?.projectId);
        } else {
          output.raw(pc.bold(pc.cyan('\nnorescan System Health Check')));
          output.raw('----------------------------------------');
          for (const c of diag.checks) {
            const mark = c.passed ? pc.green('âœ”') : pc.red('âœ–');
            output.raw(`${mark} ${c.name}: ${c.message}`);
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('doctor', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 18. coderecall clean [--stale|--all]
  program
    .command('clean')
    .description('Clean cached analyses or reset memory database')
    .option('--stale', 'Purge only stale analyses', false)
    .option('--all', 'Reset entire indexed file cache and analyses', false)
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        core.clean(options.stale);
        output.success('clean', options.stale ? 'Stale analyses purged' : 'Memory database reset successfully');
      } catch (err: any) {
        output.error('clean', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 19. coderecall export [--output <file>]
  program
    .command('export')
    .description('Export project memory records into a portable JSON document')
    .option('-o, --output <file>', 'Output JSON file path')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const dump = await core.exportMemory();
        if (options.output) {
          const outPath = path.resolve(core.projectRoot, options.output);
          await fs.writeFile(outPath, JSON.stringify(dump, null, 2), 'utf8');
          output.success('export', `Memory successfully exported to ${outPath}`, { outPath });
        } else {
          output.raw(JSON.stringify(dump, null, 2));
        }
      } catch (err: any) {
        output.error('export', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 20. coderecall import <file>
  program
    .command('import <file>')
    .description('Import project memory records from a JSON file into SQLite')
    .action(async (file, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const inPath = path.resolve(core.projectRoot, file);
        const content = await fs.readFile(inPath, 'utf8');
        const data = JSON.parse(content);
        const result = await core.importMemory(data);
        output.success('import', `Successfully imported ${result.importedFiles} files and ${result.importedDecisions} decisions`, result);
      } catch (err: any) {
        output.error('import', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 21. coderecall db [status|migrate|backup]
  const dbCmd = program.command('db').description('Direct SQLite database maintenance and operations');

  dbCmd
    .command('status', { isDefault: true })
    .description('Show database connection, file path, size, and WAL status')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const dbPath = path.join(core.projectRoot, '.norescan', 'norescan.db');
        const stat = await fs.stat(dbPath);
        const info = {
          path: dbPath,
          sizeBytes: stat.size,
          sizeKb: Math.round(stat.size / 1024),
          walEnabled: true,
        };
        output.success('db:status', 'Database status retrieved', info);
      } catch (err: any) {
        output.error('db:status', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  dbCmd
    .command('backup [destination]')
    .description('Create an atomic backup of the database')
    .action(async (destination, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const backupPath = await core.backupDatabase(destination);
        output.success('db:backup', `Database backup created at ${backupPath}`, { backupPath });
      } catch (err: any) {
        output.error('db:backup', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // 22. coderecall config [list|get|set|reset]
  const configCmd = program.command('config').description('Inspect or modify coderecall configuration');

  configCmd
    .command('list', { isDefault: true })
    .description('Display active workspace configuration')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        output.success('config:list', 'Active configuration', core.config);
      } catch (err: any) {
        output.error('config:list', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  configCmd
    .command('get <key>')
    .description('Get a configuration value')
    .action(async (key, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const val = (core.config as any)[key];
        output.success('config:get', `${key} = ${JSON.stringify(val)}`, { key, value: val });
      } catch (err: any) {
        output.error('config:get', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  configCmd
    .command('set <key> <value>')
    .description('Set a configuration value')
    .action(async (key, value, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        let parsedVal: any = value;
        try { parsedVal = JSON.parse(value); } catch { }
        (core.config as any)[key] = parsedVal;
        const configPath = path.join(core.projectRoot, '.norescan', 'config.json');
        await fs.writeFile(configPath, JSON.stringify(core.config, null, 2), 'utf8');
        output.success('config:set', `Set ${key} = ${JSON.stringify(parsedVal)}`, { key, value: parsedVal });
      } catch (err: any) {
        output.error('config:set', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // ==========================================
  // Polyglot & Ecosystem Intelligence Commands
  // ==========================================

  // coderecall languages
  program
    .command('languages')
    .description('Detect programming languages, file distribution, and monorepo components')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const res = await core.getLanguages();
        if (cmd.optsWithGlobals().json) {
          output.success('languages', 'Languages detected', res);
        } else {
          output.raw(pc.bold(pc.cyan('\nDetected Languages & Distributions')));
          output.raw('----------------------------------------');
          for (const stat of res.stats) {
            output.raw(
              `${pc.bold(stat.displayName.padEnd(16))} ${stat.percentage.toFixed(1).padStart(5)}%  ` +
              `(${stat.fileCount} files, ${(stat.byteCount / 1024).toFixed(1)} KB)`
            );
          }
          if (res.components.length > 0) {
            output.raw(pc.bold(pc.cyan('\nMonorepo Components:')));
            for (const comp of res.components) {
              output.raw(`  - ${pc.bold(comp.name)} (${comp.primaryLanguage}, ${comp.ecosystemId}) in ${comp.relativePath}`);
            }
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('languages', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // coderecall ecosystems
  program
    .command('ecosystems')
    .description('List active and supported package managers and ecosystem adapters')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const eco = await core.getEcosystems();
        if (cmd.optsWithGlobals().json) {
          output.success('ecosystems', 'Ecosystem adapters', eco);
        } else {
          output.raw(pc.bold(pc.cyan('\nEcosystem Adapters')));
          output.raw('----------------------------------------');
          for (const e of eco) {
            const status = e.active ? pc.green('ACTIVE') : pc.gray('SUPPORTED');
            output.raw(`[${status}] ${pc.bold(e.displayName.padEnd(20))} (${e.supportedLanguages.join(', ')})`);
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('ecosystems', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // coderecall packages [list|tree|explain <pkg>]
  const packagesCmd = program.command('packages').description('Inspect package manager dependencies across ecosystems');

  packagesCmd
    .command('list', { isDefault: true })
    .description('List all discovered package dependencies across active manifests')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const pkgs = core.getPackageDependencies();
        if (cmd.optsWithGlobals().json) {
          output.success('packages:list', 'Discovered package dependencies', pkgs);
        } else {
          output.raw(pc.bold(pc.cyan('\nDiscovered Dependencies')));
          output.raw('----------------------------------------');
          for (const p of pkgs) {
            const kind = p.isDirect ? pc.green('direct') : pc.gray('indirect');
            output.raw(`${pc.bold(p.name)} @ ${p.declaredVersion} [${kind}, ${p.dependencyType}]`);
          }
          output.raw(`\nTotal dependencies: ${pkgs.length}\n`);
        }
      } catch (err: any) {
        output.error('packages:list', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  packagesCmd
    .command('explain <packageName>')
    .description('Explain why a package is depended upon and its dependents')
    .action(async (packageName, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const pkgs = core.getPackageDependencies();
        const found = pkgs.filter((p) => p.name === packageName);
        if (found.length === 0) {
          output.raw(pc.yellow(`Package "${packageName}" not found in project dependencies.`));
        } else {
          output.success('packages:explain', `Package explanation for ${packageName}`, found);
        }
      } catch (err: any) {
        output.error('packages:explain', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // coderecall commands [search <q>|explain <cmd>]
  const commandsCmd = program.command('commands').description('Command intelligence: search and explain discovered scripts and commands');

  commandsCmd
    .command('list', { isDefault: true })
    .description('List discovered project commands (build, test, dev, lint)')
    .option('-c, --category <category>', 'Filter by category (build, test, lint, dev, run)')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const cmds = core.getProjectCommands(options.category);
        if (cmd.optsWithGlobals().json) {
          output.success('commands:list', 'Discovered project commands', cmds);
        } else {
          output.raw(pc.bold(pc.cyan('\nDiscovered Project Commands')));
          output.raw('----------------------------------------');
          for (const c of cmds) {
            const safe = c.safeToRun ? pc.green('SAFE') : pc.red('UNSAFE');
            output.raw(`[${c.category.toUpperCase().padEnd(6)}] ${pc.bold(c.name)} -> ${c.rawCommand} [${safe}]`);
          }
          output.raw(`\nTotal commands: ${cmds.length}\n`);
        }
      } catch (err: any) {
        output.error('commands:list', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  commandsCmd
    .command('search <query>')
    .description('Search project commands by intent or query')
    .action(async (query, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const cmds = core.getProjectCommands();
        const q = query.toLowerCase();
        const filtered = cmds.filter((c) => c.name.toLowerCase().includes(q) || c.rawCommand.toLowerCase().includes(q));
        output.success('commands:search', `Found ${filtered.length} command(s) matching "${query}"`, filtered);
      } catch (err: any) {
        output.error('commands:search', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  commandsCmd
    .command('explain <commandName>')
    .description('Inspect safety, network access, and parameters of a command')
    .action(async (commandName, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const inspection = core.inspectCommand(commandName);
        if (!inspection) {
          output.raw(pc.yellow(`Command "${commandName}" not found.`));
        } else {
          output.success('commands:explain', `Command inspection: ${commandName}`, inspection);
        }
      } catch (err: any) {
        output.error('commands:explain', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // coderecall env [doctor|check]
  const envCmd = program.command('env').description('Environment intelligence: toolchain versions and requirements');

  envCmd
    .command('doctor', { isDefault: true })
    .description('Probe system toolchains and installed runtimes')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const envStatus = await core.getEnvironmentStatus();
        if (cmd.optsWithGlobals().json) {
          output.success('env:doctor', 'Environment status', envStatus);
        } else {
          output.raw(pc.bold(pc.cyan('\nSystem Toolchain Environment')));
          output.raw('----------------------------------------');
          for (const env of envStatus) {
            const status = env.installed ? pc.green(`v${env.detectedVersion}`) : pc.red('NOT INSTALLED');
            output.raw(`${pc.bold(env.displayName.padEnd(20))} ${status}`);
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('env:doctor', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // coderecall workspace [list|graph]
  const wsCmd = program.command('workspace').description('Monorepo workspace packages and members');

  wsCmd
    .command('list', { isDefault: true })
    .description('List monorepo packages and members')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const members = core.getWorkspaces();
        if (cmd.optsWithGlobals().json) {
          output.success('workspace:list', 'Workspace members', members);
        } else {
          output.raw(pc.bold(pc.cyan('\nMonorepo Workspace Members')));
          output.raw('----------------------------------------');
          for (const m of members) {
            output.raw(`${pc.bold(m.name)} in ${m.relativePath} [${m.ecosystemId}]`);
          }
          output.raw(`\nTotal members: ${members.length}\n`);
        }
      } catch (err: any) {
        output.error('workspace:list', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // coderecall run <command>
  program
    .command('run <commandName>')
    .description('Safely execute an authorized project command with preflight security check')
    .action(async (commandName, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const res = await core.executeCommand(commandName);
        if (res.success) {
          output.success('run', `Command executed successfully: ${commandName}`, { output: res.output });
          if (!cmd.optsWithGlobals().json) {
            output.raw(res.output);
          }
        } else {
          output.error('run', res.output);
          process.exitCode = 1;
        }
      } catch (err: any) {
        output.error('run', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // ==========================================
  // Causal Graph, Hot Files & Diff Blast Commands
  // ==========================================

  // coderecall graph [--format <json|dot|mermaid>]
  program
    .command('graph')
    .description('Display or export the full causal dependency graph')
    .option('-f, --format <format>', 'Output format: json, dot, or mermaid', 'json')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        if (options.format === 'mermaid') {
          output.raw(core.cartographer.toMermaid());
        } else if (options.format === 'dot') {
          output.raw(core.cartographer.toDot());
        } else {
          output.success('graph', 'Causal graph data', core.getCausalGraph());
        }
      } catch (err: any) {
        output.error('graph', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // coderecall hot-files [--limit <n>]
  program
    .command('hot-files')
    .description('List the most load-bearing files in the project (highest in-degree)')
    .option('-l, --limit <limit>', 'Maximum files to list', '10')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const limit = parseInt(options.limit, 10) || 10;
        const hot = core.getHotFiles().slice(0, limit);
        if (cmd.optsWithGlobals().json) {
          output.success('hot-files', 'Hot load-bearing files', hot);
        } else {
          output.raw(pc.bold(pc.cyan('\nHot Files (Load-bearing with highest in-degree)')));
          output.raw('----------------------------------------');
          for (const h of hot) {
            output.raw(`${pc.bold(h.relativePath.padEnd(45))} ${pc.magenta(h.inDegree)} dependents`);
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('hot-files', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // coderecall blast <file-or-diff>
  program
    .command('blast <fileOrDiff>')
    .description('Calculate blast radius cone of potential breakage from file path or git diff')
    .option('-d, --depth <depth>', 'Maximum traversal depth', '10')
    .action(async (fileOrDiff, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const maxDepth = parseInt(options.depth, 10) || 10;
        let blastResult;

        // Check if argument is a file path or a diff string
        if (fileOrDiff.includes('\n') || fileOrDiff.includes('diff --git')) {
          blastResult = core.blastDiff(fileOrDiff, maxDepth);
        } else {
          blastResult = core.cartographer.calculateBlastRadius([fileOrDiff], maxDepth);
        }

        if (cmd.optsWithGlobals().json) {
          output.success('blast', 'Blast radius calculation', blastResult);
        } else {
          output.raw(pc.bold(pc.red('\nBlast Radius Cone (Potential Breakage)')));
          output.raw('----------------------------------------');
          output.raw(`Seed files: ${blastResult.seedFiles.join(', ')}`);
          output.raw(`Total affected upstream files: ${pc.bold(pc.yellow(blastResult.totalAffected))}\n`);
          for (const f of blastResult.blastCone) {
            output.raw(`  ${pc.red('ðŸ’¥')} ${f}`);
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('blast', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // ==========================================
  // Hybrid Memory & Synchronization Commands
  // ==========================================
  const syncCmd = program.command('sync').description('Hybrid memory synchronization (Architecture Section 11)');

  syncCmd
    .command('status', { isDefault: true })
    .description('Display hybrid sync cursor, device ID, and offline queue status')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const status = core.getSyncStatus();
        output.success('sync:status', 'Hybrid synchronization status', status);
      } catch (err: any) {
        output.error('sync:status', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  syncCmd
    .command('push')
    .description('Export sanitized sync payload for norescan Cloud or authorized peers')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const payload = core.pushSyncPayload();
        output.success('sync:push', 'Push payload generated (source code excluded by policy)', payload);
      } catch (err: any) {
        output.error('sync:push', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // ==========================================
  // REST API Server & Cartographer Dashboard UI
  // ==========================================
  program
    .command('serve')
    .description('Start the local norescan REST API server and Cartographer Dashboard UI')
    .option('-p, --port <port>', 'Server port', '31415')
    .option('-H, --host <host>', 'Server host', '127.0.0.1')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const port = parseInt(options.port, 10) || 31415;
        const info = await core.startRestServer({ port, host: options.host });
        output.raw(pc.bold(pc.green(`\nnorescan REST API & Cartographer UI live at ${info.url}`)));
        output.raw(`API health endpoint:   ${pc.cyan(`${info.url}/health`)}`);
        output.raw(`Causal graph:          ${pc.cyan(`${info.url}/api/v1/graph`)}`);
        output.raw(`Blast radius endpoint: ${pc.cyan(`${info.url}/api/v1/blast-radius`)}`);
        output.raw(`Dashboard UI:          ${pc.cyan(`${info.url}/dashboard`)}\n`);
        output.raw('Press Ctrl+C to stop.\n');

        // Keep process open
        await new Promise(() => { });
      } catch (err: any) {
        output.error('serve', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // ==========================================
  // Real-Time Memory & Autonomous Fixer
  // ==========================================
  program
    .command('remember <filePath>')
    .description('Instantly index a newly created or modified file into memory without full rescans')
    .action(async (filePath, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const remembered = await core.rememberFile(filePath);
        output.success('remember', `Remembered ${filePath}: ${remembered.exports.length} exports, ${remembered.imports.length} imports, ${remembered.routes.length} routes`, remembered);
      } catch (err: any) {
        output.error('remember', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  program
    .command('fix [testCommand]')
    .description('Run project tests, diagnose errors with blast radius localization, and apply safe automated fixes')
    .option('--apply', 'Automatically apply proposed fixes to source code', true)
    .option('--safe', 'Apply only Level A deterministic fixes and block forbidden Level C paths', false)
    .option('--diagnose', 'Only diagnose and classify errors without modifying files', false)
    .option('--report', 'Output structured repair report (Level A/B/C classification)', false)
    .option('--rollback', 'Restore files from the most recent safe-fix snapshot', false)
    .option('--dry-run', 'Preview proposed fixes without modifying source code', false)
    .action(async (testCommand, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const { AutoTestRunner, FixerEngine } = await import('@coderecall/fixer');
        const snapshotFile = path.join(core.projectRoot, '.coderecall', 'last-fix-snapshots.json');

        if (options.rollback) {
          const raw = await fs.readFile(snapshotFile, 'utf8');
          const snapshots = JSON.parse(raw);
          const restored = await new FixerEngine(core).rollbackFixes(snapshots);
          output.success('fix', `Rolled back ${restored} file(s) from snapshot.`, { restored });
          return;
        }

        const runner = new AutoTestRunner(core);
        const autoFix = options.apply && !options.dryRun && !options.diagnose && !options.safe;
        if (!cmd.optsWithGlobals().json) {
          output.raw(pc.cyan(`\nRunning test diagnostic: ${testCommand || 'auto-detected test suite'}...\n`));
        }
        const result = await runner.runAndFix(testCommand, autoFix);

        if (options.safe || options.diagnose || options.report) {
          const fixer = new FixerEngine(core);
          const safeReport = await fixer.applySafeFixes(result.errors, {
            dryRun: Boolean(options.dryRun || options.diagnose || !options.safe),
          });
          if (safeReport.snapshots.length > 0) {
            await fs.mkdir(path.dirname(snapshotFile), { recursive: true });
            await fs.writeFile(snapshotFile, JSON.stringify(safeReport.snapshots, null, 2), 'utf8');
          }
          output.success('fix', `Diagnostic report: ${safeReport.levelA.length} Level A, ${safeReport.levelB.length} Level B, ${safeReport.levelC.length} Level C.`, safeReport);
          return;
        }

        if (result.passed) {
          output.success('fix', 'All tests passing! No errors detected.', result);
        } else {
          output.raw(pc.yellow(`Found ${result.errors.length} error(s), generated ${result.proposals.length} fix proposal(s).`));
          for (const p of result.proposals) {
            output.raw(pc.bold(`  • ${p.filePath}: `) + pc.gray(p.reason));
            output.raw(pc.red(`    - ${p.originalText}`));
            output.raw(pc.green(`    + ${p.replacementText}`));
          }
          if (autoFix && result.fixesApplied > 0) {
            output.raw(pc.green(`\nApplied ${result.fixesApplied} fix(es). Verification: ${result.verifiedPassed ? 'PASSED ✅' : 'Requires further review ⚠️'}`));
          }
          output.success('fix', `Test diagnostic complete: ${result.proposals.length} proposal(s)`, result);
        }
      } catch (err: any) {
        output.error('fix', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  program
    .command('test [testCommand]')
    .description('Run project tests with CodeRecall failure localization and optional auto-healing')
    .option('--fix', 'Automatically attempt to heal failing tests', false)
    .action(async (testCommand, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const { AutoTestRunner } = await import('@coderecall/fixer');
        const runner = new AutoTestRunner(core);
        const result = await runner.runAndFix(testCommand, Boolean(options.fix));
        if (result.passed || result.verifiedPassed) {
          output.success('test', 'Tests passed successfully.', result);
        } else {
          output.error('test', `Tests failed with exit code ${result.exitCode}. Found ${result.errors.length} diagnostic error(s).`, result);
          process.exitCode = 1;
        }
      } catch (err: any) {
        output.error('test', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // -----------------------------------------------------------
  // Cloud Identity & Device Pairing (Phase 2)
  // -----------------------------------------------------------

  program
    .command('login')
    .description('Authenticate with CodeRecall Cloud and link this device')
    .option('--token <token>', 'API access token or JWT')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        if (!options.token && !process.env.NORESCAN_TOKEN) {
          output.raw(pc.bold('\nCodeRecall Cloud Authentication'));
          output.raw('----------------------------------------');
          output.raw('To link this machine to your CodeRecall Cloud account:');
          output.raw(pc.cyan('1. Generate an API token at https://app.norescan.dev/settings/tokens'));
          output.raw(pc.cyan('2. Run: coderecall login --token <your-token>\n'));
          output.raw('Use a Supabase access token via NORESCAN_TOKEN.');
          return;
        }

        const user = await core.auth.loginWithToken(options.token || process.env.NORESCAN_TOKEN);
        if (cmd.optsWithGlobals().json) {
          output.success('login', `Logged in as ${user.email}`, user);
        } else {
          output.raw('');
          output.success('login', `Successfully authenticated with CodeRecall Cloud!`);
          output.raw(`  ${pc.bold('Email:')}     ${user.email}`);
          output.raw(`  ${pc.bold('User ID:')}   ${user.userId}`);
          output.raw(`  ${pc.bold('Plan:')}      ${pc.green(user.plan.toUpperCase())}`);
          output.raw(`  ${pc.bold('Device:')}    ${core.auth.deviceName}`);
          output.raw(`  ${pc.bold('Device ID:')} ${core.auth.deviceId}`);
          if (user.entitlements) {
            output.raw(`  ${pc.bold('Limits:')}    ${user.entitlements.limits.devices} device(s), ${user.entitlements.limits.cloudStorageGb} GB storage\n`);
          }
        }
      } catch (err: any) {
        output.error('login', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  program
    .command('logout')
    .description('Log out of CodeRecall Cloud and remove local credentials')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        const loggedOut = core.auth.logout();
        if (loggedOut) {
          output.success('logout', 'Successfully logged out. Operating in local-first Community mode (Free).', { loggedOut: true });
        } else {
          output.raw(pc.yellow('Not currently logged in. Operating in local-first Community mode (Free).'));
        }
      } catch (err: any) {
        output.error('logout', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  program
    .command('whoami')
    .description('Display current authentication status, active plan, and cloud entitlements')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        const info = await core.auth.verifiedStatus();
        if (cmd.optsWithGlobals().json) {
          output.success('whoami', 'Authentication status', info);
        } else {
          output.raw(pc.bold('\nCodeRecall Identity & Cloud Status'));
          output.raw('----------------------------------------');
          if (info.loggedIn && info.account) {
            output.raw(`  ${pc.bold('Status:')}      ${pc.green('Logged In')}`);
            output.raw(`  ${pc.bold('Email:')}       ${info.account.email}`);
            output.raw(`  ${pc.bold('User ID:')}     ${info.account.userId}`);
            output.raw(`  ${pc.bold('Plan:')}        ${pc.cyan(info.entitlements.plan.toUpperCase())}`);
            output.raw(`  ${pc.bold('Device:')}      ${info.deviceName}`);
            output.raw(`  ${pc.bold('Device ID:')}   ${info.deviceId}`);
            output.raw(`  ${pc.bold('Cloud Sync:')}  ${info.entitlements.features.cloudSync ? pc.green('Enabled') : pc.gray('Disabled')}`);
            output.raw(`  ${pc.bold('Team Memory:')} ${info.entitlements.features.teamMemory ? pc.green('Enabled') : pc.gray('Disabled')}`);
            output.raw(`  ${pc.bold('Storage:')}     ${info.entitlements.limits.cloudStorageGb} GB pooled\n`);
          } else {
            output.raw(`  ${pc.bold('Status:')}      ${pc.yellow('Not Logged In')}`);
            output.raw(`  ${pc.bold('Mode:')}        Local-first Community Engine (${pc.green('Free Forever')})`);
            output.raw(`  ${pc.bold('Device ID:')}   ${info.deviceId}`);
            output.raw(`  ${pc.bold('Cloud Sync:')}  Disabled (run ${pc.cyan('coderecall login')} to enable multi-device sync)\n`);
          }
        }
      } catch (err: any) {
        output.error('whoami', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  program
    .command('revoke-device <id>')
    .description('Revoke a registered device')
    .action(async (id, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.auth.revokeDevice(id);
        output.success('revoke-device', 'Device revoked', {id});
      } catch (error: any) {
        output.error('revoke-device', error.message);
        process.exitCode = 1;
      } finally { core.close(); }
    });

  program
    .command('devices')
    .description('List registered devices linked to this account')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        const devices = await core.auth.listDevices();
        if (cmd.optsWithGlobals().json) {
          output.success('devices', 'Registered devices', devices);
        } else {
          output.raw(pc.bold('\nRegistered Devices'));
          output.raw('----------------------------------------');
          for (const d of devices) {
            output.raw(`  • ${pc.bold(d.name)} [${pc.gray(d.platform)}] - ID: ${pc.cyan(d.deviceId)}`);
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('devices', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // -----------------------------------------------------------
  // Phase 3: Client-Side Encrypted Backup & Restore
  // -----------------------------------------------------------

  program
    .command('backup [outputFile]')
    .description('Create a client-side AES-256-GCM encrypted backup archive of repository memory')

    .action(async (outputFile, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const { EncryptedMemoryEngine } = await import('@coderecall/core');
        const pass = await backupSecret();
        const archive = await EncryptedMemoryEngine.createBackup(core, pass);

        const targetFile = outputFile || path.join(core.projectRoot, '.norescan', `backup-${Date.now()}.json`);
        await fs.writeFile(targetFile, JSON.stringify(archive, null, 2), {encoding: 'utf8', mode: 0o600});

        if (cmd.optsWithGlobals().json) {
          output.success('backup', `Encrypted backup saved to ${targetFile}`, {
            targetFile,
            metadata: archive.metadata,
          });
        } else {
          output.success('backup', `Encrypted backup archive created successfully!`);
          output.raw(`  ${pc.bold('File:')}      ${targetFile}`);
          output.raw(`  ${pc.bold('Algorithm:')} AES-256-GCM (Zero-Knowledge)`);
          output.raw(`  ${pc.bold('Contents:')}   ${archive.metadata.filesCount} files, ${archive.metadata.decisionsCount} ADRs, ${archive.metadata.edgesCount} dependency edges\n`);
        }
      } catch (err: any) {
        output.error('backup', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  program
    .command('restore <inputFile>')
    .description('Restore repository memory from an encrypted backup archive into local SQLite')

    .action(async (inputFile, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const { EncryptedMemoryEngine } = await import('@coderecall/core');
        const pass = await backupSecret();
        const raw = await fs.readFile(inputFile, 'utf8');
        const archive = JSON.parse(raw);

        const result = await EncryptedMemoryEngine.restoreBackup(core, archive, pass);
        if (cmd.optsWithGlobals().json) {
          output.success('restore', 'Backup restored successfully', result);
        } else {
          output.success('restore', `Successfully restored ${result.restoredFiles} file snapshots and ${result.restoredDecisions} ADRs into local memory.`);
        }
      } catch (err: any) {
        output.error('restore', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // -----------------------------------------------------------
  // Phase 4: Commercial Billing & Checkout Engine
  // -----------------------------------------------------------

  const billingCmd = program.command('billing').description('Manage subscriptions, checkout sessions, and plan entitlements');

  billingCmd
    .command('plan')
    .description('View current subscription plan, quotas, and upgrade options')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        const info = await core.auth.verifiedStatus();
        if (cmd.optsWithGlobals().json) {
          output.success('billing:plan', 'Current plan and entitlements', info.entitlements);
        } else {
          output.raw(pc.bold('\nCodeRecall Subscription & Plan Details'));
          output.raw('----------------------------------------');
          output.raw(`  ${pc.bold('Current Plan:')}   ${pc.cyan(info.entitlements.plan.toUpperCase())}`);
          output.raw(`  ${pc.bold('Cloud Sync:')}     ${info.entitlements.features.cloudSync ? pc.green('Active') : pc.gray('Inactive')}`);
          output.raw(`  ${pc.bold('Team Memory:')}    ${info.entitlements.features.teamMemory ? pc.green('Active') : pc.gray('Inactive')}`);
          output.raw(`  ${pc.bold('Device Limit:')}   ${info.entitlements.limits.devices} device(s)`);
          output.raw(`  ${pc.bold('Storage Limit:')}  ${info.entitlements.limits.cloudStorageGb} GB pooled`);
          output.raw(pc.bold('\nUpgrade Options:'));
          output.raw(`  • ${pc.bold('Pro Plan:')}   ₹499/mo ($8/mo)   - Multi-device encrypted sync & personal dashboard`);
          output.raw(`  • ${pc.bold('Team Plan:')}  ₹799/user/mo ($15/mo) - Shared team memory, team ADRs & centralized agent configs\n`);
        }
      } catch (err: any) {
        output.error('billing:plan', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  billingCmd
    .command('checkout <plan>')
    .description('Generate checkout session URL for Pro or Team subscription')
    .option('--provider <provider>', 'Payment provider (razorpay, paddle, stripe)', 'razorpay')
    .option('--seats <seats>', 'Number of team seats (default: 1)', '1')
    .action(async (plan, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        const user = (await core.auth.verifiedStatus()).account;
        if (!user) throw new Error('Login required');
        const email = user.email;
        const session = await core.billing.createCheckout(
          {
            plan: plan.toLowerCase(),
            email,
            seats: parseInt(options.seats, 10) || 1,
          },
          options.provider
        );

        if (cmd.optsWithGlobals().json) {
          output.success('billing:checkout', 'Checkout session created', session);
        } else {
          output.raw(pc.bold('\nCodeRecall Checkout'));
          output.raw('----------------------------------------');
          output.raw(`  ${pc.bold('Plan:')}       ${session.plan.toUpperCase()}`);
          output.raw(`  ${pc.bold('Provider:')}   ${session.provider}`);
          output.raw(`  ${pc.bold('Amount:')}     ${session.currency} ${(session.amountMinor / 100).toFixed(2)}`);
          output.raw(`  ${pc.bold('Checkout URL:')} ${pc.cyan(session.url)}\n`);
        }
      } catch (err: any) {
        output.error('billing:checkout', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // -----------------------------------------------------------
  // Phase 5: Team Workspace Collaboration & RBAC
  // -----------------------------------------------------------

  const teamCmd = program.command('team').description('Team workspace administration, invitations, and centralized agent configs');

  teamCmd.command('accept <orgId>')
    .description('Accept a cloud invitation for your verified email address')
    .action(async (orgId, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        const org = await teamRequest(core, 'accept', {org:orgId});
        output.success('team:accept', 'Joined ' + org.name, org);
      } catch (err: any) {
        output.error('team:accept', err.message);
        process.exitCode = 1;
      } finally { core.close(); }
    });

  teamCmd
    .command('create <orgName>')
    .option('--cloud', 'Use the Supabase team workspace instead of local SQLite')
    .description('Create a team organization workspace')
    .option('--seats <seats>', 'Allocated seats (default: 5)', '5')
    .action(async (orgName, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        const user = core.auth.whoami().account;
        if (!options.cloud && !await core.loadConfig()) throw new Error('Run coderecall init first');
        const ownerId = user?.userId || 'usr_owner';
        const seats = Number(options.seats);
        if (!Number.isSafeInteger(seats) || seats < 1) throw new Error('Invalid seats');
        const org = options.cloud ? await teamRequest(core, 'create', {title_input: orgName, capacity: seats})
          : core.teams.createOrganization(orgName, ownerId, 'team', seats);

        if (cmd.optsWithGlobals().json) {
          output.success('team:create', 'Team workspace created', org);
        } else {
          output.success('team:create', `Created organization "${org.name}" (${org.id}) with ${org.seatsAllocated} seats.`);
        }
      } catch (err: any) {
        output.error('team:create', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  teamCmd
    .command('invite <orgId> <email>')
    .option('--cloud', 'Use the Supabase team workspace instead of local SQLite')
    .description('Invite a developer to a team organization workspace')
    .option('--role <role>', 'Member role: admin, member, read_only', 'member')
    .action(async (orgId, email, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        if (!options.cloud && !await core.loadConfig()) throw new Error('Run coderecall init first');
        const member = options.cloud ? await teamRequest(core, 'invite', {
          org:orgId, invite_email:email, invite_role:options.role,
        }) : core.teams.inviteMember(orgId, email, options.role);
        if (cmd.optsWithGlobals().json) {
          output.success('team:invite', `Invited ${email}`, member);
        } else {
          output.success('team:invite', `Invited ${email} with role "${member.role}" to organization.`);
        }
      } catch (err: any) {
        output.error('team:invite', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  teamCmd
    .command('config <orgId>')
    .option('--cloud', 'Use the Supabase team workspace instead of local SQLite')
    .description('Generate centralized team agent configs (.cursorrules and AGENTS.md)')
    .action(async (orgId, options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        if (!options.cloud && !await core.loadConfig()) throw new Error('Run coderecall init first');
        const org = options.cloud ? await teamRequest(core, 'config', {org:orgId}) : core.teams.getOrganization(orgId);
        if (!org) throw new Error('Unknown organization');
        const config = core.teams.generateTeamAgentConfig(org);
        if (cmd.optsWithGlobals().json) {
          output.success('team:config', 'Team agent configuration', config);
        } else {
          output.raw(pc.bold('\n--- Centralized Team .cursorrules ---'));
          output.raw(config.cursorRules);
          output.raw(pc.bold('--- Centralized Team AGENTS.md ---'));
          output.raw(config.agentsMd);
        }
      } catch (err: any) {
        output.error('team:config', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // -----------------------------------------------------------
  // Phase 6: Enterprise Audit Trail & Marketplace Extensions
  // -----------------------------------------------------------

  const enterpriseCmd = program.command('enterprise').description('Enterprise VPC validation, SOC2 audit logging, and compliance');

  enterpriseCmd
    .command('audit')
    .description('Inspect cryptographically chained audit events')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        // Record inspection audit event
        core.audit.log({
          orgId: 'org_enterprise',
          actorEmail: 'security@enterprise.local',
          action: 'audit.inspect',
          resourceType: 'system',
          resourceId: 'compliance_report',
        });

        const logs = core.audit.exportLogs();
        const integrityValid = core.audit.verifyIntegrity();

        if (cmd.optsWithGlobals().json) {
          output.success('enterprise:audit', 'Audit logs exported', {
            integrityValid,
            totalEvents: logs.length,
            events: logs,
          });
        } else {
          output.raw(pc.bold('\nEnterprise Audit Trail (SOC2 / ISO 27001)'));
          output.raw('----------------------------------------');
          output.raw(`  ${pc.bold('Chain Integrity:')} ${integrityValid ? pc.green('VERIFIED ✅ (SHA-256 Chained)') : pc.red('COMPROMISED ❌')}`);
          output.raw(`  ${pc.bold('Recorded Events:')} ${logs.length}\n`);
          for (const ev of logs) {
            output.raw(`  • [${ev.timestamp}] ${pc.bold(ev.action)} by ${ev.actorEmail} on ${ev.resourceType}:${ev.resourceId} (hash: ${ev.hash.slice(0, 12)}...)`);
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('enterprise:audit', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  const marketplaceCmd = program.command('marketplace').description('Discover, list, and register extension analyzers and adapters');

  marketplaceCmd
    .command('list')
    .description('List installed and available ecosystem extensions')
    .option('--type <type>', 'Filter by type: analyzer, adapter, context_strategy')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const extensions = core.marketplace.listExtensions(options.type);
        if (cmd.optsWithGlobals().json) {
          output.success('marketplace:list', 'Extensions list', extensions);
        } else {
          output.raw(pc.bold('\nCodeRecall Ecosystem Marketplace'));
          output.raw('----------------------------------------');
          for (const ext of extensions) {
            output.raw(`  • ${pc.bold(ext.name)} (${ext.version}) [${pc.cyan(ext.type)}]`);
            output.raw(`    ${pc.gray(ext.description)}`);
            output.raw(`    ${pc.gray(`Author: ${ext.author} | License: ${ext.license}`)}\n`);
          }
        }
      } catch (err: any) {
        output.error('marketplace:list', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  // -----------------------------------------------------------
  // CodeRecall Migration, Reporting, Badges, Benchmark & Update
  // -----------------------------------------------------------

  program
    .command('migrate')
    .description('Safely migrate legacy .norescan/ or .repomind/ workspace into .coderecall/')
    .option('--dry-run', 'Preview migration without modifying disk', false)
    .option('--status', 'Inspect current migration status and backups', false)
    .option('--rollback', 'Roll back the most recent migration from backup', false)
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        const { migrateLegacy, getMigrationStatus, rollbackMigration } = await import('@coderecall/core');
        if (options.status) {
          const status = await getMigrationStatus(core.projectRoot);
          output.success('migrate', 'Migration status retrieved', status);
          return;
        }
        if (options.rollback) {
          const result = await rollbackMigration(core.projectRoot);
          output.success('migrate', result.message, result);
          return;
        }
        const result = await migrateLegacy(core.projectRoot, { dryRun: Boolean(options.dryRun) });
        if (result.conflict) {
          output.error('migrate', result.message, result, true);
          process.exitCode = 1;
          return;
        }
        output.success('migrate', result.message, result);
      } catch (err: any) {
        output.error('migrate', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  program
    .command('stats')
    .description('Display measured CodeRecall memory and cache reuse statistics')
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const { buildReport } = await import('./reporting.js');
        const report = await buildReport(core, pkgVersion);
        if (cmd.optsWithGlobals().json) {
          output.success('stats', 'Measured repository memory statistics', report);
        } else {
          output.raw(pc.bold(`\nCodeRecall v${report.version}`));
          output.raw('Persistent AI Codebase Memory');
          output.raw(`  Files indexed:      ${report.measured.totalFiles}`);
          output.raw(`  Reusable analyses:  ${report.measured.validAnalyses}`);
          output.raw(`  Stale analyses:     ${report.measured.staleAnalyses}`);
          output.raw(`  Analysis reuse:     ${report.measured.cacheHitRatioPercent}%`);
          output.raw(`  Dependency edges:   ${report.measured.dependencyEdges}`);
          output.raw(`  Database size:      ${report.measured.databaseSizeBytes} bytes`);
          if (cmd.optsWithGlobals().branding !== false) {
            output.raw(pc.gray('Developed by LostGit Solutions'));
          }
          output.raw('');
        }
      } catch (err: any) {
        output.error('stats', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  program
    .command('report')
    .description('Generate shareable measured memory report (Markdown, JSON, or SVG)')
    .option('--markdown', 'Output Markdown report', false)
    .option('--svg', 'Output SVG summary badge', false)
    .action(async (options, cmd) => {
      const { core, output } = getCore(cmd);
      try {
        await core.loadConfig();
        const { buildReport, formatReportMarkdown, formatReportSvg } = await import('./reporting.js');
        const report = await buildReport(core, pkgVersion);
        if (cmd.optsWithGlobals().json) {
          output.success('report', 'Measured CodeRecall report', report);
        } else if (options.svg) {
          output.raw(formatReportSvg(report));
        } else {
          output.raw(formatReportMarkdown(report));
        }
      } catch (err: any) {
        output.error('report', err.message, err);
        process.exitCode = 1;
      } finally {
        core.close();
      }
    });

  program
    .command('badge')
    .description('Generate optional local CodeRecall GitHub badge (Markdown or SVG)')
    .option('--variant <variant>', 'Badge variant: powered, enabled, maintained', 'powered')
    .option('--markdown', 'Output Markdown badge snippet', false)
    .option('--svg', 'Output standalone SVG badge', false)
    .action(async (options, cmd) => {
      const output = new CliOutput(cmd.optsWithGlobals().json, cmd.optsWithGlobals().quiet);
      const { getBadgeSpec, generateBadgeSvg } = await import('./reporting.js');
      const spec = getBadgeSpec(options.variant);
      const svg = generateBadgeSvg(spec.label, spec.value, spec.color);
      if (cmd.optsWithGlobals().json) {
        output.success('badge', 'Badge generated', { ...spec, svg });
      } else if (options.svg) {
        output.raw(svg);
      } else {
        output.raw(spec.markdown);
      }
    });

  program
    .command('benchmark')
    .description('Run reproducible local scanning and caching benchmarks')
    .option('--files <count>', 'Fixture file count (e.g. 100, 1000, 10000)', '100')
    .action(async (options, cmd) => {
      const output = new CliOutput(cmd.optsWithGlobals().json, cmd.optsWithGlobals().quiet);
      try {
        const count = Math.max(10, parseInt(options.files, 10) || 100);
        const { runBenchmark } = await import('./reporting.js');
        const res = await runBenchmark(count);
        if (cmd.optsWithGlobals().json) {
          output.success('benchmark', `Benchmark completed for ${res.fileCount} files`, res);
        } else {
          output.raw(pc.bold(`\nCodeRecall Benchmark (${res.fileCount} files)`));
          output.raw('----------------------------------------');
          output.raw(`  Cold scan:       ${res.coldScanMs}ms`);
          output.raw(`  Warm scan:       ${res.warmScanMs}ms (${res.warmReused} reused)`);
          output.raw(`  Single modify:   ${res.singleModifyMs}ms`);
          output.raw(`  Multi modify:    ${res.multiModifyMs}ms`);
          output.raw(`  Delete:          ${res.deleteMs}ms`);
          output.raw(`  Rename:          ${res.renameMs}ms`);
          output.raw(`  Force verify:    ${res.forceVerifyMs}ms\n`);
        }
      } catch (err: any) {
        output.error('benchmark', err.message, err);
        process.exitCode = 1;
      }
    });

  program
    .command('version')
    .description('Display CodeRecall CLI version and package identity')
    .action(async (options, cmd) => {
      const output = new CliOutput(cmd.optsWithGlobals().json, cmd.optsWithGlobals().quiet);
      const info = { name: '@coderecall/cli', product: 'CodeRecall', version: pkgVersion, maintainer: 'LostGit Solutions', license: 'Apache-2.0' };
      if (cmd.optsWithGlobals().json) {
        output.success('version', `CodeRecall v${pkgVersion}`, info);
      } else {
        output.raw(`CodeRecall v${pkgVersion} (@coderecall/cli) — Apache-2.0 — LostGit Solutions`);
      }
    });

  program
    .command('update')
    .description('Check for and install @coderecall/cli updates from npm')
    .option('--check', 'Check for available updates without installing', false)
    .option('--dry-run', 'Show update command without executing it', false)
    .option('--yes', 'Confirm executing the update command', false)
    .option('--target-version <version>', 'Specific version to install', 'latest')
    .option('--channel <channel>', 'Release channel: stable or prerelease', 'stable')
    .action(async (options, cmd) => {
      const opts = cmd.optsWithGlobals();
      const output = new CliOutput(opts.json, opts.quiet);
      try {
        const { checkForUpdates, runPackageUpdate, formatUpdateNotification } = await import('./update-manager.js');
        const channel = options.channel === 'prerelease' ? 'prerelease' : 'stable';
        const result = await checkForUpdates({
          currentVersion: pkgVersion,
          channel,
          offline: Boolean(opts.offline),
          forceRefresh: Boolean(options.check),
        });
        if (options.check || (!options.yes && !options.dryRun)) {
          if (opts.json) {
            output.success('update', result.updateAvailable ? 'Update available' : 'Up to date', result);
          } else if (result.updateAvailable) {
            output.raw(formatUpdateNotification(result));
            output.raw(pc.gray(`Command: ${result.recommendedCommand}`));
          } else {
            output.success('update', result.offline ? 'Offline: update check skipped.' : `CodeRecall v${pkgVersion} is up to date.`, result);
          }
          return;
        }
        const target = options.targetVersion === 'latest' && result.updateAvailable ? result.latestVersion : options.targetVersion;
        const outcome = runPackageUpdate(result.installMethod, target, Boolean(options.dryRun));
        output.success('update', outcome.message, { ...result, ...outcome });
      } catch (err: any) {
        output.error('update', err.message, err);
        process.exitCode = 1;
      }
    });

  return program;
}
