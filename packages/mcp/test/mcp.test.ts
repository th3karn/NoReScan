import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createMcpServer } from '../src/server.js';
import { NoReScanCore } from '@coderecall/core';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

describe('norescan MCP Server Protocol Tests', () => {
  let tempDir: string;
  let core: NoReScanCore;

  beforeEach(async () => {
    vi.stubEnv('NORESCAN_HOME', await fs.mkdtemp(path.join(os.tmpdir(), 'nrs-home-')));
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'norescan-mcp-test-'));

    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, 'src', 'auth.ts'),
      'export function login() { return true; }'
    );
    await fs.writeFile(path.join(tempDir, 'package.json'), '{"name": "mcp-demo"}');

    core = new NoReScanCore(tempDir);
    await core.init('mcp-demo');
    await core.scan();
  });

  afterEach(async () => {
    const home = process.env.NORESCAN_HOME;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    if (home) await fs.rm(home, { recursive: true, force: true });
    core.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('lists registered tools and resources', async () => {
    const server = createMcpServer(core);

    // Test ListTools
    const toolsHandler = (server as any)._requestHandlers.get(ListToolsRequestSchema.shape.method.value);
    expect(toolsHandler).toBeDefined();

    const toolsResult = await toolsHandler({ method: 'tools/list', params: {} });
    const toolNames = toolsResult.tools.map((t: any) => t.name);

    expect(toolNames).toContain('get_project_overview');
    expect(toolNames).toContain('get_project_status');
    expect(toolNames).toContain('get_task_context');
    expect(toolNames).toContain('get_file_analysis');
    expect(toolNames).toContain('get_blast_radius');
    expect(toolNames).toContain('get_hot_files');
    expect(toolNames).toContain('search_project_memory');
    expect(toolNames).toContain('get_changed_files');
    expect(toolNames).toContain('refresh_analysis');
    expect(toolNames).toContain('record_decision');
    expect(toolNames).toContain('record_session');
    expect(toolNames).toContain('get_languages');
    expect(toolNames).toContain('get_ecosystems');
    expect(toolNames).toContain('get_causal_graph');
    expect(toolNames).toContain('blast_diff');
    expect(toolNames).toContain('get_sync_status');
    expect(toolNames).toContain('remember_file');
    expect(toolNames).toContain('inspect_file_memory');
    expect(toolNames).toContain('diagnose_and_fix');
    expect(toolNames).toContain('get_cloud_status');
    expect(toolNames.length).toBe(28);

    // Test ListResources
    const resourcesHandler = (server as any)._requestHandlers.get(ListResourcesRequestSchema.shape.method.value);
    const resourcesResult = await resourcesHandler({ method: 'resources/list', params: {} });
    const uris = resourcesResult.resources.map((r: any) => r.uri);

    expect(uris).toContain('norescan://project/overview');
    expect(uris).toContain('norescan://project/status');
    expect(uris).toContain('norescan://project/decisions');
    expect(uris).toContain('norescan://project/dependencies');
    expect(uris).toContain('norescan://project/hot-files');
    expect(uris).toContain('norescan://project/schema');
    expect(uris).toContain('norescan://project/languages');
    expect(uris).toContain('norescan://project/causal-graph');
    expect(uris).toContain('norescan://project/sync');
  });

  it('executes get_task_context tool call cleanly', async () => {
    const server = createMcpServer(core);
    const callHandler = (server as any)._requestHandlers.get(CallToolRequestSchema.shape.method.value);

    const result = await callHandler({
      method: 'tools/call',
      params: {
        name: 'get_task_context',
        arguments: {
          query: 'Implement user login',
          format: 'markdown',
        },
      },
    });

    expect(result.content).toBeDefined();
    expect(result.content[0].type).toBe('text');
    expect(result.content[0].text).toContain('norescan Context Manifest');
    expect(result.content[0].text).toContain('src/auth.ts');
  });

  it('executes get_hot_files and search_project_memory tools cleanly', async () => {
    const server = createMcpServer(core);
    const callHandler = (server as any)._requestHandlers.get(CallToolRequestSchema.shape.method.value);

    const hotResult = await callHandler({
      method: 'tools/call',
      params: {
        name: 'get_hot_files',
        arguments: { limit: 5 },
      },
    });
    expect(hotResult.content[0].type).toBe('text');

    const searchResult = await callHandler({
      method: 'tools/call',
      params: {
        name: 'search_project_memory',
        arguments: { query: 'login' },
      },
    });
    const parsedSearch = JSON.parse(searchResult.content[0].text);
    expect(parsedSearch.symbols.some((s: any) => s.name === 'login')).toBe(true);
  });

  it('records decisions and reads them via MCP resources', async () => {
    const server = createMcpServer(core);
    const callHandler = (server as any)._requestHandlers.get(CallToolRequestSchema.shape.method.value);

    // Call record_decision tool
    const recordResult = await callHandler({
      method: 'tools/call',
      params: {
        name: 'record_decision',
        arguments: {
          title: 'Use Argon2 for password hashing',
          decision: 'Hash passwords with Argon2id',
          rationale: 'NIST recommendation',
          affectedFiles: ['src/auth.ts'],
        },
      },
    });

    expect(recordResult.content[0].text).toContain('Use Argon2 for password hashing');

    // Read decisions resource
    const resourceHandler = (server as any)._requestHandlers.get(ReadResourceRequestSchema.shape.method.value);
    const readResult = await resourceHandler({
      method: 'resources/read',
      params: { uri: 'norescan://project/decisions' },
    });

    const parsedDecisions = JSON.parse(readResult.contents[0].text);
    expect(parsedDecisions).toHaveLength(1);
    expect(parsedDecisions[0].title).toBe('Use Argon2 for password hashing');

    // Test get_cloud_status
    const cloudStatusResult = await callHandler({
      method: 'tools/call',
      params: {
        name: 'get_cloud_status',
        arguments: {},
      },
    });
    const cloudStatus = JSON.parse(cloudStatusResult.content[0].text);
    expect(cloudStatus.entitlements.plan).toBe('community');
    core.auth.credentialsStore.addOrUpdateAccount({
      userId: 'demo', email: 'demo@example.com', token: 'private-token', refreshToken: 'secret-refresh',
      plan: 'community', deviceId:'id', deviceName:'name', lastLoginAt: new Date().toISOString(),
    });
    vi.spyOn(core.auth.cloudClient, 'validateToken').mockResolvedValue({
      user: core.auth.credentialsStore.getActiveAccount()!, entitlements: cloudStatus.entitlements,
    });
    const logged = await callHandler({ method:'tools/call', params:{ name:'get_cloud_status', arguments:{} } });
    expect(logged.content[0].text).toContain('demo@example.com');
    expect(logged.content[0].text).not.toMatch(/private-token|secret-refresh/);
  });
});
