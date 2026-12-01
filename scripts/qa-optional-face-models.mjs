import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, symlink } from 'node:fs/promises';
import path from 'node:path';
import { LocalApplicationService } from '../src/server/local-application-service.js';
import { createContentLabServer } from '../src/server/http-server.js';
import { FaceSwapEngine } from '../src/face-swap/adapter.js';
import { faceModelCatalog } from '../src/face-swap/models.js';
import { SetupService } from '../src/setup/setup-service.js';

const repo = process.cwd();
await mkdir(path.join(repo, '.contentlab'), { recursive: true });
const root = await mkdtemp(path.join(repo, '.contentlab/qa-model-install-'));
const models = path.join(root, 'models'); await mkdir(models);
for (const item of faceModelCatalog().filter(item => !item.id.includes('hyperswap_1b'))) {
  await symlink(path.join(repo, '.tools', item.destination), path.join(models, path.basename(item.destination)));
}
const execute = promisify(execFile);
const adapter = new FaceSwapEngine({ probe: (command, args, options) => execute(command, args, { ...options, env: { ...options.env, CUDA_VISIBLE_DEVICES: '' } }) });
const setup = new SetupService({ toolsDirectory: path.join(root, 'tools'), catalog: faceModelCatalog(), detectHardware: async () => null });
const app = new LocalApplicationService({ dataDirectory: path.join(root, 'data'), setup, faceSwap: { adapter, downloads: async () => root } });
await app.ready(); clearInterval(app.optionalModelsTimer);
await app.faceSwapConfigure({ python: path.join(repo, '.tools/venvs/face-swap/bin/python'), modelsDirectory: models });
const server = createContentLabServer({ application: app, staticDirectory: path.join(root, 'static') });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
try {
  const response = await fetch(base + '/face-swap/install', { method: 'POST', headers: { 'content-type': 'application/json', 'x-contentlab-client': '1' }, body: JSON.stringify({ modelId: 'hyperswap-1b-xseg' }) });
  assert.equal(response.ok, true);
  const jobs = await response.json(); console.log(`Isolated official download and CPU inference: ${root}`);
  const result = await Promise.all(jobs.map(job => setup.waitFor(job.id)));
  assert.equal(result.every(job => job.state === 'completed'), true, JSON.stringify(result));
  const status = await (await fetch(base + '/face-swap')).json();
  const profile = status.profiles.find(item => item.id === 'hyperswap-1b-xseg');
  assert.equal(profile.available, true, profile.issue);
  assert.deepEqual(app.mediaOps.jobs.list(), []);
  console.log(JSON.stringify({ root, profile, jobs: result.map(({ itemId, state, received, total }) => ({ itemId, state, received, total })), processingQueue: 'empty', activeInstallation: 'untouched' }, null, 2));
} finally { await new Promise(resolve => server.close(resolve)); }
