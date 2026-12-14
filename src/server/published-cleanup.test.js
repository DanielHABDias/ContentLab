import { mkdtemp, mkdir, readFile, rm, writeFile, symlink, rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { createContentLabServer } from './http-server.js';
import { segmentCacheRoot, withProjectCacheLease } from '../render/project-cache-lease.js';

const resources = [];
const fileName = 'a'.repeat(64) + '.mp4';
const data = 'cache recriável';
afterEach(async () => {
  for (const { server, root } of resources.splice(0)) {
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-storage-http-'));
  const server = createContentLabServer({ dataDirectory: root, staticDirectory: path.join(root, 'dist') });
  resources.push({ root, server });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async (route, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-contentlab-client': '1' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const create = async (title, days) => {
    const { status, body } = await post('projects/create', { title, type: 'long', aspectRatio: '16:9', parentDirectory: path.join(root, 'projects') });
    expect(status).toBe(201);
    const card = body.card;
    if (days == null) return card;
    return (await post('projects/action', { path: card.path, baseRevision: card.revision, action: { type: 'publication.set', published: true, publishedAt: new Date(Date.now() - days * 86400000).toISOString() } })).body.card;
  };
  const cache = (card, task) => withProjectCacheLease(segmentCacheRoot(root), card.path, card.id, task);
  const seed = card => cache(card, dir => writeFile(path.join(dir, fileName), data));
  const preview = body => post('storage/published-preview', body || {});
  const clean = token => post('storage/published-cleanup', { token });
  return { root, post, create, cache, seed, preview, clean };
}

test.skipIf(process.platform !== 'linux')('limpa cache exclusivo confirmado e preserva publicação, entrega, rascunho e legado', async () => {
  const f = await fixture(), old = await f.create('Antigo', 8), fresh = await f.create('Recente', 2), scheduled = await f.create('Agendado', -10), draft = await f.create('Rascunho', null);
  for (const card of [old, fresh, scheduled, draft]) await f.seed(card);
  const output = path.join(old.path, 'entrega.mp4'), legacy = path.join(f.root, 'render', 'motion-incremental-v1');
  await writeFile(output, 'entrega');
  await mkdir(legacy, { recursive: true }); await writeFile(path.join(legacy, fileName), 'legado');
  const oldProject = await readFile(path.join(old.path, 'project.json'), 'utf8');
  expect((await f.preview({ days: 10 })).body.projects).toEqual([]);
  expect((await f.preview({ days: 1 })).body.projects.map(r => r.name).sort()).toEqual(['Antigo', 'Recente']);
  const { body } = await f.preview();
  expect(body.projects).toMatchObject([{ name: 'Antigo', count: 1, bytes: Buffer.byteLength(data) }]);
  expect((await f.clean()).status).toBe(409);
  await f.cache(old, dir => expect(readFile(path.join(dir, fileName), 'utf8')).resolves.toBe(data));
  expect((await f.clean(body.token)).body).toEqual({ count: 1, bytes: Buffer.byteLength(data), ignored: [] });
  expect((await f.clean(body.token)).status).toBe(409);
  expect(await readFile(output, 'utf8')).toBe('entrega');
  expect(await readFile(path.join(legacy, fileName), 'utf8')).toBe('legado');
  expect(await readFile(path.join(old.path, 'project.json'), 'utf8')).toBe(oldProject);
  for (const card of [fresh, scheduled, draft]) await f.cache(card, dir => expect(readFile(path.join(dir, fileName), 'utf8')).resolves.toBe(data));
});

test.skipIf(process.platform !== 'linux')('confirmação desatualizada, render ativo e links não removem arquivos', async () => {
  const f = await fixture(), old = await f.create('Antigo', 8);
  await f.seed(old);
  let token = (await f.preview()).body.token;
  await f.cache(old, async dir => {
    const result = (await f.clean(token)).body;
    expect(result).toMatchObject({ count: 0, bytes: 0, ignored: [{ name: 'Antigo' }] });
    expect(await readFile(path.join(dir, fileName), 'utf8')).toBe(data);
  });
  token = (await f.preview()).body.token;
  await f.cache(old, dir => writeFile(path.join(dir, fileName), 'versão trocada'));
  expect((await f.clean(token)).body.bytes).toBe(0);
  token = (await f.preview()).body.token;
  await f.post('projects/action', { path: old.path, baseRevision: old.revision, action: { type: 'publication.set', published: false } });
  expect((await f.clean(token)).body.bytes).toBe(0);
  const updated = (await f.post('projects/action', { path: old.path, baseRevision: old.revision + 1, action: { type: 'publication.set', published: true, publishedAt: old.publishedAt } })).body.card;
  token = (await f.preview()).body.token;
  const original = path.join(f.root, 'original.mp4'); await writeFile(original, 'mídia original');
  const cachePath = await f.cache(updated, dir => import('node:fs/promises').then(fs => fs.realpath(dir)));
  await rename(cachePath, cachePath + '-original');
  await symlink(f.root, cachePath);
  expect((await f.clean(token)).body.bytes).toBe(0);
  expect(await readFile(original, 'utf8')).toBe('mídia original');
});
