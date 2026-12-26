// Projeto descartável, sem perfil pessoal, gravação real ou publicação.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { LocalApplicationService } from '../src/server/local-application-service.js';
import { createContentLabServer } from '../src/server/http-server.js';
import { MotionRenderer } from '../src/render/motion-renderer.js';
import { MOTION_KIT } from '../src/motion/kit-catalog.js';

const root = await mkdtemp(path.join(os.tmpdir(), 'qa-livre-'));
const application = new LocalApplicationService({ dataDirectory: path.join(root, 'data'), projectsDirectory: path.join(root, 'projects') });
const server = createContentLabServer({ application });
const client = new Client({ name: 'qa-livre', version: '1' });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['src/adapters/mcp-server.js'],
    env: { ...process.env, CONTENTLAB_PORT: String(server.address().port), CONTENTLAB_DATA_DIR: path.join(root, 'data') },
  }));
  const created = await application.createProject({ title: 'Teste livre', type: 'long', aspectRatio: '16:9' });
  const call = async (name, args, failure = false) => {
    const result = await client.callTool({ name, arguments: { path: created.path, ...args } });
    const value = JSON.parse(result.content[0].text);
    assert.equal(Boolean(result.isError), failure, name + ' ' + JSON.stringify(value).slice(0, 300));
    return value;
  };
  const records = await client.callTool({ name: 'project_list', arguments: { busca: created.project.productionId, limit: 1 } });
  const listing = JSON.parse(records.content[0].text);
  assert.equal(listing.projects[0].path, created.path);
  assert.equal(listing.projects[0].revision, created.project.revision);
  assert.equal(listing.nextOffset, null);
  const legacy = { id: 'anterior', scene: 'titulo', props: { palavras: ['INÍCIO'] }, at: 0, duration: 1, flash: false };
  const free = { id: 'novo', scene: 'livre', props: MOTION_KIT.cenas.livre.exemplo, at: 1, duration: 1, flash: false, transicao: 'corte' };
  const plan = { beats: [legacy], music: null, narration: false, captions: false, textura: 'nenhuma' };
  const old = await call('motion_plan_set', { plan, baseRevision: created.project.revision });
  const mixed = await call('motion_plan_set', { plan: { ...plan, beats: [legacy, free] }, baseRevision: old.revision });
  const page = await call('motion_plan_get', { limit: 1 });
  assert.equal(page.nextOffset, 1);
  const { beat, revision } = await call('motion_plan_get', { beatId: 'novo' });
  assert.equal(revision, mixed.revision);
  const layer = { ...beat.props.camadas[1], texto: 'Movimento', destino: { x: 52, y: 50, escala: 1.1 } };
  const edit = { action: 'replace', index: 1, layer, beatId: 'novo', baseRevision: revision };
  const saved = await call('motion_layer_edit', edit);
  assert.equal(saved.revision, revision + 1);
  await call('motion_layer_edit', edit, true);
  await call('motion_layer_edit', { ...edit, baseRevision: saved.revision, layer: {
    tipo: 'midia', midia: 'media:ausente', x: 50, y: 50, largura: 25, altura: 25,
  } }, true);
  const { project } = await application.inspectProject(created.path);
  assert.equal(project.productionId, created.project.productionId);
  assert.ok(project.productionId);
  assert.equal(project.revision, saved.revision);
  assert.deepEqual(project.motion.beats[0], page.beats[0]);
  assert.deepEqual(project.motion.beats[1].props.camadas[1], layer);
  const outputDirectory = path.join(root, 'pacotes');
  await mkdir(outputDirectory);
  const bundle = await application.exportProject({ path: created.path, outputDirectory });
  const restored = await application.importPackage({ packagePath: bundle.path, parentDirectory: path.join(root, 'restaurado') });
  assert.deepEqual(restored.project.motion, project.motion);
  assert.equal(restored.project.productionId, project.productionId);
  console.log('OK MCP stdio, revisão, mídia ausente, ID e restauração do plano misto');
  const marker = path.join(root, 'marca.png');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=64x64', '-frames:v', '1', '-threads', '1', marker]);
  const renderer = new MotionRenderer(root);
  for (const aspectRatio of ['16:9', '9:16']) {
    const sample = structuredClone(restored.project);
    sample.aspectRatio = aspectRatio;
    sample.media.push({ id: 'marca_qa', kind: 'image', uri: marker });
    sample.motion.beats[1].props.camadas.unshift({
      tipo: 'textura', estilo: 'meio-tom', tom: '#102437', opacidade: 0.25,
      x: 50, y: 50, largura: 100, altura: 100,
    });
    sample.motion.beats[1].props.camadas.push({
      tipo: 'midia', midia: 'media:marca_qa', x: 50, y: 25, largura: 24, altura: 20,
    });
    const directory = path.join(root, aspectRatio.replace(':', '-'));
    const { files } = await renderer.stills(sample, { directory, seconds: [0.5, 1.6], scale: 0.25 });
    assert.equal(files.length, 2);
    const frames = await Promise.all(files.map(file => readFile(file)));
    assert.ok(frames.every(frame => frame.subarray(1, 4).toString() === 'PNG'));
    assert.ok(!frames[0].equals(frames[1]));
    const output = path.join(directory, 'teste.mp4');
    const result = await renderer.render(sample, { output, scale: 0.25 });
    assert.equal(result.status, 'completed');
    const report = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', output]));
    const { width, height, duration, codec_name } = report.streams[0];
    assert.equal(codec_name, 'h264');
    assert.ok(Math.abs(Number(duration) - 2) < 0.1);
    assert.equal(width > height, aspectRatio === '16:9');
    const pixel = execFileSync('ffmpeg', ['-v', 'error', '-ss', '1.6', '-i', output, '-vf',
      'crop=8:8:iw/2-4:ih/4-4,scale=1:1', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    assert.ok(pixel[0] > 170 && pixel[1] < 80 && pixel[2] < 80, 'A mídia da camada precisa aparecer no MP4');
    console.log('OK PNG e MP4', aspectRatio, width, height, duration, codec_name);
  }
} finally {
  await client.close();
  await new Promise(resolve => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
