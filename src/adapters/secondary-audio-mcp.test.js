// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createContentLabServer } from '../server/http-server.js';
import { LocalApplicationService } from '../server/local-application-service.js';

test('MCP: descrições por plataforma, andamento em uma chamada e áudio secundário registrado como ferramenta', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-mcp-plataformas-'));
  const application = new LocalApplicationService({ dataDirectory: root });
  const server = createContentLabServer({ application });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const transport = new StdioClientTransport({ command: process.execPath, args: ['src/adapters/mcp-server.js'], env: { ...process.env, CONTENTLAB_PORT: String(server.address().port), CONTENTLAB_MCP_PROFILE: 'compact' } });
  const client = new Client({ name: 'test-plataformas', version: '1' });
  const call = async (name, args) => { const result = await client.callTool({ name, arguments: args }); if (result.isError) throw new Error(result.content[0].text); return JSON.parse(result.content[0].text); };
  try {
    await client.connect(transport);
    await call('contentlab_tools', { activate: 'entrega' });
    await call('contentlab_tools', { activate: 'narracao' });
    const names = (await client.listTools()).tools.map(tool => tool.name);
    expect(names).toEqual(expect.arrayContaining(['project_status', 'secondary_audio', 'creative_write', 'narration_transcribe', 'deliverable_build']));
    const { path: project } = await call('project_create', { title: 'Vídeo de teste', type: 'long', mode: 'review' });
    await call('creative_write', { path: project, packaging: { titleA: 'Título', description: 'Texto do YouTube', tags: 'a, b', meta: { description: 'Legenda do Insta' } } });
    await call('creative_write', { path: project, packaging: { meta: { tags: '#hq' }, tiktok: { description: 'Legenda do TikTok' } } });
    const { creative } = await call('project_get', { path: project });
    expect(creative.packaging).toMatchObject({ description: 'Texto do YouTube', meta: { description: 'Legenda do Insta', tags: '#hq' }, tiktok: { description: 'Legenda do TikTok' } });
    const status = await call('project_status', { path: project });
    expect(status).toMatchObject({ running: [], secondaryAudio: [], video: null });
    expect(status.next).toMatch(/Etapa brief/);
    const built = await call('deliverable_build', { path: project });
    expect(built.files).toEqual(expect.arrayContaining(['descricao-youtube.txt', 'descricao-meta.txt', 'descricao-tiktok.txt']));
    expect(await readFile(path.join(built.directory, 'descricao-meta.txt'), 'utf8')).toBe('Legenda do Insta\n\n#hq\n');
  } finally {
    await client.close(); await application.prepareShutdown();
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); });
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
