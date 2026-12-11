// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LocalApplicationService } from '../server/local-application-service.js';
import { createContentLabServer } from '../server/http-server.js';
import { downloadsDirectory } from './service.js';

const resources = [];
afterEach(async () => { for (const item of resources.splice(0)) { if (item.close) await new Promise(resolve => item.close(resolve)); else await rm(item, { recursive: true, force: true }); } });
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'face-service-')); resources.push(root);
  const source = path.join(root, 'photo.png'); const target = path.join(root, 'video.mp4');
  await writeFile(source, 'synthetic photo'); await writeFile(target, 'synthetic video');
  const adapter = { check: vi.fn(async runtime => ({ ...runtime, version: 'contentlab-aligned-v1' })), run: vi.fn(async ({ output, progress }) => { progress({ phase: 'Fixture', done: 50, total: 100 }); await writeFile(output, 'synthetic result'); }) };
  const media = { probe: vi.fn(async () => ({ streams: [{ codec_type: 'video', width: 16, height: 16 }], format: { duration: '1' } })) };
  const opener = { reveal: vi.fn() };
  const app = new LocalApplicationService({ dataDirectory: path.join(root, 'data'), media, opener, dialog: { chooseMedia: async ({ mediaType }) => mediaType === 'image' ? source : target }, faceSwap: { adapter, downloads: async () => root } });
  await app.ready();
  const photo = await app.faceSwapSelect({ kind: 'photo' }); const video = await app.faceSwapSelect({ kind: 'video' });
  return { app, root, source, target, adapter, media, opener, input: { sourceId: photo.id, targetId: video.id, filename: 'result.mp4' } };
}
test('HTTP entry point configures, queues standalone job, exposes result, reveals it and preserves history outputs', async () => {
  const { app, root, input, opener } = await fixture();
  const server = createContentLabServer({ application: app, staticDirectory: root }); resources.unshift(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`; const headers = { 'content-type': 'application/json', 'x-contentlab-client': '1' };
  const post = (route, body) => fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
  expect((await (await fetch(base + '/face-swap')).json()).outputDirectory).toBe(root);
  const response = await post('/face-swap/start', input); expect(response.status).toBe(200);
  const job = await response.json(); await app.mediaOps.jobs.waitFor(job.id);
  const queue = await (await fetch(base + '/queue')).json();
  expect(queue.jobs[0]).toMatchObject({ kind: 'face.swap', projectTitle: 'Troca de rosto', state: 'completed', output: path.join(root, 'result.mp4') });
  expect((await post('/face-swap/reveal', { jobId: job.id })).status).toBe(200); expect(opener.reveal).toHaveBeenCalledWith(root, { file: queue.jobs[0].output });
  await post('/queue/clear', {}); expect(await readFile(path.join(root, 'result.mp4'), 'utf8')).toBe('synthetic result');
  expect(await readdir(root)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^\.contentlab-face-/)]));
});
test('validates selected media and output names and refuses existing files and reserved destinations', async () => {
  const { app, root, input } = await fixture(); app.workScheduler.pause();
  await expect(app.faceSwapStart({ ...input, sourceId: 'https://example.com/photo.png' })).rejects.toMatchObject({ code: 'SELECTION_REQUIRED' });
  await expect(app.faceSwapStart({ ...input, filename: '../other.mp4' })).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  const job = await app.faceSwapStart(input);
  await expect(app.faceSwapStart(input)).rejects.toMatchObject({ code: 'OUTPUT_EXISTS' });
  await app.cancelProcessingJob({ jobId: job.id }); await app.mediaOps.jobs.waitFor(job.id);
  await writeFile(path.join(root, 'result.mp4'), 'keep');
  await expect(app.faceSwapStart(input)).rejects.toMatchObject({ code: 'OUTPUT_EXISTS' });
  app.workScheduler.resume();
});
test('FIFO waits behind other work; queued cancellation frees slot and reservation; cancelled/failed jobs publish nothing', async () => {
  const { app, root, input, adapter } = await fixture(); app.workScheduler.pause();
  const other = app.mediaOps.jobs.start({ kind: 'transcription', projectPath: root, label: 'Other', run: async () => 'done' });
  const queued = await app.faceSwapStart(input);
  expect(app.workScheduler.position(queued.id)).toBe(2); expect(adapter.run).not.toHaveBeenCalled();
  await app.cancelProcessingQueue(); app.workScheduler.resume();
  expect((await app.mediaOps.jobs.waitFor(other.id)).state).toBe('cancelled'); expect((await app.mediaOps.jobs.waitFor(queued.id)).state).toBe('cancelled');
  adapter.run.mockRejectedValue(new Error('fixture failure'));
  const failed = await app.faceSwapStart(input); expect((await app.mediaOps.jobs.waitFor(failed.id)).state).toBe('failed');
  expect(await readdir(root)).not.toContain('result.mp4'); expect((await readdir(root)).some(name => name.startsWith('.contentlab-face-'))).toBe(false);
});
test('publication race never overwrites a file and invalid output never completes', async () => {
  const { app, root, input, adapter, media } = await fixture();
  adapter.run.mockImplementation(async ({ output }) => { await writeFile(output, 'new'); await writeFile(path.join(root, 'result.mp4'), 'created during processing'); });
  const job = await app.faceSwapStart(input); expect(await app.mediaOps.jobs.waitFor(job.id)).toMatchObject({ state: 'failed', code: 'OUTPUT_EXISTS' });
  expect(await readFile(path.join(root, 'result.mp4'), 'utf8')).toBe('created during processing');
  media.probe.mockResolvedValue({ streams: [] });
  const bad = await app.faceSwapStart({ ...input, filename: 'bad.mp4' }); expect((await app.mediaOps.jobs.waitFor(bad.id)).code).toBe('INVALID_MEDIA');
});
test('Downloads honors XDG without evaluating shell expressions', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'face-xdg-')); resources.push(root); await mkdir(path.join(root, 'config'));
  await writeFile(path.join(root, 'config/user-dirs.dirs'), 'XDG_DOWNLOAD_DIR="$HOME/Baixados"');
  expect(await downloadsDirectory({ home: root, env: { XDG_CONFIG_HOME: path.join(root, 'config') }, platform: 'linux' })).toBe(path.join(root, 'Baixados'));
  await writeFile(path.join(root, 'config/user-dirs.dirs'), 'XDG_DOWNLOAD_DIR="$(touch nope)"');
  expect(await downloadsDirectory({ home: root, env: { XDG_CONFIG_HOME: path.join(root, 'config') }, platform: 'linux' })).toBe(path.join(root, 'Downloads'));
});

test('concurrent requests reserve one destination only and running cancellation removes partial output', async () => {
  const { app, root, input, adapter } = await fixture(); app.workScheduler.pause();
  const results = await Promise.allSettled([app.faceSwapStart(input), app.faceSwapStart(input)]);
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(result => result.status === 'rejected').reason.code).toBe('OUTPUT_EXISTS');
  const first = results.find(result => result.status === 'fulfilled').value;
  await app.cancelProcessingJob({ jobId: first.id }); await app.mediaOps.jobs.waitFor(first.id); app.workScheduler.resume();
  let began; const started = new Promise(resolve => { began = resolve; });
  adapter.run.mockImplementation(async ({ output, signal }) => {
    await writeFile(output, 'partial fixture'); began();
    await new Promise((resolve, reject) => { if (signal.aborted) reject(new Error('aborted')); else signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); });
  });
  const running = await app.faceSwapStart(input); await started;
  await app.cancelProcessingJob({ jobId: running.id });
  expect((await app.mediaOps.jobs.waitFor(running.id)).state).toBe('cancelled');
  expect((await readdir(root)).some(name => name === 'result.mp4' || name.startsWith('.contentlab-face-'))).toBe(false);
});

test('previews require native selection or a completed job, support Range and reject arbitrary paths and changed media', async () => {
  const { app, root, source, input } = await fixture();
  const server = createContentLabServer({ application: app, staticDirectory: root }); resources.unshift(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1/face-swap/media`;
  const preview = await fetch(`${base}?selection=${input.sourceId}`, { headers: { range: 'bytes=1-4' } });
  expect(preview.status).toBe(206); expect(preview.headers.get('content-range')).toBe('bytes 1-4/15');
  expect(await preview.text()).toBe('ynth');
  expect((await fetch(`${base}?selection=${input.targetId}`, { headers: { range: 'bytes=900-' } })).status).toBe(416);
  const arbitrary = await fetch(`${base}?path=${encodeURIComponent(source)}`); expect(arbitrary.ok).toBe(false);
  expect((await fetch(`${base}?job=missing`)).ok).toBe(false);
  const job = await app.faceSwapStart(input); await app.mediaOps.jobs.waitFor(job.id);
  const output = await fetch(`${base}?job=${job.id}`, { headers: { range: 'bytes=-6' } });
  expect(output.status).toBe(206); expect(output.headers.get('content-type')).toBe('video/mp4'); expect(await output.text()).toBe('result');
  await writeFile(source, 'changed by user');
  await expect(app.faceSwapStart({ ...input, filename: 'new.mp4' })).rejects.toMatchObject({ code: 'SELECTION_CHANGED' });
  expect((await fetch(`${base}?selection=${input.sourceId}`)).ok).toBe(false);
});
test('legacy installation config is ignored and no confirmation field is required', async () => {
  const { app, root, input, adapter } = await fixture();
  await mkdir(path.join(app.dataDirectory, 'face-swap'), { recursive: true });
  await writeFile(path.join(app.dataDirectory, 'face-swap/settings.json'), JSON.stringify({ installation: '/legacy/FaceFusion', outputDirectory: root }));
  const state = await app.faceSwapStatus(); expect(state).not.toHaveProperty('installation'); expect(state.python).toContain('venvs/face-swap/bin/python');
  const job = await app.faceSwapStart(input); expect((await app.mediaOps.jobs.waitFor(job.id)).state).toBe('completed');
  expect(adapter.run.mock.calls[0][0]).not.toHaveProperty('installation');
});

test('migrates photographic model configuration to the neural profile and preserves explicit new configuration', async () => {
  const { app, root } = await fixture();
  await mkdir(path.join(app.dataDirectory, 'face-swap'), { recursive: true });
  await writeFile(path.join(app.dataDirectory, 'face-swap/settings.json'), JSON.stringify({ python: process.execPath, modelsDirectory: '/legacy/yunet-sface', outputDirectory: root }));
  const migrated = await app.faceSwapStatus();
  expect(migrated.profile).toBe('hyperswap-research-v1'); expect(migrated.modelsDirectory).toContain('models/face-swap-neural'); expect(migrated.python).toBe(process.execPath); expect(migrated.outputDirectory).toBe(root);
  const custom = path.join(root, 'chosen-models'); await mkdir(custom);
  await app.faceSwapConfigure({ modelsDirectory: custom });
  expect((await app.faceSwapStatus()).modelsDirectory).toBe(custom);
});

test('exposes failed probes, rejects unavailable models and keeps the chosen model in a queued job', async () => {
  const { app, input, adapter } = await fixture();
  const medium = 'hyperswap-1a';
  const advanced = 'hyperswap-1a-xseg';
  const unavailable = 'hyperswap-1a-512';
  const retired = 'hyperswap-1b-xseg';
  adapter.check.mockImplementation(async ({ modelId }) => {
    if (modelId === unavailable) throw Object.assign(new Error('Modelo ausente'), { code: 'MODELS_MISSING' });
    return { version: 'fixture' };
  });
  const status = await app.faceSwapStatus();
  expect(status.profiles.map(item => item.id)).toEqual([medium, advanced, unavailable]);
  expect(status).toMatchObject({ modelId: medium, profiles: expect.arrayContaining([expect.objectContaining({ id: unavailable, available: false, issue: 'Modelo ausente', level: 'Alta qualidade', name: expect.any(String), description: expect.any(String) })]) });
  await expect(app.faceSwapInstall({ modelId: retired })).rejects.toMatchObject({ code: 'INVALID_MODEL' });
  await expect(app.faceSwapStart({ ...input, modelId: retired })).rejects.toMatchObject({ code: 'INVALID_MODEL' });
  await expect(app.faceSwapConfigure({ modelId: unavailable })).rejects.toMatchObject({ code: 'MODELS_MISSING' });
  await expect(app.faceSwapStart({ ...input, modelId: unavailable })).rejects.toMatchObject({ code: 'MODELS_MISSING' });
  await expect(app.faceSwapConfigure({ modelId: 'toString' })).rejects.toMatchObject({ code: 'INVALID_MODEL' });
  expect(await app.faceSwapConfigure({ modelId: advanced })).toMatchObject({ modelId: advanced, ready: true });
  app.workScheduler.pause();
  const queued = await app.faceSwapStart(input);
  expect(await app.faceSwapConfigure({ modelId: medium })).toMatchObject({ modelId: medium, ready: true });
  app.workScheduler.resume();
  expect(await app.mediaOps.jobs.waitFor(queued.id)).toMatchObject({ state: 'completed', result: { modelId: advanced } });
  expect(adapter.run).toHaveBeenCalledWith(expect.objectContaining({ runtime: expect.objectContaining({ modelId: advanced }) }));
});
