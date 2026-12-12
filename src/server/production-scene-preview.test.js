// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { ProductionOperations } from './production-operations.js';
import { readProjectDirectory } from './project-registry.js';
import { JobQueue } from './job-queue.js';
import { MotionRenderer } from '../render/motion-renderer.js';

vi.mock('./project-registry.js', () => ({ readProjectDirectory: vi.fn() }));
const roots = [];
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });

test('renderer forwards the preview cache lookup to the scene render loop', async () => {
  const renderer = new MotionRenderer('/tmp/cl-preview-forward');
  const render = vi.spyOn(renderer, 'render').mockResolvedValue({ status: 'completed' });
  const reuse = vi.fn();
  await renderer.sceneClips({}, { scenes: [], directory: '/tmp', reuse });
  expect(render).toHaveBeenCalledWith({}, expect.objectContaining({ sceneClips: expect.objectContaining({ reuse }) }));
});

async function fixture({ final = false, ffmpeg = 'ffmpeg' } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cl-scene-preview-')); roots.push(root);
  await mkdir(path.join(root, 'output', 'cenas'), { recursive: true });
  const project = { revision: 4, media: [], timeline: { fps: 30 }, motion: { beats: [{ id: 'a', at: 0, duration: 0.4, scene: 'evidencia' }] } };
  vi.mocked(readProjectDirectory).mockResolvedValue(project);
  const jobs = new JobQueue();
  const ops = new ProductionOperations({ ready: async () => {}, requireFeature: async () => {}, media: { ffmpeg, ffprobe: 'ffprobe' }, mediaOps: { jobs }, dataDirectory: root, activities: { track: (_path, _label, run) => run(new AbortController().signal) } });
  ops.motionInputs = async () => ({});
  const finalFile = path.join(root, 'output', 'fixture-r4-full-hd.mp4');
  if (final) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '0.4', '-c:v', 'libx264', '-c:a', 'aac', finalFile]);
  const preview = async () => {
    const job = await ops.scenePreview({ path: root, baseRevision: 4, beatIds: ['a'] });
    return jobs.waitFor(job.id);
  };
  return { root, ops, jobs, preview, finalFile };
}

test('prévia recortada do final existe no caminho servido, abre com áudio e pode ser repetida', async () => {
  const { root, ops, preview, finalFile } = await fixture({ final: true });
  const original = await readFile(finalFile);
  for (let attempt = 0; attempt < 2; attempt++) {
    const job = await preview();
    expect(job.state).toBe('completed');
    expect(job.result.scenes).toHaveLength(1);
    const row = job.result.scenes[0];
    expect(row).toMatchObject({ state: 'completed', fromFinal: true });
    const served = await ops.outputFile({ path: root, name: row.file });
    const streams = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height', '-of', 'json', served.file], { encoding: 'utf8' })).streams;
    expect(streams).toEqual(expect.arrayContaining([expect.objectContaining({ codec_type: 'video', width: 160, height: 90 }), expect.objectContaining({ codec_type: 'audio' })]));
  }
  expect(await readFile(finalFile)).toEqual(original);
  expect(existsSync(path.join(root, 'output', 'cenas', 'cenas'))).toBe(false);
}, 20_000);

test('limpeza preserva o clipe recém-renderizado e sua repetição reutiliza o cache existente', async () => {
  const { root, preview } = await fixture();
  const obsolete = path.join(root, 'output', 'cenas', 'obsolete.mp4'); await writeFile(obsolete, 'old');
  const render = vi.spyOn(MotionRenderer.prototype, 'sceneClips').mockImplementation(async (_project, { scenes, directory, reuse, onScene }) => {
    const results = [];
    for (const scene of scenes) {
      const cached = await reuse(scene.id, 'same-key');
      const file = cached || scene.file;
      if (!cached) await writeFile(path.join(directory, file), 'rendered-clip');
      const row = { state: 'completed', file, key: 'same-key', ...(cached ? { reused: true } : {}) };
      await onScene(scene.id, row); results.push({ id: scene.id, ...row });
    }
    return { status: 'completed', scenes: results };
  });
  const first = await preview();
  const file = first.result.scenes[0].file;
  expect(existsSync(path.join(root, 'output', file))).toBe(true);
  expect(existsSync(obsolete)).toBe(false);
  const second = await preview();
  expect(second.result.scenes[0]).toMatchObject({ file, reused: true });
  expect(await readFile(path.join(root, 'output', file), 'utf8')).toBe('rendered-clip');
  expect(render).toHaveBeenCalledTimes(2);
});

test('falha no recorte do final não é informada como job concluído sem cenas', async () => {
  const { root, preview } = await fixture({ final: true, ffmpeg: '/missing-ffmpeg' });
  const job = await preview();
  expect(job.state).toBe('failed');
  const manifest = JSON.parse(await readFile(path.join(root, 'output', 'cenas', 'manifest.json'), 'utf8'));
  expect(manifest.scenes[0]).toMatchObject({ id: 'a', state: 'failed' });
  expect(manifest.scenes[0].error).toContain('ENOENT');
}, 20_000);
