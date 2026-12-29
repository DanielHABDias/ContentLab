import { mkdtemp, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { MotionKnowledge } from './knowledge.js';
import { createContentLabServer } from '../server/http-server.js';
import { createMcpServer } from '../adapters/mcp-server.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

const directories = [];
async function vault() {
  const root = await mkdtemp(path.join(tmpdir(), 'contentlab-knowledge-'));
  directories.push(root);
  return new MotionKnowledge(root);
}
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true });
});
const preference = { action: 'save', scope: 'canal-a', id: 'estilo', kind: 'preference', title: 'Estilo claro', body: 'Tipografia com contraste alto.', evidence: 'Usuário aprovou o estilo.', userConfirmed: true, tags: ['tipografia'], links: ['global--composicao-2d'] };

test('vault legível no Obsidian, busca por intenção, grafo e escopo persistente', async () => {
  const memory = await vault();
  const search = await memory.execute({ action: 'search', query: 'TRANSIÇÃO', limit: 2 });
  expect(search.items).toHaveLength(2);
  expect(search.items[0]).not.toHaveProperty('body');
  expect(search.nextOffset).toBe(2);
  const graph = await memory.execute({ action: 'graph' });
  expect(graph.nodes.length).toBeGreaterThanOrEqual(9);
  expect(graph.edges).toContainEqual({ from: 'global--direcao-visual', to: 'global--transicoes' });
  const saved = await memory.execute(preference);
  const file = path.join(memory.directory, saved.id + '.md');
  expect(await readFile(file, 'utf8')).toContain('[[global--composicao-2d]]');
  const restarted = new MotionKnowledge(path.dirname(memory.directory));
  expect((await restarted.execute({ action: 'get', scope: 'canal-a', id: saved.id })).note.body).toContain('contraste alto');
  expect((await restarted.execute({ action: 'search', scope: 'canal-b', kind: 'preference' })).items).toEqual([]);
  await expect(restarted.execute({ action: 'get', scope: 'canal-b', id: saved.id })).rejects.toMatchObject({ code: 'KNOWLEDGE_NOT_FOUND' });
});

test('não grava preferência suposta, não perde edição manual e rejeita travessia e escopo alheio', async () => {
  const memory = await vault();
  await expect(memory.execute({ ...preference, userConfirmed: false })).rejects.toMatchObject({ code: 'PREFERENCE_UNCONFIRMED' });
  const saved = await memory.execute(preference);
  await expect(memory.execute(preference)).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  const file = path.join(memory.directory, saved.id + '.md');
  await writeFile(file, '# Mudança no Obsidian\n\nTexto revisado manualmente.');
  await expect(memory.execute({ ...preference, expectedRevision: saved.revision })).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  const changed = (await memory.execute({ action: 'get', scope: 'canal-a', id: saved.id })).note;
  expect(changed.title).toBe('Mudança no Obsidian');
  expect((await memory.execute({ ...preference, expectedRevision: changed.revision })).saved).toBe(true);
  await expect(memory.execute({ ...preference, id: '../segredo' })).rejects.toMatchObject({ code: 'KNOWLEDGE_INVALID' });
  await expect(memory.execute({ ...preference, id: 'outra', links: ['canal-b--segredo'] })).rejects.toMatchObject({ code: 'KNOWLEDGE_INVALID' });
  if (process.platform !== 'win32') {
    const outside = path.join(path.dirname(memory.directory), 'private.md');
    await writeFile(outside, 'segredo');
    await symlink(outside, path.join(memory.directory, 'global--externo.md'));
    await expect(memory.execute({ action: 'get', id: 'global--externo' })).rejects.toMatchObject({ code: 'KNOWLEDGE_NOT_FOUND' });
  }
});

test('API local real e MCP compacto compartilham a memória e retornam erros acionáveis', async () => {
  const memory = await vault();
  const root = path.dirname(memory.directory);
  const http = createContentLabServer({ dataDirectory: root, application: { dataDirectory: root }, staticDirectory: path.join(root, 'dist') });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + http.address().port;
  const fetchReal = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, ...args) => fetchReal(String(url).replace(/^http:\/\/127\.0\.0\.1:\d+/, base), ...args));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const mcp = createMcpServer({ compact: true });
  await mcp.connect(serverSide);
  const client = new Client({ name: 'memory', version: '1' });
  await client.connect(clientSide);
  try {
    expect((await client.listTools()).tools.map(t => t.name)).toContain('motion_knowledge');
    const call = async args => client.callTool({ name: 'motion_knowledge', arguments: args });
    expect(JSON.parse((await call({ action: 'search', query: '3d' })).content[0].text).items.length).toBeGreaterThan(0);
    const save = JSON.parse((await call(preference)).content[0].text);
    expect(save.saved).toBe(true);
    expect((await memory.execute({ action: 'get', scope: 'canal-a', id: save.id })).note.title).toBe('Estilo claro');
    const rejected = await call({ action: 'get', scope: 'canal-b', id: save.id });
    expect(rejected.isError).toBe(true);
    expect(JSON.parse(rejected.content[0].text).code).toBe('KNOWLEDGE_NOT_FOUND');
    const blocked = await fetchReal(base + '/api/v1/motion/knowledge', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://outside.example', 'x-contentlab-client': '1' }, body: JSON.stringify(preference) });
    expect(blocked.status).toBe(403);
  } finally { await client.close(); await new Promise(resolve => http.close(resolve)); }
});
