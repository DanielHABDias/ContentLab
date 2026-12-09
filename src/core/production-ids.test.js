import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { ProductionIds, formatProductionId, titleNumber } from './production-ids.js';

const roots = [];
const tmp = async () => { const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-ids-')); roots.push(root); return root; };
afterEach(async () => Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))));

test('formata VD_ para longo e SH_ para Short com 4 dígitos', () => {
  expect(formatProductionId('long', 3)).toBe('VD_0003');
  expect(formatProductionId('short', 4)).toBe('SH_0004');
  expect(formatProductionId('custom', 12)).toBe('VD_0012');
});

test('lê o número que abre o título', () => {
  expect(titleNumber('001 — Doutor Destino')).toBe(1);
  expect(titleNumber(' 12 – Outro')).toBe(12);
  expect(titleNumber('7 - Hífen')).toBe(7);
  expect(titleNumber('Short — sem número')).toBeNull();
  expect(titleNumber('12345 — cinco dígitos')).toBeNull();
  expect(titleNumber('000 — zero')).toBeNull();
  expect(titleNumber('VD_0015 — Rótulo do Drive')).toBe(15);
});

test('uma sequência só entre longos e Shorts, idempotente por projeto', async () => {
  const ids = new ProductionIds(await tmp());
  expect(await ids.assign({ projectId: 'a_long', type: 'long' })).toBe('VD_0001');
  expect(await ids.assign({ projectId: 'a_short', type: 'short' })).toBe('SH_0002');
  expect(await ids.assign({ projectId: 'b_long', type: 'long' })).toBe('VD_0003');
  expect(await ids.assign({ projectId: 'a_short', type: 'short' })).toBe('SH_0002');
});

test('duas criações simultâneas nunca recebem o mesmo número (mesmo com duas instâncias)', async () => {
  const root = await tmp();
  const [one, two] = [new ProductionIds(root), new ProductionIds(root)];
  const results = await Promise.all(Array.from({ length: 24 }, (_, index) => (index % 2 ? one : two).assign({ projectId: `projeto_${index}`, type: index % 3 ? 'long' : 'short' })));
  const numbers = results.map(id => Number(id.slice(3)));
  expect(new Set(numbers).size).toBe(24);
  expect(Math.max(...numbers)).toBe(24);
  expect((await readdir(root)).filter(name => name.includes('.tmp') || name.endsWith('.lock'))).toEqual([]);
});

test('número emitido nunca é reutilizado, mesmo se o projeto sumir', async () => {
  const root = await tmp();
  const ids = new ProductionIds(root);
  await ids.assign({ projectId: 'um', type: 'long' });
  await ids.assign({ projectId: 'dois', type: 'long' });
  // o projeto "dois" foi apagado do disco: a entrada continua no contador
  expect(await new ProductionIds(root).assign({ projectId: 'tres', type: 'long' })).toBe('VD_0003');
  expect(JSON.parse(await readFile(path.join(root, 'production-counter.json'), 'utf8')).last).toBe(3);
});

test('trava abandonada por processo morto é recuperada', async () => {
  const root = await tmp();
  await writeFile(path.join(root, 'production-counter.json.lock'), JSON.stringify({ pid: 2 ** 22 + 12345, at: Date.now() }));
  expect(await new ProductionIds(root).assign({ projectId: 'x', type: 'long' })).toBe('VD_0001');
});

test('migração: assume o número do título e dá os menores livres aos demais, em ordem de criação', async () => {
  const ids = new ProductionIds(await tmp());
  const result = await ids.reconcile([
    { projectId: 'short_b', type: 'short', title: 'Short — B', createdAt: '2026-12-04T10:07:47.500Z' },
    { projectId: 'longo_2', type: 'long', title: '002 — Segundo', createdAt: '2026-12-04T11:00:00Z' },
    { projectId: 'sem_numero', type: 'short', title: 'CTA padrão', createdAt: '2026-12-04T10:00:00Z' },
    { projectId: 'longo_1', type: 'long', title: '001 — Primeiro', createdAt: '2026-12-02T18:00:00Z' },
    { projectId: 'repetido', type: 'long', title: '001 — Repetido', createdAt: '2026-12-09T00:00:00Z' },
  ]);
  expect(Object.fromEntries(result)).toEqual({ longo_1: 'VD_0001', longo_2: 'VD_0002', sem_numero: 'SH_0003', short_b: 'SH_0004', repetido: 'VD_0005' });
  // depois: nada é renumerado e o contador segue do maior
  expect((await ids.reconcile([{ projectId: 'longo_1', type: 'long', title: '009 — mudou o título', createdAt: '' }])).get('longo_1')).toBe('VD_0001');
  expect(await ids.assign({ projectId: 'novo', type: 'long' })).toBe('VD_0006');
});

test('título com número alto é assumido e o contador segue dele', async () => {
  const ids = new ProductionIds(await tmp());
  const result = await ids.reconcile([{ projectId: 'a', type: 'long', title: '010 — Dez', createdAt: '1' }, { projectId: 'b', type: 'short', title: 'Short', createdAt: '2' }]);
  expect(Object.fromEntries(result)).toEqual({ a: 'VD_0010', b: 'SH_0001' });
  expect(await ids.assign({ projectId: 'c', type: 'long' })).toBe('VD_0011');
});

test('rekey acompanha a mudança de pasta sem número novo', async () => {
  const ids = new ProductionIds(await tmp());
  await ids.assign({ projectId: 'antigo', type: 'long' });
  expect(await ids.rekey('antigo', 'novo_nome')).toBe(true);
  expect(await ids.get('novo_nome')).toBe('VD_0001');
  expect(await ids.get('antigo')).toBeNull();
});

test('contador corrompido falha alto, sem sobrescrever', async () => {
  const root = await tmp();
  await writeFile(path.join(root, 'production-counter.json'), '{ quebrado');
  await expect(new ProductionIds(root).assign({ projectId: 'x', type: 'long' })).rejects.toThrow(/ilegível/);
  expect(await readFile(path.join(root, 'production-counter.json'), 'utf8')).toBe('{ quebrado');
});

test('advanceTo sobe o contador até o número da planilha, nunca baixa e o próximo passa dele', async () => {
  const ids = new ProductionIds(await tmp());
  expect(await ids.advanceTo(15)).toBe(15);
  expect(await ids.advanceTo(4)).toBe(15);
  expect(await ids.assign({ projectId: 'a', type: 'long' })).toBe('VD_0016');
  await expect(ids.advanceTo(-1)).rejects.toThrow('inválido');
});
