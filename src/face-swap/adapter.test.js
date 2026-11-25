// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { FaceFusionAdapter, absolute } from './adapter.js';

const roots = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'face-adapter-')); roots.push(root);
  await mkdir(path.join(root, 'facefusion')); await mkdir(path.join(root, '.venv/bin'), { recursive: true });
  await writeFile(path.join(root, 'facefusion/metadata.py'), "METADATA = {'version': '3.9.2'}");
  await writeFile(path.join(root, '.venv/bin/python'), '', { mode: 0o700 });
  const output = path.join(root, 'result.mp4');
  return { root, output, source: path.join(root, 'photo.png'), target: path.join(root, 'video.mp4') };
}
test('rejects relative, remote and control-character paths', () => {
  for (const value of ['relative.png', 'https://example.com/a.mp4', '//server/file', '/tmp/a\n.mp4', null]) expect(() => absolute(value)).toThrow();
});
test('inspects version and executable without launching FaceFusion; fails closed without isolation', async () => {
  const { root } = await fixture(); const launch = vi.fn();
  const adapter = new FaceFusionAdapter({ launch, sandbox: process.execPath });
  expect((await adapter.inspect(root)).version).toBe('3.9.2'); expect(launch).not.toHaveBeenCalled();
  await expect(new FaceFusionAdapter({ sandbox: '/does-not-exist' }).inspect(root)).rejects.toMatchObject({ code: 'ISOLATION_UNAVAILABLE' });
  await expect(new FaceFusionAdapter({ platform: 'darwin' }).inspect(root)).rejects.toMatchObject({ code: 'ISOLATION_UNAVAILABLE' });
  await writeFile(path.join(root, 'facefusion/metadata.py'), "METADATA = {'version': '4.0.0'}");
  await expect(adapter.inspect(root)).rejects.toMatchObject({ code: 'FACEFUSION_VERSION' });
});
test('process fixture exercises safe argv, progress, completion and errors without third-party runtime', async () => {
  const { root, output, source, target } = await fixture(); const progress = vi.fn();
  const launch = vi.fn((command, args, options) => {
    expect(args).toContain('--unshare-net'); expect(args).toContain('--die-with-parent');
    expect(args.slice(-6)).toEqual([expect.stringMatching(/runner.py$/), root, source, target, output, root]);
    expect(options.shell).toBe(false); expect(options.env.GRADIO_ANALYTICS_ENABLED).toBe('False');
    return spawn(process.execPath, ['-e', `require('fs').writeFileSync(process.argv[1], 'fixture'); console.log('CONTENTLAB {"phase":"CPU fixture"}'); console.log('stage 45%');`, output], options);
  });
  const adapter = new FaceFusionAdapter({ sandbox: process.execPath, launch });
  await adapter.run({ installation: root, source, target, output, workspace: root, signal: new AbortController().signal, progress });
  expect(await readFile(output, 'utf8')).toBe('fixture'); expect(progress).toHaveBeenCalledWith({ phase: 'CPU fixture', done: 0, total: null });
  expect(progress).toHaveBeenCalledWith({ phase: 'Processando etapa do vídeo', done: 45, total: 100 });
  adapter.launch = (command, args, options) => spawn(process.execPath, ['-e', "console.log('CONTENTLAB {\"error\":\"Modelos ausentes\"}'); process.exit(2)"], options);
  await expect(adapter.run({ installation: root, source, target, output, workspace: root, signal: new AbortController().signal, progress })).rejects.toThrow('Modelos ausentes');
});
test('cancellation terminates the fixture process and rejects the job', async () => {
  const { root, output, source, target } = await fixture(); const controller = new AbortController();
  const adapter = new FaceFusionAdapter({ sandbox: process.execPath, launch: (command, args, options) => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], options) });
  const pending = adapter.run({ installation: root, source, target, output, workspace: root, signal: controller.signal, progress: vi.fn() });
  setTimeout(() => controller.abort(), 100);
  await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
});
