import { fakeWordTranscriber } from '../test/transcription-fixture.js';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, copyFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { LocalApplicationService } from './local-application-service.js';
import { createContentLabServer } from './http-server.js';
import { measureAudio, scenesFromScript } from '../audio/narration-service.js';
import { mkdir, writeFile } from 'node:fs/promises';

const roots = [];
afterEach(async () => Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))));
const exists = target => stat(target).then(() => true, () => false);
const ALL = ['ffmpeg', 'ffprobe', 'zenity', 'yt-dlp', 'whisper-cli', 'whisper-large-v3', 'omnivoice-gguf', 'deepfilternet', 'silero-vad'];
const plan = { status: 'ready', device: 'cpu', threads: 4, memoryLimitBytes: 8 * 1024 ** 3, memoryGuard: 'none', reasons: [], estimate: { realtimeFactor: 30, source: 'medido' } };
function fakeSetup({ ready = ALL } = {}) {
  return { toolsDirectory: '/x', status: async () => ({ items: ALL.map(id => ({ id, label: id, ready: ready.includes(id) })) }), toolPath: async name => name, modelPath: () => '/x/model', jobs: () => [], voicePlan: async () => plan, recordCalibration: async () => {} };
}
/** Voz simulada: gera um tom com a duração aproximada da fala, respeitando cancelamento. */
function fakeVoice(calls, { delay = 0 } = {}) {
  return async () => ({ generate: async ({ text, profile, output, signal }) => {
    calls.push({ text, profile: profile.id });
    if (delay) await new Promise((resolve, reject) => { const timer = setTimeout(resolve, delay); signal?.addEventListener('abort', () => { clearTimeout(timer); reject(Object.assign(new Error('Cancelado'), { code: 'CANCELLED' })); }); });
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=300:duration=${Math.max(1, text.length / 15)}`, '-ar', '48000', '-ac', '1', '-y', output]);
    return { path: output };
  } });
}
async function setup({ ready, voice, transcriber = fakeWordTranscriber } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-narration-')); roots.push(root);
  const calls = [], cleaned = [];
  const voiceCleanup = async ({source,target}) => { cleaned.push(source); await copyFile(source,target); return {recipe:'automatic-voice-v1'}; };
  const service = new LocalApplicationService({ dataDirectory: path.join(root, 'data'), setup: fakeSetup({ ready }), transcriber, voice: voice || fakeVoice(calls), voiceCleanup });
  await service.updateSettings({baseRevision:0,voice:{mode:'omnivoice',privateTest:true}});
  const project = await service.createProject({ title: 'Narração', type: 'long', aspectRatio: '16:9' });
  return { root, service, project, calls, cleaned };
}
function tone(root, name, { frequency = 440, duration = 2, volume = 0.5 } = {}) {
  const file = path.join(root, name);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=${duration}`, '-af', `volume=${volume}`, '-ar', '44100', '-ac', '2', file]);
  return file;
}
async function writeScript(service, project, script) {
  const details = await service.inspectProject(project.path);
  await service.runProjectAction({ path: project.path, baseRevision: details.project.revision, action: { type: 'creative.update', creative: { ...details.project.creative, script: { ...details.project.creative.script, ...script } } } });
}

test('takes importados preservam o original e aceitam renomear, cortar, reordenar e excluir', async () => {
  const { root, service, project } = await setup();
  const a = tone(root, 'gancho.wav'); const b = tone(root, 'corpo.mp3', { frequency: 330, duration: 3 });
  const imported = await service.narrationImport({ path: project.path, sources: [a, b, path.join(root, 'ausente.wav')] });
  expect(imported).toMatchObject({ imported: 2, failed: 1 });
  let { narration } = await service.narrationState({ path: project.path });
  const [first, second] = narration.takes;
  expect(first).toMatchObject({ name: 'gancho', origin: 'import', durationSeconds: expect.closeTo(2, 1), trim: null });
  const store = path.join(project.path, 'narration');
  expect(await readFile(path.join(store, first.original))).toEqual(await readFile(a));
  expect(await measureAudio({}, path.join(store, first.file))).toMatchObject({ wav48kMono: true, sampleRate: 48000, channels: 1 });

  ({ narration } = await service.narrationUpdateTake({ path: project.path, baseRevision: narration.revision, takeId: first.id, name: 'Abertura', trim: { start: 0.5, end: 1.5 } }));
  expect(narration.takes[0]).toMatchObject({ name: 'Abertura', trim: { start: 0.5, end: 1.5 } });
  await expect(service.narrationUpdateTake({ path: project.path, baseRevision: narration.revision - 1, takeId: first.id, name: 'X' })).rejects.toMatchObject({ code: 'NARRATION_CONFLICT' });
  await expect(service.narrationUpdateTake({ path: project.path, baseRevision: narration.revision, takeId: first.id, trim: { start: 0, end: 9 } })).rejects.toThrow(/Corte inválido/);
  ({ narration } = await service.narrationReorder({ path: project.path, baseRevision: narration.revision, order: [second.id, first.id] }));
  expect(narration.takes.map(take => take.id)).toEqual([second.id, first.id]);
  ({ narration } = await service.narrationDeleteTake({ path: project.path, baseRevision: narration.revision, takeId: second.id }));
  expect(narration.takes).toHaveLength(1);
  expect(await exists(path.join(store, 'takes', second.id))).toBe(false);
  expect(await readFile(a)).toBeTruthy();
});

test('preview A/B e montagem tratada geram WAV 48 kHz mono medido e vinculado ao projeto', async () => {
  const { root, service, project } = await setup();
  await service.narrationImport({ path: project.path, sources: [tone(root, 'a.wav', { volume: 0.1, duration: 4 }), tone(root, 'b.wav', { frequency: 300, volume: 0.1, duration: 4 })] });
  const { narration } = await service.narrationState({ path: project.path });
  const ids = narration.takes.map(take => take.id);
  await service.narrationUpdateTake({ path: project.path, baseRevision: narration.revision, takeId: ids[0], trim: { start: 1, end: 3 } });
  const treatment = { pauseStyle: 'original', volumePercent: 100 };
  const preview = await service.narrationPreview({ path: project.path, takeIds: ids, treatment });
  expect(preview.original.measures.durationSeconds).toBeCloseTo(6, 0);
  expect(preview.treated.measures.integratedLufs).toBeCloseTo(preview.original.measures.integratedLufs, 1);
  const file = await service.narrationFile({ path: project.path, preview: preview.treated.file });
  expect(file.contentType).toBe('audio/wav');

  const job = await service.narrationAssemble({ path: project.path, takeIds: ids, treatment });
  const done = await service.mediaOps.jobs.waitFor(job.id);
  expect(done.state).toBe('completed');
  expect(done.result.measures).toMatchObject({ wav48kMono: true, durationSeconds: expect.closeTo(6, 0) });
  expect(done.result.measures.integratedLufs).toBeCloseTo(preview.treated.measures.integratedLufs, 1);
  expect(done.result.measures.truePeakDb).toBeLessThan(0);
  const media = (await service.inspectProject(project.path)).project.media;
  expect(media).toEqual([expect.objectContaining({ id: done.result.mediaId, kind: 'audio', rights: 'owned', name: 'Narração montada' })]);
  const state = await service.narrationState({ path: project.path });
  expect(state.narration.assembled).toMatchObject({ takeIds: ids, mediaId: done.result.mediaId, treatment });
});

test('gravação enviada pelo navegador vira take; perfil exige consentimento, texto e amostra válida', async () => {
  const { root, service, project } = await setup();
  const server = createContentLabServer({ application: service });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const body = await readFile(tone(root, 'mic.wav', { duration: 5 }));
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/narration/upload?path=${encodeURIComponent(project.path)}&name=mic.wav&origin=recording`, { method: 'POST', headers: { 'x-contentlab-client': '1' }, body });
    expect(response.status).toBe(201);
    const { take } = await response.json();
    expect(take).toMatchObject({ origin: 'recording', name: expect.stringMatching(/^Gravação/) });
    const base = { path: project.path, takeId: take.id, name: 'Minha voz', holder: 'Daniel', referenceText: 'Olá, este é o texto lido.' };
    await expect(service.voiceProfileCreate({ ...base, consent: false })).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    await expect(service.voiceProfileCreate({ ...base, consent: true, referenceText: ' ' })).rejects.toMatchObject({ code: 'REFERENCE_TEXT_REQUIRED' });
    const { profile } = await service.voiceProfileCreate({ ...base, consent: true });
    expect(profile).toMatchObject({ name: 'Minha voz', consent: { granted: true, holder: 'Daniel' }, durationSeconds: expect.closeTo(5, 0), model: expect.stringMatching(/^omnivoice-gguf/) });
    expect(profile.samplePath).toBeUndefined();
    await service.narrationImport({ path: project.path, sources: [tone(root, 'curto.wav', { duration: 1 })] });
    const short = (await service.narrationState({ path: project.path })).narration.takes.at(-1);
    await expect(service.voiceProfileCreate({ ...base, takeId: short.id, consent: true })).rejects.toThrow(/3 a 20 s/);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('voz clonada fica bloqueada sem OmniVoice instalado', async () => {
  const { root, service, project } = await setup({ ready: ALL.filter(id => id !== 'omnivoice-gguf') });
  await writeScript(service, project, { hook: 'Olá.' });
  const profile = await makeProfile(service, project, root);
  await expect(service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).rejects.toMatchObject({ code: 'DEPENDENCY_MISSING' });
});

test('gera por cena em fila, reaproveita cache e só refaz cenas cujo texto mudou', async () => {
  const { root, service, project, calls } = await setup();
  await writeScript(service, project, { hook: 'Você já reparou nisso?', development: 'Primeiro ponto do vídeo.\n\nSegundo ponto do vídeo.', payoff: '', visual: 'Não narrar isto.' });
  expect(scenesFromScript((await service.inspectProject(project.path)).project.creative.script).map(scene => scene.id)).toEqual(['hook-1', 'development-1', 'development-2']);
  const profile = await makeProfile(service, project, root);
  let done = await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id);
  expect(done).toMatchObject({ state: 'completed', result: { generated: 3, cached: 0 }, progress: { done: 3, total: 3 } });
  done = await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id);
  expect(done.result).toMatchObject({ generated: 0, cached: 3 });
  expect(calls).toHaveLength(3);

  await writeScript(service, project, { development: 'Primeiro ponto do vídeo.\n\nSegundo ponto, reescrito.' });
  let state = await service.narrationState({ path: project.path });
  expect(state.narration.takes.filter(take => take.stale).map(take => take.sceneId)).toEqual(['development-2']);
  expect(state.scenes.find(scene => scene.id === 'development-2').generated[profile.id]).toBeNull();
  done = await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id);
  expect(done.result).toMatchObject({ generated: 1, cached: 2 });
  expect(calls.at(-1).text).toBe('Segundo ponto, reescrito.');
  state = await service.narrationState({ path: project.path });
  expect(state.narration.takes.filter(take => take.origin === 'generated')).toHaveLength(4);
  expect(state.narration.takes.filter(take => take.origin === 'generated').every(take => take.durationSeconds > 0.5)).toBe(true);
});

test('cenas com o mesmo texto: gerar uma não marca as outras e o áudio é reaproveitado', async () => {
  const { root, service, project, calls } = await setup();
  await writeScript(service, project, { hook: 'Teste.', development: 'Teste.', payoff: 'Teste.' });
  const profile = await makeProfile(service, project, root);
  await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id, sceneIds: ['hook-1'] })).id);
  let state = await service.narrationState({ path: project.path });
  expect(state.scenes.map(scene => Boolean(scene.generated[profile.id]))).toEqual([true, false, false]);
  const done = await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id);
  expect(done.result).toMatchObject({ generated: 0, cached: 3 });
  expect(done.progress).toMatchObject({ done: 3, total: 3, sceneId: null });
  expect(calls).toHaveLength(1);
  state = await service.narrationState({ path: project.path });
  const takes = state.narration.takes.filter(take => take.origin === 'generated');
  expect(takes.map(take => take.sceneId).sort()).toEqual(['development-1', 'hook-1', 'payoff-1']);
  expect(new Set(state.scenes.map(scene => scene.generated[profile.id])).size).toBe(3);
});

test('geração pode ser cancelada e não roda duas ao mesmo tempo', async () => {
  const calls = [];
  const { root, service, project } = await setup({ voice: fakeVoice(calls, { delay: 2000 }) });
  await writeScript(service, project, { hook: 'Uma cena longa o bastante.' });
  const profile = await makeProfile(service, project, root);
  const job = await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id });
  await expect(service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).rejects.toMatchObject({ code: 'VOICE_BUSY' });
  await new Promise(resolve => setTimeout(resolve, 100));
  service.cancelJob({ jobId: job.id });
  expect((await service.mediaOps.jobs.waitFor(job.id)).state).toBe('cancelled');
  expect((await service.narrationState({ path: project.path })).narration.takes.filter(take => take.origin === 'generated')).toHaveLength(0);
});

test('excluir perfil mostra relatório e remove takes gerados e a montagem que os usa', async () => {
  const { root, service, project } = await setup();
  await writeScript(service, project, { hook: 'Cena para apagar.' });
  const profile = await makeProfile(service, project, root);
  await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id);
  const state = await service.narrationState({ path: project.path });
  const generated = state.narration.takes.find(take => take.origin === 'generated');
  const assembled = await service.mediaOps.jobs.waitFor((await service.narrationAssemble({ path: project.path, takeIds: [generated.id], treatment: { aiDenoise: false, removeBreaths: false, trimPauses: false } })).id);
  expect(assembled.state).toBe('completed');

  const report = await service.voiceProfileReport({ profileId: profile.id });
  expect(report).toMatchObject({ takes: 1, projects: [{ path: project.path, assembled: true, mediaId: assembled.result.mediaId, takes: [{ id: generated.id }] }] });
  expect(report.bytes).toBeGreaterThan(1000);
  await expect(service.voiceProfileDelete({ profileId: profile.id })).rejects.toMatchObject({ code: 'CONFIRMATION_REQUIRED' });
  const result = await service.voiceProfileDelete({ profileId: profile.id, confirm: true });
  expect(result).toMatchObject({ deleted: true, failures: [] });
  const after = await service.narrationState({ path: project.path });
  expect(after.profiles.map(p=>p.kind)).toEqual(['design']);
  expect(after.narration.takes.map(take => take.origin)).toEqual(['import']);
  expect(after.narration.assembled).toBeNull();
  expect((await service.inspectProject(project.path)).project.media).toEqual([]);
  expect(await exists(path.join(project.path, 'narration', 'takes', generated.id))).toBe(false);
});

async function makeProfile(service, project, root) {
  await service.narrationImport({ path: project.path, sources: [tone(root, `amostra-${Date.now()}.wav`, { duration: 5 })] });
  const take = (await service.narrationState({ path: project.path })).narration.takes.at(-1);
  const { narration } = await service.narrationState({ path: project.path });
  await service.narrationUpdateTake({ path: project.path, baseRevision: narration.revision, takeId: take.id, name: 'Amostra' });
  const { profile } = await service.voiceProfileCreate({ path: project.path, takeId: take.id, name: 'Minha voz', holder: 'Daniel', consent: true, referenceText: 'Texto lido.' });
  return profile;
}

test('outra geração de voz em outro processo vivo bloqueia a nova', async () => {
  const { root, service, project } = await setup();
  await writeScript(service, project, { hook: 'Cena.' });
  const profile = await makeProfile(service, project, root);
  const lock = path.join(root, 'data', 'voices', '.generation');
  await mkdir(lock, { recursive: true });
  await writeFile(path.join(lock, '.contentlab.lock'), JSON.stringify({ pid: process.ppid, hostname: os.hostname(), operation: 'geração de voz', startedAt: '2026-11-11T00:00:00Z' }));
  await expect(service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).rejects.toMatchObject({ code: 'VOICE_BUSY' });
  await writeFile(path.join(lock, '.contentlab.lock'), JSON.stringify({ pid: 999999, hostname: os.hostname(), operation: 'geração de voz', startedAt: '2026-11-11T00:00:00Z' }));
  expect((await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id)).state).toBe('completed');
  expect(await exists(path.join(lock, '.contentlab.lock'))).toBe(false);
});

test('trocar o modo distingue os caches de voz e voltar ao padrão reaproveita seus takes', async () => {
  const { root, service, project } = await setup();
  await writeScript(service, project, { hook: 'Uma fala de teste.' });
  const profile = await makeProfile(service, project, root);
  const generate = async () => service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id);
  expect((await generate()).result.generated).toBe(1);
  await service.updateSettings({ baseRevision: 1, voice: { mode: 'omnivoice',privateTest:true,language:'English' } });
  let state = await service.narrationState({ path: project.path });
  expect(state.scenes[0].generated[profile.id]).toBeNull();
  expect(state.narration.takes.find(take => take.origin === 'generated').stale).toBe(true);
  expect((await generate()).result.generated).toBe(1);
  state = await service.narrationState({ path: project.path });
  expect(state.narration.takes.filter(take => take.origin === 'generated' && !take.stale)).toHaveLength(1);
  expect(state.narration.takes.find(take => take.origin === 'generated' && !take.stale).model).toMatch(/:en$/);
  await service.updateSettings({ baseRevision: 2, voice: { mode: 'omnivoice',privateTest:true,language:'Portuguese' } });
  expect((await generate()).result.cached).toBe(1);
  expect((await service.narrationState({ path: project.path })).narration.takes.filter(take => take.origin === 'generated')).toHaveLength(2);
});

test('motor único exige conexão local pronta', async () => {
  const { service } = await setup();
  await service.updateSettings({ baseRevision: 1, voice: { mode: 'omnivoice',privateTest:true,language:'English' } });
  service.setup.status = async () => ({ items: [...ALL.map(id => ({ id, label: id, ready: true })), { id: 'omnivoice-gguf', ready: false, selected: true }] });
  await expect(service.requireFeature('voice.synthetic')).rejects.toMatchObject({ code: 'DEPENDENCY_MISSING', details: { missing: ['omnivoice-gguf'] } });
});


test('roteiro em capítulos persiste e entrega só a fala ao gerador de voz, mantendo o cache após mover', async () => {
  const { root, service, project, calls } = await setup();
  const chapter = { id: 'origin', title: 'Título não narrado', blocks: [
    { id: 'speech', type: 'narration', title: 'Rótulo não narrado', text: 'Só esta fala.' },
    { id: 'clip', type: 'scene', title: '', text: 'Cena com som original.' },
    { id: 'visual', type: 'direction', title: '', text: 'Aproximar a câmera.' },
  ] };
  await writeScript(service, project, { hook: 'Legado não deve vazar.', chapters: [chapter], sources: 'Fonte não narrada.' });
  const profile = await makeProfile(service, project, root);
  let done = await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id);
  expect(done.state).toBe('completed');
  expect(calls.map(call => call.text)).toEqual(['Só esta fala.']);
  chapter.blocks.reverse(); chapter.title = 'Outro título';
  await writeScript(service, project, { chapters: [chapter] });
  done = await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id);
  expect(done.result).toMatchObject({ generated: 0, cached: 1 });
  const reopened = await service.inspectProject(project.path);
  expect(reopened.project.creative.script.chapters[0].blocks[2].id).toBe('speech');
  await service.productionDeliverable({ path: project.path });
  const markdown = await readFile(path.join(project.path, 'output', 'entrega', 'roteiro.md'), 'utf8');
  expect(markdown).toContain('Cena com som original.');
  expect(markdown).toContain('Outro título');
});


test('montar narração não transcreve sozinha; a transcrição pedida expõe palavras paginadas', async () => {
  const { root, service, project } = await setup();
  const imported = await service.narrationImport({ path: project.path, sources: [tone(root, 'fala.wav', { duration: 1 })] });
  const assembled = await service.mediaOps.jobs.waitFor((await service.narrationAssemble({ path: project.path, takeIds: (await service.narrationState({ path: project.path })).narration.takes.map(take => take.id), treatment: { aiDenoise: false, removeBreaths: false, trimPauses: false } })).id);
  expect(assembled).toMatchObject({ state: 'completed', result: { transcription: { status: 'pending', words: 0 } } });
  expect(service.mediaOps.jobs.list({ projectPath: project.path }).some(job => job.kind === 'transcription')).toBe(false);
  const started = await service.productionTranscribeNarration({ path: project.path });
  expect((await service.mediaOps.jobs.waitFor(started.jobId)).state).toBe('completed');
  const details = await service.inspectProject(project.path);
  expect(details.project.narrationMediaId).toBe(assembled.result.mediaId);
  expect(details.project.media.find(item => item.id === assembled.result.mediaId).transcript).toMatchObject({ model: 'whisper-large-v3', words: 3 });
  const first = await service.productionNarrationTranscript({ path: project.path, limit: 2 });
  expect(first).toMatchObject({ model: 'whisper-large-v3', total: 3, nextOffset: 2, words: [{ text: 'Fala', start: 0, end: 0.3 }, { text: 'de', start: 0.3, end: 0.45 }] });
  expect(await service.productionNarrationTranscript({ path: project.path, offset: 2 })).toMatchObject({ nextOffset: null, words: [{ text: 'teste.', start: 0.45, end: 0.8 }] });
  const retry = await service.productionTranscribeNarration({ path: project.path });
  expect(retry.status).toBe('unchanged');
  const current = await service.inspectProject(project.path);
  await service.runProjectAction({ path: project.path, baseRevision: current.project.revision, action: { type: 'media.transcript.set', mediaId: assembled.result.mediaId, transcript: null } });
  expect((await service.narrationState({ path: project.path })).transcription.status).toBe('pending');
  await service.productionTranscribeNarration({ path: project.path });
  expect((await service.narrationState({ path: project.path })).transcription.status).toBe('ready');
});

test('falha de transcrição preserva o áudio aprovado, bloqueia conclusão da edição e permite retomar', async () => {
  let fail = true;
  const transcriber = async () => ({ transcribe: async (...args) => { if (fail) throw new Error('Falha de teste no Whisper'); return (await fakeWordTranscriber()).transcribe(...args); } });
  const { root, service, project } = await setup({ transcriber });
  const imported = await service.narrationImport({ path: project.path, sources: [tone(root, 'fala.wav', { duration: 1 })] });
  const done = await service.mediaOps.jobs.waitFor((await service.narrationAssemble({ path: project.path, takeIds: (await service.narrationState({ path: project.path })).narration.takes.map(take => take.id), treatment: { aiDenoise: false, removeBreaths: false, trimPauses: false } })).id);
  expect(done.state).toBe('completed');
  const firstTry = await service.productionTranscribeNarration({ path: project.path });
  expect((await service.mediaOps.jobs.waitFor(firstTry.jobId)).state).toBe('failed');
  let state = await service.narrationState({ path: project.path });
  expect(state.narration.assembled.mediaId).toBeTruthy();
  expect(state.transcription.status).toBe('failed');
  const details = await service.inspectProject(project.path);
  const creative = { ...details.project.creative, brief: { thesis: 'Tese', audience: 'Público', promise: 'Promessa', notes: '' }, packaging: { ...details.project.creative.packaging, titleA: 'Título' }, script: { ...details.project.creative.script, hook: 'Abertura', development: 'Corpo', payoff: 'Final' } };
  let current = await service.runProjectAction({ path: project.path, baseRevision: details.project.revision, action: { type: 'creative.update', creative } });
  for (const stageId of ['brief', 'packaging', 'script', 'media']) {
    current = await service.runProjectAction({ path: project.path, baseRevision: current.project.revision, action: { type: 'stage.approve', stageId, expectedRevision: current.project.stages.find(stage => stage.id === stageId).revision } });
  }
  expect(current.project.stages.find(stage => stage.id === 'narration').state).toBe('active');
  await expect(service.runProjectAction({ path: project.path, baseRevision: current.project.revision, action: { type: 'stage.approve', stageId: 'narration', expectedRevision: current.project.stages.find(stage => stage.id === 'narration').revision } })).rejects.toMatchObject({ code: 'WORDS_MISSING' });
  await expect(service.runProjectAction({ path: project.path, baseRevision: current.project.revision, action: { type: 'stage.approve', stageId: 'edit', expectedRevision: 0 } })).rejects.toMatchObject({ code: 'WORDS_MISSING' });
  await expect(service.productionNarrationTranscript({ path: project.path })).rejects.toMatchObject({ code: 'WORDS_MISSING' });
  fail = false;
  const retried = await service.productionTranscribeNarration({ path: project.path });
  expect((await service.mediaOps.jobs.waitFor(retried.jobId)).state).toBe('completed');
  state = await service.narrationState({ path: project.path });
  expect(state.transcription).toMatchObject({ status: 'ready', words: 3 });
  current = await service.inspectProject(project.path);
  const approved = await service.runProjectAction({ path: project.path, baseRevision: current.project.revision, action: { type: 'stage.approve', stageId: 'narration', expectedRevision: current.project.stages.find(stage => stage.id === 'narration').revision } });
  expect(approved.project.stages.find(stage => stage.id === 'edit').state).toBe('active');
  expect(state.narration.assembled.mediaId).toBe(details.project.narrationMediaId);
});

test('narração não fica pronta se o transcritor devolver somente trechos sem palavras', async () => {
  const transcriber = async () => ({ transcribe: async () => ({ json: { transcription: [{ text: 'Sem tempos por palavra', offsets: { from: 0, to: 1000 } }] }, srt: '' }) });
  const { root, service, project } = await setup({ transcriber });
  const imported = await service.narrationImport({ path: project.path, sources: [tone(root, 'fala.wav', { duration: 1 })] });
  const done = await service.mediaOps.jobs.waitFor((await service.narrationAssemble({ path: project.path, takeIds: (await service.narrationState({ path: project.path })).narration.takes.map(take => take.id), treatment: { aiDenoise: false, removeBreaths: false, trimPauses: false } })).id);
  expect(done.state).toBe('completed');
  const started = await service.productionTranscribeNarration({ path: project.path });
  expect(await service.mediaOps.jobs.waitFor(started.jobId)).toMatchObject({ state: 'failed', code: 'WORD_TIMESTAMPS_MISSING' });
  expect((await service.narrationState({ path: project.path })).transcription.status).toBe('failed');
});

test('salva cortes internos sem destruir o take, aplica no preview e invalida a montagem anterior', async () => {
  const { root, service, project } = await setup();
  const source = tone(root, 'continuo.wav', { duration: 4 });
  await service.narrationImport({ path: project.path, sources: [source] });
  const { narration } = await service.narrationState({ path: project.path }); const take = narration.takes[0];
  const original = await readFile(source);
  // Uma montagem já existente deve ser refeita depois de alterar seus cortes.
  const { NarrationStore } = await import('../audio/narration-service.js');
  const store = new NarrationStore(project.path);
  await store.mutate(narration.revision, value => { value.assembled = { takeIds: [take.id], file: 'assembled/old.wav' }; });
  const input = { path: project.path, baseRevision: narration.revision + 1, takeId: take.id, segments: [{ start: 0, end: 1 }, { start: 3, end: 4 }] };
  const updated = await service.narrationUpdateTake(input);
  expect(updated.narration.assembled.outdated).toBe(true);
  expect((await service.narrationState({ path: project.path })).narration.takes[0].segments).toEqual(input.segments);
  await expect(service.narrationUpdateTake(input)).rejects.toMatchObject({ code: 'NARRATION_CONFLICT' });
  const preview = await service.narrationPreview({ path: project.path, takeIds: [take.id], treatment: { aiDenoise: false, removeBreaths: false, trimPauses: false, compress: false, normalize: false } });
  expect(preview.original.measures.durationSeconds).toBeCloseTo(2, 2);
  expect(await readFile(source)).toEqual(original);
  expect(await readFile(path.join(project.path, 'narration', take.original))).toEqual(original);
  await expect(service.narrationUpdateTake({ ...input, baseRevision: updated.narration.revision, segments: [{ start: 0, end: 9 }] })).rejects.toThrow(/Trechos inválidos/);
  expect((await store.read()).revision).toBe(updated.narration.revision);
});


test('abrir pasta resolve o WAV final pelo projeto e recusa narração inexistente', async () => {
  const { root, service, project } = await setup();
  const revealed = [];
  service.opener = { reveal: async folder => { revealed.push(folder); } };
  const server = createContentLabServer({ application: service });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const reveal = () => fetch(`http://127.0.0.1:${server.address().port}/api/v1/narration/reveal`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-contentlab-client': '1' }, body: JSON.stringify({ path: project.path, file: '/tmp/ignorar.wav' }) });
  try {
    expect((await reveal()).ok).toBe(false);
    expect(revealed).toEqual([]);
    await service.narrationImport({ path: project.path, sources: [tone(root, 'fala.wav')] });
    const { narration } = await service.narrationState({ path: project.path });
    const job = await service.narrationAssemble({ path: project.path, takeIds: narration.takes.map(take => take.id), treatment: { aiDenoise: false, removeBreaths: false, trimPauses: false } });
    expect((await service.mediaOps.jobs.waitFor(job.id)).state).toBe('completed');
    const actual = await service.narrationFile({ path: project.path, assembled: true });
    const response = await reveal();
    expect(response.ok).toBe(true);
    expect(await response.json()).toEqual({ revealed: path.dirname(actual.file), file: actual.file });
    expect(revealed).toEqual([path.dirname(actual.file)]);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('live capture separates raw and cleaned float audio; assembly never denoises that voice twice', async () => {
  const { root, service, project, cleaned } = await setup();
  const input = path.join(root, 'dual.wav');
  execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','sine=frequency=220:duration=2','-f','lavfi','-i','sine=frequency=880:duration=2','-filter_complex','[0:a][1:a]amerge=inputs=2','-ar','48000','-c:a','pcm_f32le',input]);
  const { Readable } = await import('node:stream'); const data = await readFile(input);
  const uploaded = await service.narrationUpload({ path: project.path, name: 'gravacao.wav', capture: 'deepfilternet3-pcm-v1', stream: Readable.from([data]), size: data.length });
  expect(uploaded.take.capture).toBe('deepfilternet3-pcm-v1');
  const raw = await service.narrationFile({ path: project.path, takeId: uploaded.take.id, original: true });
  const clean = await service.narrationFile({ path: project.path, takeId: uploaded.take.id });
  expect(await measureAudio({}, raw.file)).toMatchObject({ codec: 'pcm_f32le', channels: 1, sampleRate: 48000 });
  expect(await measureAudio({}, clean.file)).toMatchObject({ codec: 'pcm_f32le', channels: 1, sampleRate: 48000, wav48kMono: true });
  // Compare channels decoded to float, verifying the stored original is exactly the raw input channel.
  const decoded = file => execFileSync('ffmpeg',['-v','error','-i',file,'-af','pan=mono|c0=c0','-f','f32le','-']);
  expect(decoded(raw.file)).toEqual(decoded(input));
  expect(uploaded.take.cleanup?.recipe).toBe('automatic-voice-v1');
  const job = await service.narrationAssemble({ path: project.path, takeIds: [uploaded.take.id], treatment: { aiDenoise: true, removeBreaths: false, trimPauses: false } });
  const done = await service.mediaOps.jobs.waitFor(job.id); expect(done).toMatchObject({ state: 'completed' });
  expect(cleaned).toEqual([raw.file]);
});

test('falas são geradas por perfil, reaproveitadas sem duplicar mídia e excluídas sem afetar os projetos', async () => {
  const { root, service, project, calls } = await setup();
  const profile = await makeProfile(service, project, root);
  const other = await makeProfile(service, project, root);
  await expect(service.voiceGenerateClip({ profileId: profile.id, name: 'CTA', text: ' ' })).rejects.toThrow('400 caracteres');
  const job = await service.voiceGenerateClip({ profileId: profile.id, name: ' CTA dos Shorts ', text: ' Vem ver o vídeo completo. ' });
  const done = await service.mediaOps.jobs.waitFor(job.id);
  expect(done).toMatchObject({ kind: 'voice.clip', state: 'completed', result: { profileId: profile.id, clip: { name: 'CTA dos Shorts', text: 'Vem ver o vídeo completo.' } } });
  const clip = done.result.clip;
  const studio = await service.voiceStudio();
  expect(studio.profiles.find(item => item.id === profile.id).clips).toEqual([clip]);
  expect(studio.profiles.find(item => item.id === other.id).clips).toEqual([]);
  await expect(service.voiceClipFile({ profileId: other.id, clipId: clip.id })).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(service.voiceClipFile({ profileId: profile.id, clipId: '../sample' })).rejects.toThrow('ID de fala inválido');
  const clipFile = await service.voiceClipFile({ profileId: profile.id, clipId: clip.id });
  expect(await measureAudio({}, clipFile.file)).toMatchObject({ wav48kMono: true });
  expect(calls).toEqual([{ text: clip.text, profile: profile.id }]);
  const input = { path: project.path, clipId: clip.id, profileId: profile.id };
  const imported = await service.voiceUseClip(input);
  expect(imported.status).toBe('imported');
  expect(await service.voiceUseClip(input)).toMatchObject({ status: 'duplicate', mediaId: imported.mediaId });
  await service.voiceDeleteClip(input);
  expect(await exists(clipFile.file)).toBe(false);
  const saved = (await service.inspectProject(project.path)).project;
  expect(saved.media).toEqual([expect.objectContaining({ role: 'content', name: clip.name })]);
  expect(await exists(saved.media[0].uri)).toBe(true);
});

test('migração do CTA mantém o WAV idêntico e não duplica nem regenera', async () => {
  const { root, service, project, calls } = await setup();
  const profile = await makeProfile(service, project, root);
  const text = 'Quer ver o vídeo completo? Falou!';
  await writeScript(service, project, { hook: text });
  const generated = await service.mediaOps.jobs.waitFor((await service.voiceGenerate({ privateTest:true, path: project.path, profileId: profile.id })).id);
  const takeId = generated.result.results[0].takeId;
  const job = await service.narrationAssemble({ path: project.path, takeIds: [takeId], treatment: { pauseStyle: 'original', volumePercent: 100 } });
  expect((await service.mediaOps.jobs.waitFor(job.id)).state).toBe('completed');
  const original = await service.narrationFile({ path: project.path, assembled: true });
  const input = { path: project.path, profileId: profile.id, name: 'CTA padrão dos Shorts' };
  const { clip } = await service.voiceAdoptClip(input);
  expect(clip.text).toBe(text);
  expect(await service.voiceAdoptClip(input)).toEqual({ clip });
  const migrated = await service.voiceClipFile({ profileId: profile.id, clipId: clip.id });
  expect(await readFile(migrated.file)).toEqual(await readFile(original.file));
  expect(calls).toHaveLength(1);
});

test('biblioteca grava o áudio já filtrado pelo microfone sem criar perfil, job de IA ou duplicata', async () => {
  const { root, service, project, calls, cleaned } = await setup({ ready: ['ffmpeg', 'ffprobe'] });
  const file = path.join(root, 'captura.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'aevalsrc=0.8*sin(2*PI*250*t)|0.1*sin(2*PI*450*t):s=48000:d=1', '-c:a', 'pcm_f32le', file]);
  const body = await readFile(file);
  const server = createContentLabServer({ application: service });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const api = 'http://127.0.0.1:' + server.address().port + '/api/v1/voice/';
    const upload = (recordingId, audio) => fetch(api + 'clip-record?' + new URLSearchParams({
      name: 'CTA gravada', capture: 'deepfilternet3-pcm-v2', recordingId,
    }), { method: 'POST', headers: { 'x-contentlab-client': '1' }, body: audio });
    const failed = await upload('11111111-2222-3333-4444-555555555554', Buffer.alloc(96));
    expect(failed.ok).toBe(false);
    expect((await service.voiceStudio()).recordedClips).toEqual([]);
    const edit = { segments: [{ start: .2, end: .7 }], treatment: { pauseStyle: 'original', volumePercent: 125 } };
    const query = new URLSearchParams({
      name: 'CTA revisada', capture: 'deepfilternet3-pcm-v2', recordingId: '11111111-2222-3333-4444-555555555556',
      treatment: JSON.stringify(edit.treatment), segments: JSON.stringify(edit.segments),
    });
    const post = { method: 'POST', headers: { 'x-contentlab-client': '1' }, body };
    const preview = await fetch(api + 'clip-preview?' + query, post);
    expect(preview.status).toBe(200);
    expect(preview.headers.get('x-audio-duration')).toBe('0.5');
    expect((await service.voiceStudio()).recordedClips).toEqual([]);
    const edited = await fetch(api + 'clip-record?' + query, post);
    expect(edited.status).toBe(201);
    const { clip: editedClip } = await edited.json();
    const editedWav = await service.voiceClipFile({ clipId: editedClip.id });
    expect(await readFile(editedWav.file)).toEqual(Buffer.from(await preview.arrayBuffer()));
    await service.voiceDeleteClip({ clipId: editedClip.id });

    const id = '11111111-2222-3333-4444-555555555555';
    const saved = await upload(id, body);
    expect(saved.status).toBe(201);
    const { clip } = await saved.json();
    expect(clip).toMatchObject({ origin: 'recording', name: 'CTA gravada', durationSeconds: 1 });
    expect(await (await upload(id, body)).json()).toEqual({ clip });
    expect(await service.voiceStudio()).toMatchObject({ profiles: [expect.objectContaining({kind:"design"})], recordedClips: [clip] });
    const downloaded = await fetch(api + 'clip-file?clip=' + clip.id);
    expect(downloaded.headers.get('content-type')).toBe('audio/wav');
    const expected = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-af', 'pan=mono|c0=c1', '-f', 'f32le', '-']);
    const recorded = await service.voiceClipFile({ clipId: clip.id });
    expect(execFileSync('ffmpeg', ['-v', 'error', '-i', recorded.file, '-f', 'f32le', '-'])).toEqual(expected);
    const result = await service.voiceUseClip({ path: project.path, clipId: clip.id });
    expect(result.status).toBe('imported');
    await service.voiceDeleteClip({ clipId: clip.id });
    expect((await service.voiceStudio()).recordedClips).toEqual([]);
    expect((await service.inspectProject(project.path)).project.media).toEqual([expect.objectContaining({ role: 'content', name: clip.name })]);
    expect(calls).toEqual([]);
    expect(cleaned).toEqual([]);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
