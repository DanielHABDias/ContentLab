import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createContentLabServer } from '../server/http-server.js';
import { LocalApplicationService } from '../server/local-application-service.js';

test('MCP compacto controla o desligamento real da fila via API local, sem executar o comando do sistema no teste', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-mcp-shutdown-'));
  const powerOff = vi.fn(async () => {});
  const application = new LocalApplicationService({ dataDirectory: root, shutdownOptions: { powerOff, delayMs: 800, pollMs: 10, platform: 'linux' } });
  const server = createContentLabServer({ application });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const transport = new StdioClientTransport({ command: process.execPath, args: ['src/adapters/mcp-server.js'], env: { ...process.env, CONTENTLAB_PORT: String(server.address().port), CONTENTLAB_MCP_PROFILE: 'compact' } });
  const client = new Client({ name: 'test-shutdown', version: '1' });
  const invoke = args => client.callTool({ name: 'queue_shutdown', arguments: args });
  const call = async args => JSON.parse((await invoke(args)).content[0].text);
  const queue = async () => (await (await fetch(origin + '/api/v1/queue')).json()).shutdown;
  const raw = async body => fetch(origin + '/api/v1/queue/shutdown', { method: 'POST', headers: { 'content-type': 'application/json', 'x-contentlab-client': '1' }, body: JSON.stringify(body) });
  const work = async (fails = false) => {
    const job = application.mediaOps.jobs.start({ kind: 'voice.generate', projectPath: root, label: 'Narração', run: async () => {
      if (fails) throw new Error('teste de falha');
    } });
    await application.mediaOps.jobs.waitFor(job.id);
  };
  try {
    await client.connect(transport);
    expect((await client.listTools()).tools.map(tool => tool.name)).toContain('queue_shutdown');
    expect(await call({ action: 'status' })).toMatchObject({ enabled: false, phase: 'off' });
    expect((await invoke({ action: 'arm' })).isError).toBe(true);
    expect((await raw({ action: 'arm', userApproved: false })).status).toBe(403);
    expect((await raw({ enabled: true })).status).toBe(403);
    expect(await queue()).toMatchObject({ enabled: false });
    expect(await call({ action: 'arm', userApproved: true })).toMatchObject({ enabled: true, phase: 'waiting' });
    expect(await queue()).toMatchObject({ enabled: true });
    expect(powerOff).not.toHaveBeenCalled();
    await work();
    await vi.waitFor(async () => expect(await queue()).toMatchObject({ enabled: true, phase: 'countdown' }));
    expect(await call({ action: 'disarm' })).toMatchObject({ enabled: false, phase: 'off' });
    await new Promise(resolve => setTimeout(resolve, 850));
    expect(powerOff).not.toHaveBeenCalled();
    expect(await call({ action: 'arm', userApproved: true })).toMatchObject({ enabled: true, phase: 'waiting' });
    await work(true);
    await vi.waitFor(async () => expect(await queue()).toMatchObject({ enabled: false, phase: 'off' }));
    expect(powerOff).not.toHaveBeenCalled();
    expect(await call({ action: 'arm', userApproved: true })).toMatchObject({ enabled: true });
    await work();
    await vi.waitFor(() => expect(powerOff).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(await call({ action: 'status' })).toMatchObject({ enabled: false, phase: 'off' });
  } finally {
    await client.close(); await application.prepareShutdown();
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); });
    await rm(root, { recursive: true, force: true });
  }
}, 15000);
