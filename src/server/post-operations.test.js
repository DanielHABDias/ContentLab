// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { mkdtemp, rm, readFile, readdir, stat, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const state = vi.hoisted(() => ({ project: null }));
vi.mock('./project-registry.js', async original => ({ ...await original(), readProjectDirectory: async () => { if (!state.project) throw new Error('Projeto não existe'); return state.project; } }));
const { PostOperations } = await import('./post-operations.js');

let shade = 0;
const makeImage = (file, size = '640x360') => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${size},hue=h=${(shade += 37)}`, '-frames:v', '1', file]);
const makeApp = dir => ({ dataDirectory: dir, requireFeature: async () => {}, resolveMediaPath: async item => item.uri, trash: { trash: async directory => { await rm(directory, { recursive: true, force: true }); } }, opener: { reveal: vi.fn(async () => {}) } });

test('post sem projeto de vídeo: biblioteca própria, direitos, geração por pacote, legenda, prévias, defasagem e exclusão', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'contentlab-postop-'));
  try {
    state.project = null;
    const sources = ['batman-1940', 'joker-cena', 'goku'].map(name => { const file = path.join(dir, `${name}.png`); makeImage(file); return file; });
    const app = makeApp(dir); const ops = new PostOperations(app);
    const post = await ops.create({ name: 'Quiz do Batman', tipo: 'quiz' });
    expect(post.id).toBe('quiz-do-batman'); expect(post.path).toBe(path.join(dir, 'posts', 'quiz-do-batman'));
    const first = await ops.importMedia({ id: post.id, sources: [sources[0], sources[1]], rights: 'owned' });
    expect(first).toMatchObject({ imported: 2, failed: 0 }); expect(first.media[0].metadata).toMatchObject({ width: 640, height: 360 });
    const pending = await ops.importMedia({ id: post.id, sources: [sources[2], path.join(dir, 'nao-existe.png'), path.join(dir, 'x.txt')] });
    expect(pending).toMatchObject({ imported: 1, failed: 2 }); expect(pending.media.find(item => item.name === 'goku.png').rights).toBe('pending');
    const again = await ops.importMedia({ id: post.id, sources: [sources[0]], rights: 'licensed' });
    expect(again).toMatchObject({ imported: 0, updated: 1 });
    const [a, b, c] = first.media.map(item => item.id).concat(pending.media.at(-1).id);
    const bad = { tipo: 'quiz', pergunta: 'Quem?', opcoes: [{ texto: 'Um', correta: true, midia: a }, { texto: 'Dois', midia: c }] };
    await expect(ops.generate({ id: post.id, ...bad })).rejects.toMatchObject({ code: 'RIGHTS_PENDING' });
    expect((await ops.get({ id: post.id })).conteudo).toEqual({});
    await ops.save({ id: post.id, mediaRights: { [c]: 'authorized' } });
    const result = await ops.generate({ id: post.id, ...bad, gabarito: 'Um.', legenda: 'Comenta', hashtags: ['quiz'] });
    const root = path.join(dir, 'posts', 'quiz-do-batman', 'output');
    expect(result.pasta).toBe(root); expect(result.postId).toBe('quiz-do-batman');
    expect((await readdir(path.join(root, 'pacote-youtube'))).sort()).toEqual(['opcao-A.png', 'opcao-B.png', 'pergunta.png', 'texto-youtube.txt']);
    expect(await readdir(path.join(root, 'pacote-instagram-facebook'))).toHaveLength(3);
    expect(await readFile(path.join(root, 'legenda.txt'), 'utf8')).toMatch(/#quiz[\s\S]*A\) Um/);
    expect(result.phonePreviews).toHaveLength(6); expect((await readFile(result.phonePreviews[0])).readUInt32BE(16)).toBe(320);
    expect((await stat(path.join(root, 'pacote-youtube', 'opcao-A.png'))).size).toBeGreaterThan(10_000);
    const detail = await ops.get({ id: post.id });
    expect(detail.generated.pacotes.map(pack => pack.nome)).toEqual(['YouTube (nativo)', 'Instagram e Facebook (imagens)']); expect(detail.stale).toBe(false); expect(detail.legendaTexto).toMatch(/Comenta/);
    expect(detail.generated.pacotes[0].arquivos[0].url).toMatch(/^\/api\/v1\/posts\/file\?id=quiz-do-batman&area=output&name=pacote-youtube/);
    await ops.save({ id: post.id, conteudo: { ...detail.conteudo, legenda: 'Outra' } });
    expect((await ops.get({ id: post.id })).stale).toBe(true);
    expect(await ops.file({ id: post.id, area: 'output', name: 'pacote-youtube/opcao-A.png' })).toMatchObject({ contentType: 'image/png' });
    await expect(ops.file({ id: post.id, area: 'output', name: '../post.json' })).rejects.toMatchObject({ code: 'FORBIDDEN_PATH' });
    const removed = await ops.removeMedia({ id: post.id, mediaId: a }); expect(removed.detached).toBe(1); expect(removed.conteudo.opcoes[0].midia).toBeUndefined();
    expect((await ops.list()).posts).toMatchObject([{ id: 'quiz-do-batman', name: 'Quiz do Batman', generatedCount: 6 }]);
    await ops.reveal({ id: post.id, folder: 'output' }); expect(app.opener.reveal).toHaveBeenCalledWith(root);
    expect((await ops.save({ id: post.id, name: 'Renomeado' })).name).toBe('Renomeado');
    await ops.remove({ id: post.id }); expect((await ops.list()).posts).toEqual([]);
    await expect(ops.get({ id: 'nada' })).rejects.toMatchObject({ code: 'POST_NOT_FOUND' });
  } finally { await rm(dir, { recursive: true, force: true }); }
}, 300_000);

test('MCP sem postId cria o post; com path vincula o projeto de vídeo (thumbnail da divulgação) e a imagem do projeto pode ser copiada', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'contentlab-postop-'));
  try {
    const thumb = path.join(dir, 'thumb.png'); makeImage(thumb, '1280x720'); const cena = path.join(dir, 'cena.png'); makeImage(cena);
    state.project = { title: 'Vídeo do Batman', media: [{ id: 'thumb-a', kind: 'image', role: 'thumbnail', rights: 'owned', name: 'thumb.png', uri: thumb }, { id: 'cena-1', kind: 'image', role: 'content', rights: 'licensed', obra: 'filme', name: 'cena.png', uri: cena }], creative: { packaging: { thumbnailA: 'thumb-a', titleA: 'Por que o Batman perdeu' } } };
    const ops = new PostOperations(makeApp(dir));
    const result = await ops.generateOrCreate({ path: path.join(dir, 'projeto'), tipo: 'divulgacao', nome: 'Divulgação Batman', titulo: 'Batman *perdeu*' });
    expect(result.postId).toBe('divulgacao-batman'); expect((await readdir(result.pasta)).sort()).toEqual(['01-divulgacao.png']);
    expect(result.post.link).toMatchObject({ title: 'Vídeo do Batman' });
    const copied = await ops.importMedia({ id: result.postId, fromProject: { path: path.join(dir, 'projeto'), mediaIds: ['cena-1', 'thumb-a', 'nada'] } });
    expect(copied).toMatchObject({ imported: 2, failed: 1 }); expect(copied.media.find(item => item.name === 'cena.png')).toMatchObject({ rights: 'licensed', obra: 'filme', source: { type: 'project' } });
    state.project = null;
    await expect(ops.generate({ id: result.postId })).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
    await ops.save({ id: result.postId, link: null });
    await expect(ops.generate({ id: result.postId })).rejects.toThrow(/thumbnail|imagem/i);
    await expect(ops.create({ name: '  ' })).rejects.toThrow(/nome/);
  } finally { await rm(dir, { recursive: true, force: true }); }
}, 300_000);
