import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { LocalApplicationService } from '../server/local-application-service.js';
import { createContentLabServer } from '../server/http-server.js';
import { FACE_PROFILES, faceModelCatalog, faceModelId } from '../face-swap/models.js';
import { SetupService } from './setup-service.js';
import { downloadVerified } from './downloader.js';

const resources = [];
afterEach(async () => { for (const dispose of resources.splice(0).reverse()) await dispose(); });
const payload = Buffer.alloc(32768, 42);
const sha256 = createHash('sha256').update(payload).digest('hex');
const id = faceModelId('xseg_1.onnx');
async function listen(server) { await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); resources.push(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })); return `http://127.0.0.1:${server.address().port}`; }
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-optional-')); resources.push(() => rm(root, { recursive: true, force: true }));
  const requests = [];
  const upstream = createServer((req, res) => { requests.push(req.url); res.writeHead(200); res.end(payload); });
  const origin = await listen(upstream);
  const catalog = faceModelCatalog().map(item => ({ ...item, artifacts: { any: { url: origin + '/' + item.id, sha256, size: payload.length } } }));
  const models = path.join(root, 'custom-models'); await mkdir(models);
  const setup = new SetupService({ toolsDirectory: path.join(root, 'tools'), catalog, detectHardware: async () => null, download: options => downloadVerified({ ...options, allowHttpHosts: ['127.0.0.1'] }) });
  let inference = true;
  const adapter = { check: vi.fn(async ({ modelsDirectory, modelId }) => {
    const profile = FACE_PROFILES.find(item => item.id === modelId);
    if (!profile) throw new Error('Perfil desconhecido: fixture');
    const weights = await Promise.all(profile.models.map(model => readFile(path.join(modelsDirectory, model.file))));
    if (weights.some(weight => !weight.equals(payload))) throw new Error('Peso inválido: fixture');
    if (!inference && modelId === 'hyperswap-1a-xseg') throw new Error('Inferência indisponível: fixture');
    return { version: 'isolated-test' };
  }) };
  const app = new LocalApplicationService({ dataDirectory: path.join(root, 'data'), setup, faceSwap: { adapter, downloads: async () => root } });
  await app.ready(); clearInterval(app.optionalModelsTimer);
  await app.faceSwapConfigure({ modelsDirectory: models });
  const base = await listen(createContentLabServer({ application: app, staticDirectory: root }));
  const post = async (route, body) => { const response = await fetch(base + '/api/v1' + route, { method: 'POST', headers: { 'content-type': 'application/json', 'x-contentlab-client': '1' }, body: JSON.stringify(body) }); expect(response.status).toBe(200); return response.json(); };
  const status = async () => (await fetch(base + '/api/v1/face-swap')).json();
  return { root, app, setup, models, requests, post, status, setInference: value => { inference = value; } };
}

test('real HTTP on-demand entry installs profile in custom folder, checks inference, refreshes card and reuses files without real processing queue', async () => {
  const f = await fixture();
  expect((await f.status()).ready).toBe(false);
  const jobs = await f.post('/face-swap/install', { modelId: 'hyperswap-1a-xseg' });
  const done = await Promise.all(jobs.map(job => f.setup.waitFor(job.id)));
  expect(done.every(job => job.state === 'completed')).toBe(true);
  expect(done.every(job => job.received === payload.length && job.total === payload.length)).toBe(true);
  expect((await f.status()).profiles.find(profile => profile.id === 'hyperswap-1a-xseg').available).toBe(true);
  expect(await readFile(path.join(f.models, 'xseg_1.onnx'))).toEqual(payload);
  expect(f.app.mediaOps.jobs.list()).toEqual([]);
  const requests = f.requests.length;
  const repeated = await f.post('/face-swap/install', { modelId: 'hyperswap-1a-xseg' });
  await Promise.all(repeated.map(job => f.setup.waitFor(job.id)));
  expect(f.requests.length).toBe(requests);
});

test('automatic is opt-in, persists selected weights, reconciles installed catalog and updates a changed artifact', async () => {
  const f = await fixture();
  await f.post('/setup/automatic', { enabled: false, ids: [id] });
  expect(await f.setup.reconcileOptionalModels()).toEqual([]); expect(f.requests).toEqual([]);
  await f.post('/setup/automatic', { enabled: true, ids: [id] });
  await Promise.all(f.setup.jobs().map(job => f.setup.waitFor(job.id)));
  const restored = new SetupService({ toolsDirectory: f.setup.toolsDirectory, catalog: f.setup.catalog, download: f.setup.download }); restored.faceModelsDirectory = async () => f.models;
  expect((await restored.status()).optionalModels).toEqual({ enabled: true, ids: [id] });
  expect(await restored.reconcileOptionalModels()).toEqual([]);
  await writeFile(path.join(f.models, 'xseg_1.onnx'), 'old version');
  const jobs = await restored.reconcileOptionalModels();
  expect(await restored.waitFor(jobs[0].id)).toMatchObject({ state: 'completed' });
  expect(await readFile(path.join(f.models, 'xseg_1.onnx'))).toEqual(payload);
});

test('failed inference keeps card blocked and retries through existing setup endpoint', async () => {
  const f = await fixture(); f.setInference(false);
  const jobs = await f.post('/face-swap/install', { modelId: 'hyperswap-1a-xseg' });
  const done = await Promise.all(jobs.map(job => f.setup.waitFor(job.id)));
  const failed = done.find(job => job.state === 'failed'); expect(failed).toBeDefined();
  expect((await f.status()).profiles.find(profile => profile.id === 'hyperswap-1a-xseg')).toMatchObject({ available: false, issue: 'Inferência indisponível: fixture' });
  f.setInference(true);
  const retry = await f.post('/setup/resume', { jobId: failed.id });
  expect(await f.setup.waitFor(retry.id)).toMatchObject({ state: 'completed' });
  expect((await f.status()).profiles.find(profile => profile.id === 'hyperswap-1a-xseg').available).toBe(true);
});

test('checksum failure preserves working version; queued work prevents model mutation', async () => {
  const f = await fixture(); const target = path.join(f.models, 'xseg_1.onnx'); await writeFile(target, 'working version');
  f.setup.catalog.find(item => item.id === id).artifacts.any.sha256 = 'f'.repeat(64);
  const jobs = await f.post('/setup/install', { ids: [id], consent: [id] });
  expect(await f.setup.waitFor(jobs[0].id)).toMatchObject({ state: 'failed', code: 'CHECKSUM_MISMATCH' });
  expect(await readFile(target, 'utf8')).toBe('working version');
  f.app.workScheduler.pause();
  const pending = f.app.workScheduler.run({ id: 'isolated-pending', run: async () => 'preserved' });
  const blocked = await f.post('/setup/install', { ids: [id], consent: [id] });
  expect(await f.setup.waitFor(blocked[0].id)).toMatchObject({ state: 'failed', code: 'MODELS_IN_USE' });
  expect(await readFile(target, 'utf8')).toBe('working version');
  f.app.workScheduler.resume(); expect(await pending).toBe('preserved');
});

test('work arriving during download blocks publication, keeps old file and resumes verified partial', async () => {
  const f = await fixture(); const target = path.join(f.models, 'xseg_1.onnx'); await writeFile(target, 'working version');
  const download = f.setup.download; let pending;
  f.setup.download = options => download({ ...options, onProgress: progress => {
    options.onProgress(progress);
    if (!pending) { f.app.workScheduler.pause(); pending = f.app.workScheduler.run({ id: 'arrived-during-download', run: async () => 'preserved' }); }
  } });
  const jobs = await f.post('/setup/install', { ids: [id], consent: [id] });
  expect(await f.setup.waitFor(jobs[0].id)).toMatchObject({ state: 'failed', code: 'MODELS_IN_USE' });
  expect(await readFile(target, 'utf8')).toBe('working version');
  expect(await readFile(target + '.partial')).toEqual(payload);
  f.app.workScheduler.resume(); await pending;
  const requests = f.requests.length;
  const job = await f.post('/setup/resume', { jobId: jobs[0].id });
  expect(await f.setup.waitFor(job.id)).toMatchObject({ state: 'completed' });
  expect(await readFile(target)).toEqual(payload); expect(f.requests.length).toBe(requests);
});
