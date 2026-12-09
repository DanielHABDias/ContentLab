import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { ProjectStore } from '../core/project-store.js';
import { createWorkflow } from '../core/workflow.js';
import { ProjectRegistry } from './project-registry.js';
import { readFile } from 'node:fs/promises';

const roots = [];
afterEach(async () => Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))));

function project(id, title = 'Real') {
  return { schema: 'contentlab-project-v1', id, title, type: 'long', aspectRatio: '16:9', mode: 'review', revision: 1, stages: createWorkflow(), media: [], timeline: { schema: 'contentlab-timeline-v1', fps: 30, durationInFrames: 300, aspectRatio: '16:9', safeArea: { top: .05, right: .05, bottom: .08, left: .05 }, tracks: [] } };
}

test('lista projetos reais e sinaliza caminhos inválidos sem removê-los do registro', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-registry-')); roots.push(root);
  const projects = path.join(root, 'projects');
  await new ProjectStore(projects).create(project('real_project'));
  const registry = new ProjectRegistry(path.join(root, 'data'));
  await registry.open(path.join(projects, 'real_project'));
  await mkdir(path.join(root, 'missing'));
  await writeFile(path.join(root, 'data', 'recent-projects.json'), JSON.stringify({ projects: [{ path: path.join(root, 'missing'), openedAt: '2026-01-01' }, { path: path.join(projects, 'real_project'), openedAt: '2026-01-02' }] }));
  expect(await registry.list()).toMatchObject([{ id: 'missing', status: 'invalid' }, { id: 'real_project', title: 'Real', status: 'ready', path: path.join(projects, 'real_project') }]);
  await registry.remove(path.join(root, 'missing'));
  expect(await registry.list()).toMatchObject([{ id: 'real_project' }]);
});

test('recusa pasta sem project.json válido', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-registry-invalid-')); roots.push(root);
  const registry = new ProjectRegistry(path.join(root, 'data'));
  await expect(registry.open(root)).rejects.toThrow();
});

test('descobre projetos fora dos recentes sem duplicar ou alterar o histórico', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-discovery-')); roots.push(root);
  const projects = path.join(root, 'projects');
  const store = new ProjectStore(projects);
  await store.create(project('opened_project', 'Aberto'));
  await store.create(project('new_short', 'Short novo'));
  const registry = new ProjectRegistry(path.join(root, 'data'), { scanRoots: () => [projects] });
  await registry.open(path.join(projects, 'opened_project'));
  const cards = await registry.list({ discover: true, withSize: false });
  expect(cards).toHaveLength(2);
  expect(cards.find(card => card.id === 'new_short')).toMatchObject({ title: 'Short novo', status: 'ready', openedAt: null });
  expect(await registry.list()).toHaveLength(1);
});

async function sample(projects, id, title, type, createdAt, publication) {
  const store = new ProjectStore(projects);
  await store.create({ ...project(id, title), type, ...(publication ? { publication } : {}) });
  // a data de criação vem do primeiro evento do histórico; reescreve para simular projetos antigos
  const history = path.join(projects, id, 'history.ndjson');
  const [first] = (await readFile(history, 'utf8')).trim().split('\n');
  await writeFile(history, `${JSON.stringify({ ...JSON.parse(first), at: createdAt })}\n`);
}

test('migração: os projetos existentes recebem IDs de produção sem mudar título, pasta ou project.json', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-migration-')); roots.push(root);
  const projects = path.join(root, 'projects');
  await sample(projects, 'projeto_001_doutor_destino', '001 — Doutor Destino', 'long', '2026-12-02T18:55:33Z');
  await sample(projects, 'projeto_002_capitao_america', '002 — Capitão América, o verdadeiro vilão?', 'long', '2026-12-04T11:10:31Z');
  await sample(projects, 'cta_padrao_dos_shorts_voz', 'CTA padrão dos Shorts (voz)', 'short', '2026-12-04T10:06:40Z');
  await sample(projects, 'short_cardapio', 'Short — O cardápio', 'short', '2026-12-04T10:07:47.502Z');
  await sample(projects, 'short_palavra', 'Short — A palavra', 'short', '2026-12-04T10:07:47.452Z');
  await sample(projects, 'short_cargo', 'Short — Quem tentou', 'short', '2026-12-04T10:07:47.368Z');
  const before = await Promise.all(['projeto_001_doutor_destino', 'short_cargo'].map(id => readFile(path.join(projects, id, 'project.json'), 'utf8')));
  const registry = new ProjectRegistry(path.join(root, 'data'), { scanRoots: () => [projects] });
  const cards = await registry.list({ discover: true, withSize: false });
  expect(Object.fromEntries(cards.map(card => [card.id, card.productionId]))).toEqual({
    projeto_001_doutor_destino: 'VD_0001', projeto_002_capitao_america: 'VD_0002',
    cta_padrao_dos_shorts_voz: 'SH_0003', short_cargo: 'SH_0004', short_palavra: 'SH_0005', short_cardapio: 'SH_0006',
  });
  expect(cards.find(card => card.id === 'projeto_001_doutor_destino').title).toBe('001 — Doutor Destino');
  // estável em nova leitura; project.json intacto; próxima criação segue do maior
  expect((await registry.list({ discover: true, withSize: false })).map(card => card.productionId)).toEqual(cards.map(card => card.productionId));
  expect(await Promise.all(['projeto_001_doutor_destino', 'short_cargo'].map(id => readFile(path.join(projects, id, 'project.json'), 'utf8')))).toEqual(before);
  expect(await registry.productionIds.assign({ projectId: 'novo_longo', type: 'long' })).toBe('VD_0007');
});

test('o cartão deriva agendado → publicado pela data de hoje injetada, sem gravar estado', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-schedule-')); roots.push(root);
  const projects = path.join(root, 'projects');
  await sample(projects, 'video_agendado', 'Vídeo agendado', 'long', '2026-12-01T00:00:00Z', { published: true, publishedAt: '2026-12-15', url: null });
  const dir = path.join(projects, 'video_agendado');
  const before = await readFile(path.join(dir, 'project.json'), 'utf8');
  const state = async today => { const registry = new ProjectRegistry(path.join(root, 'data'), { today: () => today }); await registry.open(dir); return (await registry.list({ withSize: false }))[0]; };
  expect(await state('2026-12-14')).toMatchObject({ published: true, publicationState: 'scheduled', publishedAt: '2026-12-15' });
  expect(await state('2026-12-15')).toMatchObject({ publicationState: 'published' });
  expect(await readFile(path.join(dir, 'project.json'), 'utf8')).toBe(before);
});
