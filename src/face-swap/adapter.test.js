// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { FaceSwapEngine, absolute } from './adapter.js';
import { FACE_MODELS } from './models.js';
const roots = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'face-engine-')); roots.push(root);
  const runtime = { python: process.execPath, modelsDirectory: root };
  const input = { runtime, source: path.join(root, 'photo.png'), target: path.join(root, 'video.mp4'), output: path.join(root, 'result.mp4'), workspace: root, signal: new AbortController().signal, progress: vi.fn() };
  return { root, runtime, input };
}
test('rejects remote, relative and control-character paths', () => {
  for (const value of ['relative.png', 'https://example.com/a.mp4', '//server/file', '/tmp/a\n.mp4', null]) expect(() => absolute(value)).toThrow();
});
test('inspection fails on missing or non-verified weights without invoking any Python', async () => {
  const { root, runtime } = await fixture(); const launch = vi.fn(); const adapter = new FaceSwapEngine({ launch });
  await expect(adapter.inspect({ ...runtime, python: '/does-not-exist' })).rejects.toMatchObject({ code: 'RUNTIME_MISSING' });
  await expect(adapter.inspect(runtime)).rejects.toMatchObject({ code: 'MODELS_MISSING' });
  await writeFile(path.join(root, FACE_MODELS[0].file), 'unverified weights');
  await expect(adapter.inspect(runtime)).rejects.toMatchObject({ code: 'MODEL_CHECKSUM' });
  expect(launch).not.toHaveBeenCalled();
});
test('subprocess contract uses our engine and explicit frame counts, never FaceFusion or inferred percentages', async () => {
  const { runtime, input } = await fixture();
  const launch = vi.fn((command, args, options) => {
    expect(args).toContain('--unshare-net'); expect(args).toContain('--unshare-pid');
    expect(args).toContain('-I'); expect(args).toContain('--models'); expect(args).toContain(runtime.modelsDirectory);
    expect(args.find(arg => arg.endsWith('engine.py'))).toBeTruthy(); expect(args.join(' ')).not.toMatch(/facefusion|headless-run/i);
    expect(options.shell).toBe(false); expect(options.env.DO_NOT_TRACK).toBe('1');
    return spawn(process.execPath, ['-e', `require('fs').writeFileSync(process.argv[1], 'fixture'); console.log('CONTENTLAB {"stage":"processing","phase":"Quadro","done":2,"total":8}'); console.log('stage 45%');`, input.output], options);
  });
  const adapter = new FaceSwapEngine({ sandbox: process.execPath, launch }); adapter.inspect = vi.fn(async () => runtime);
  await adapter.run(input);
  expect(await readFile(input.output, 'utf8')).toBe('fixture');
  expect(input.progress).toHaveBeenCalledExactlyOnceWith({ stage: 'processing', phase: 'Quadro', done: 2, total: 8 });
  adapter.launch = (command, args, options) => spawn(process.execPath, ['-e', "console.log('CONTENTLAB {\"error\":\"Modelos ausentes\"}'); process.exit(2)"], options);
  await expect(adapter.run(input)).rejects.toThrow('Modelos ausentes');
  adapter.launch = (command, args, options) => spawn(process.execPath, ['-e', "console.log('CONTENTLAB {\"error\":\"Filtro sinalizou 2 de 13 amostras\",\"code\":\"CONTENT_CHECK_FLAGGED\"}'); process.exit(1)"], options);
  await expect(adapter.run(input)).rejects.toMatchObject({ code: 'CONTENT_CHECK_FLAGGED', message: 'Filtro sinalizou 2 de 13 amostras' });
});
test('cancellation terminates the isolated-process fixture', async () => {
  const { runtime, input } = await fixture(); const controller = new AbortController();
  const adapter = new FaceSwapEngine({ sandbox: process.execPath, launch: (command, args, options) => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], options) });
  adapter.inspect = vi.fn(async () => runtime);
  const pending = adapter.run({ ...input, signal: controller.signal }); setTimeout(() => controller.abort(), 100);
  await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
});
