import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { createContentLabServer } from './http-server.js';
import { LocalApplicationService } from './local-application-service.js';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('local HTTP checkbox arms the whole queue, survives UI navigation, and rejects generic checkbox requests without same origin', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-shutdown-http-'));
  const powerOff = vi.fn(async () => {});
  const application = new LocalApplicationService({ dataDirectory: root, shutdownOptions: { powerOff, delayMs: 150, pollMs: 5, platform: 'linux' },
    renderer: { render: async () => ({ status: 'completed', output: '/tmp/test-output.mp4' }) } });
  const server = createContentLabServer({ application });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const get = () => fetch(origin + '/api/v1/queue').then(response => response.json());
  const set = (enabled, browser = true) => fetch(origin + '/api/v1/queue/shutdown', { method: 'POST', headers: { 'content-type': 'application/json', 'x-contentlab-client': '1', ...(browser ? { origin, 'sec-fetch-site': 'same-origin' } : {}) }, body: JSON.stringify({ enabled }) });
  try {
    expect((await get()).shutdown.enabled).toBe(false);
    expect((await set(true, false)).status).toBe(403);
    expect((await set('true')).status).toBe(400);
    expect(await (await set(true)).json()).toMatchObject({ enabled: true, phase: 'waiting' });
    await delay(200); expect(powerOff).not.toHaveBeenCalled();
    const voice = application.mediaOps.jobs.start({ kind: 'voice.generate', projectPath: root, label: 'Narração', run: async () => delay(20) });
    const render = await application.renderQueue.enqueue({ id: 'render', revision: 0 }, { output: '/tmp/test-output.mp4' }, { projectPath: root });
    await Promise.all([application.mediaOps.jobs.waitFor(voice.id), application.renderQueue.wait(render.id)]);
    await vi.waitFor(async () => expect((await get()).shutdown.phase).toBe('countdown'), { timeout: 500, interval: 10 });
    await vi.waitFor(() => expect(powerOff).toHaveBeenCalledTimes(1), { timeout: 1000, interval: 20 });
    expect((await get()).shutdown.enabled).toBe(false);
    expect(await (await set(true)).json()).toMatchObject({ enabled: true });
    expect(await (await set(false)).json()).toMatchObject({ enabled: false });
    await delay(250); expect(powerOff).toHaveBeenCalledTimes(1);
  } finally {
    await application.prepareShutdown(); await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); });
    await rm(root, { recursive: true, force: true });
  }
});
