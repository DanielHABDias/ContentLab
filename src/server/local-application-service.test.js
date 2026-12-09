import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { LocalApplicationService } from './local-application-service.js';
import { PackageService } from '../package/package-service.js';

const roots = [];
afterEach(async () => Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))));

test('cria projeto real e o registra nos recentes', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-app-')); roots.push(root);
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data') });
  const created = await service.createProject({ title: 'Meu vídeo real', type: 'long', aspectRatio: '16:9', parentDirectory: path.join(root, 'workspace') });
  expect(created.project).toMatchObject({ id: 'meu_video_real', title: 'Meu vídeo real', revision: 1 });
  expect(await service.listProjects()).toMatchObject([{ id: 'meu_video_real', path: path.join(root, 'workspace', 'meu_video_real') }]);
});

test('cada projeto novo recebe um ID de produção único, numa sequência só entre longos e Shorts, e a cópia ganha outro', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-prodid-')); roots.push(root);
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data') });
  const parentDirectory = path.join(root, 'w');
  const [one, two, three] = await Promise.all([
    service.createProject({ title: 'Longo um', type: 'long', aspectRatio: '16:9', parentDirectory }),
    service.createProject({ title: 'Short dois', type: 'short', aspectRatio: '9:16', parentDirectory }),
    service.createProject({ title: 'Longo três', type: 'long', aspectRatio: '16:9', parentDirectory }),
  ]);
  const ids = [one, two, three].map(item => item.project.productionId);
  expect(new Set(ids.map(id => id.slice(3))).size).toBe(3);
  expect(ids.map(id => id.slice(3)).sort()).toEqual(['0001', '0002', '0003']);
  expect(two.project.productionId).toMatch(/^SH_000\d$/); expect(one.project.productionId).toMatch(/^VD_000\d$/);
  expect(one.card.productionId).toBe(one.project.productionId);
  const copy = await service.duplicateProject({ path: one.path });
  expect(copy.project.productionId).toBe('VD_0004');
  expect((await service.listProjects()).find(card => card.id === one.project.id).productionId).toBe(one.project.productionId);
});

test('guarda o modo de produção e deixa quem narra para a etapa Narração', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-flow-')); roots.push(root);
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data') });
  const created = await service.createProject({ title: 'Fluxo', type: 'long', aspectRatio: '16:9', mode: 'autonomous', narrationBy: 'creator', parentDirectory: path.join(root, 'w') });
  expect(created.project).toMatchObject({ mode: 'autonomous', narrationBy: 'creator' });
  const plain = await service.createProject({ title: 'Padrão', type: 'short', aspectRatio: '9:16', parentDirectory: path.join(root, 'w') });
  expect(plain.project).toMatchObject({ mode: 'review', narrationBy: null });
});

test('a voz de IA é recusada enquanto não houver perfil de voz gravado', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-voice-gate-')); roots.push(root);
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data') });
  await expect(service.createProject({ title: 'Com IA', type: 'long', aspectRatio: '16:9', narrationBy: 'ai', parentDirectory: path.join(root, 'w') }))
    .rejects.toMatchObject({ code: 'VOICE_PROFILE_REQUIRED' });
  const created = await service.createProject({ title: 'Sem escolha', type: 'long', aspectRatio: '16:9', parentDirectory: path.join(root, 'w') });
  await expect(service.runProjectAction({ path: created.path, baseRevision: created.project.revision, action: { type: 'project.update', narrationBy: 'ai' } }))
    .rejects.toMatchObject({ code: 'VOICE_PROFILE_REQUIRED' });
  const updated = await service.runProjectAction({ path: created.path, baseRevision: created.project.revision, action: { type: 'project.update', narrationBy: 'creator' } });
  expect(updated.project.narrationBy).toBe('creator');
});

test('cancelamento do seletor retorna null sem fingir sucesso', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-dialog-')); roots.push(root);
  const dialog = { chooseDirectory: async () => null, choosePackage: async () => null };
  const service = new LocalApplicationService({ dataDirectory: root, dialog });
  await expect(service.chooseDirectory({})).resolves.toEqual({ path: null });
  await expect(service.choosePackage({})).resolves.toEqual({ path: null });
});

test('importa pacote contentlab para um projeto real', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-import-')); roots.push(root);
  const sourceService = new LocalApplicationService({ dataDirectory: path.join(root, 'source-data') });
  const source = await sourceService.createProject({ title: 'Projeto empacotado', type: 'short', aspectRatio: '9:16' });
  const packagePath = path.join(root, 'project.contentlab');
  await new PackageService().exportContentLab(source.path, packagePath);
  const targetService = new LocalApplicationService({ dataDirectory: path.join(root, 'target-data') });
  const preview = await targetService.inspectPackage({ packagePath });
  expect(preview).toMatchObject({ format: 'contentlab', conflict: false, project: { id: 'projeto_empacotado' } });
  expect(preview.archiveSize).toBeGreaterThan(0); expect(preview.logicalSize).toBeGreaterThan(0);
  const imported = await targetService.importPackage({ packagePath });
  expect(imported.project).toMatchObject({ id: 'projeto_empacotado', title: 'Projeto empacotado' });
  expect(await targetService.listProjects()).toHaveLength(1);
  await expect(targetService.inspectPackage({ packagePath })).resolves.toMatchObject({ conflict: true });
  await expect(targetService.importPackage({ packagePath })).rejects.toMatchObject({ code: 'IMPORT_CONFLICT' });
});

test('persiste configuração, conteúdo criativo e workflow no mesmo núcleo', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-actions-')); roots.push(root);
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data') });
  let details = await service.createProject({ title: 'Operações', type: 'long', aspectRatio: '16:9' });
  details = await service.runProjectAction({ path: details.path, baseRevision: 1, action: { type: 'project.update', title: 'Operações persistidas', mode: 'autonomous' } });
  const creative = structuredClone(details.project.creative); creative.script.hook = 'Texto salvo em disco';
  details = await service.runProjectAction({ path: details.path, baseRevision: 2, action: { type: 'creative.update', creative } });
  details = await service.runProjectAction({ path: details.path, baseRevision: 3, action: { type: 'stage.request_changes', stageId: 'brief', reason: 'Aprimorar tese' } });
  expect(details.project).toMatchObject({ title: 'Operações persistidas', mode: 'autonomous', revision: 4, creative: { script: { hook: 'Texto salvo em disco' } } });
  expect(details.project.stages[0]).toMatchObject({ id: 'brief', state: 'changes_requested', revision: 1 });
  expect(details.history).toHaveLength(4);
});

test('importa mídia real, calcula hash e associa direitos ao projeto', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-project-media-')); roots.push(root);
  const source = path.join(root, 'tone.wav');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', source]);
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data') });
  const created = await service.createProject({ title: 'Com mídia', type: 'long', aspectRatio: '16:9' });
  const imported = await service.importMedia({ path: created.path, baseRevision: 1, source, rights: 'owned' });
  expect(imported.project.media[0]).toMatchObject({ kind: 'audio', rights: 'owned', sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(imported.mediaStatus).toEqual([{ id: imported.project.media[0].id, available: true }]);
});

test('operações recusam com DEPENDENCY_MISSING quando faltam dependências', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-gate-')); roots.push(root);
  const setup = { status: async () => ({ items: [{ id: 'ffmpeg', label: 'FFmpeg', ready: false }, { id: 'ffprobe', label: 'FFprobe', ready: true }] }) };
  const renderer = { render: async () => { throw new Error('não deveria renderizar'); } };
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data'), setup, renderer });
  const created = await service.createProject({ title: 'Bloqueado', type: 'long', aspectRatio: '16:9' });
  await expect(service.importMedia({ path: created.path, baseRevision: 1, source: '/qualquer.wav' })).rejects.toMatchObject({ code: 'DEPENDENCY_MISSING', details: { feature: 'media.import', missing: ['ffmpeg'] } });
  await expect(service.renderProject({ path: created.path, outputDirectory: path.join(root, 'out') })).rejects.toMatchObject({ code: 'DEPENDENCY_MISSING', message: expect.stringMatching(/FFmpeg/) });
  expect((await service.inspectProject(created.path)).project.media).toEqual([]);
});

test('enfileira render com preset válido, persiste e recusa proporção divergente', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-render-queue-app-')); roots.push(root); const dataDirectory = path.join(root, 'data');
  const setup = { status: async () => ({ items: [{ id: 'ffmpeg', label: 'FFmpeg', ready: true }, { id: 'ffprobe', label: 'FFprobe', ready: true }] }) };
  const renderer = { root: path.join(root, 'cache'), render: async (_project, { output, onProgress }) => { onProgress({ phase: 'rendering', progress: .5 }); await mkdir(path.dirname(output), { recursive: true }); await writeFile(output, 'video-validado'); return { status: 'completed', output }; } };
  const service = new LocalApplicationService({ dataDirectory, setup, renderer }); const created = await service.createProject({ title: 'Fila real', type: 'short', aspectRatio: '9:16' });
  const presets = await service.renderPresets({ path: created.path }); expect(presets.presets).toMatchObject([{ id: 'full-hd', width: 1080, height: 1920 }, { id: 'hd', width: 720, height: 1280 }]);
  await expect(service.enqueueRender({ path: created.path, outputDirectory: path.join(root, 'out'), aspectRatio: '16:9' })).rejects.toMatchObject({ code: 'INVALID_RENDER_PRESET' });
  const job = await service.enqueueRender({ path: created.path, outputDirectory: path.join(root, 'out'), presetId: 'hd' }); expect(await service.renderQueue.wait(job.id)).toMatchObject({ state: 'completed', presetId: 'hd', output: expect.stringMatching(/-hd\.mp4$/) });
  const restarted = new LocalApplicationService({ dataDirectory, setup, renderer }); expect((await restarted.listRenderJobs({ path: created.path })).jobs[0]).toMatchObject({ id: job.id, state: 'completed' });
});

test('sobre e diagnóstico mostra versões e esconde dados pessoais', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-about-')); roots.push(root);
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data') });
  await service.createProject({ title: 'Projeto secreto', type: 'long', aspectRatio: '16:9', parentDirectory: path.join(root, 'workspace') });
  const about = await service.about();
  expect(about.app).toMatchObject({ name: 'Content Lab', version: expect.stringMatching(/^\d+\.\d+\.\d+/) });
  expect(about.system.node).toBe(process.version);
  expect(about.nativeDialog).toHaveProperty('available');
  expect(about.projects.known).toBe(1);
  const text = JSON.stringify(about);
  expect(text).not.toContain('Projeto secreto');
  expect(text).not.toContain('projeto_secreto');
  if (root.startsWith(os.homedir())) expect(text).not.toContain(os.homedir());
});

test('fila global cancela todos sem iniciar os aguardando e limpa só o histórico', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-processing-queue-')); roots.push(root);
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data') });
  const project = await service.createProject({ title: 'Fila compartilhada', type: 'long', aspectRatio: '16:9' });
  let release; const hold = new Promise(resolve => { release = resolve; }); const started = [];
  const first = service.mediaOps.jobs.start({ kind: 'transcription', projectPath: project.path, label: 'Transcrição', run: async ({ signal }) => { started.push('first'); await new Promise(resolve => { if (signal.aborted) resolve(); else signal.addEventListener('abort', resolve, { once: true }); }); } });
  await new Promise(resolve => setTimeout(resolve, 10));
  const pending = service.mediaOps.jobs.start({ kind: 'voice.generate', projectPath: project.path, label: 'Voz', run: () => { started.push('pending'); return hold; } });
  const render = await service.renderQueue.enqueue({ id: project.project.id, revision: 1 }, { output: path.join(root, 'out.mp4') }, { projectPath: project.path });
  expect((await service.processingQueue()).jobs.filter(job => job.state === 'queued')).toHaveLength(2);
  expect(await service.cancelProcessingQueue()).toEqual({ cancelled: 3 }); release();
  await Promise.all([service.mediaOps.jobs.waitFor(first.id), service.mediaOps.jobs.waitFor(pending.id), service.renderQueue.wait(render.id)]);
  expect(started).toEqual(['first']);
  expect((await service.processingQueue()).jobs.every(job => job.state === 'cancelled')).toBe(true);
  expect((await service.clearProcessingHistory()).removed).toBe(3);
  expect((await service.processingQueue()).jobs).toEqual([]);
});

test('quatro envios simultâneos reservam arquivos diferentes sem executar em paralelo', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-render-reservations-')); roots.push(root);
  const setup = { status: async () => ({ items: [{ id: 'ffmpeg', ready: true }, { id: 'ffprobe', ready: true }] }) };
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data'), setup });
  const created = await service.createProject({ title: 'Vários renders', type: 'long', aspectRatio: '16:9' });
  service.workScheduler.pause();
  const jobs = await Promise.all(Array.from({ length: 4 }, () => service.enqueueRender({ path: created.path })));
  expect(jobs.every(job => job.state === 'queued')).toBe(true);
  expect(new Set(service.renderQueue.jobs.map(job => job.payload.options.output)).size).toBe(4);
  await service.cancelProcessingQueue(); service.workScheduler.resume();
  await Promise.all(jobs.map(job => service.renderQueue.wait(job.id)));
});
