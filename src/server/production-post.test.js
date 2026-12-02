// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { mkdtemp, rm, readFile, readdir, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const state = vi.hoisted(() => ({ project: null }));
vi.mock('./project-registry.js', async original => ({ ...await original(), readProjectDirectory: async () => state.project }));
const { ProductionOperations } = await import('./production-operations.js');

test('post: grava PNGs por pacote, legenda, texto do YouTube e prévias de 320 px; direitos pendentes bloqueiam', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'contentlab-postop-'));
  try {
    const media = ['a', 'b', 'c'].map(id => { const uri = path.join(dir, `${id}.png`); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360', '-frames:v', '1', uri]); return { id, kind: 'image', role: 'content', rights: id === 'c' ? 'pending' : 'owned', name: `${id}.png`, uri }; });
    state.project = { media, creative: { packaging: {} } };
    const app = { requireFeature: async () => {}, resolveMediaPath: async item => item.uri, dataDirectory: dir };
    const ops = new ProductionOperations(app);
    await expect(ops.post({ path: dir, tipo: 'enquete', pergunta: 'x?', opcoes: [{ texto: 'um', midia: 'a' }, { texto: 'dois', midia: 'c' }] })).rejects.toMatchObject({ code: 'RIGHTS_PENDING' });
    const result = await ops.post({ path: dir, tipo: 'quiz', nome: 'teste', pergunta: 'Qual?', opcoes: [{ texto: 'Um', correta: true }, { texto: 'Dois' }], gabarito: 'Um.', legenda: 'Comenta', hashtags: ['quiz'] });
    const root = path.join(dir, 'output', 'posts', 'teste');
    expect(result.pasta).toBe(root); expect(result.escolhasAutomaticas).toHaveLength(2);
    expect((await readdir(path.join(root, 'pacote-youtube'))).sort()).toEqual(['opcao-A.png', 'opcao-B.png', 'pergunta.png', 'texto-youtube.txt']);
    expect(await readdir(path.join(root, 'pacote-instagram-facebook'))).toHaveLength(3);
    expect(await readFile(path.join(root, 'legenda.txt'), 'utf8')).toMatch(/#quiz[\s\S]*A\) Um/);
    expect(result.phonePreviews).toHaveLength(6);
    const png = await readFile(result.phonePreviews[0]); expect(png.readUInt32BE(16)).toBe(320);
    expect((await stat(path.join(root, 'pacote-youtube', 'opcao-A.png'))).size).toBeGreaterThan(10_000);
  } finally { await rm(dir, { recursive: true, force: true }); }
}, 240_000);
