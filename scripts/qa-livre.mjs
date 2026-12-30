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
    env: { ...process.env, CONTENTLAB_MCP_PROFILE: 'compact', CONTENTLAB_PORT: String(server.address().port), CONTENTLAB_DATA_DIR: path.join(root, 'data') },
  }));
  const created = await application.createProject({ title: 'Teste livre', type: 'long', aspectRatio: '16:9' });
  const call = async (name, args, failure = false) => {
    const result = await client.callTool({ name, arguments: { path: created.path, ...args } });
    const message = result.content[0].text;
    assert.equal(Boolean(result.isError), failure, name + ' ' + message.slice(0, 300));
    if (failure) return message;
    return JSON.parse(message);
  };
  const names = async () => (await client.listTools()).tools.map(tool => tool.name);
  assert.ok((await names()).length < 26);
  assert.ok((await names()).includes('motion_preview_get') && (await names()).includes('motion_preview_approve'));
  assert.ok((await names()).includes('scene_register') && (await names()).includes('scene_render'));
  assert.ok(!(await names()).includes('motion_kit'));
  await client.callTool({ name: 'contentlab_tools', arguments: { activate: 'motion_kit' } });
  assert.ok((await names()).includes('motion_kit'));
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
  assert.match(await call('motion_layer_edit', edit, true), /REVISION_CONFLICT/);
  await call('motion_layer_edit', { ...edit, baseRevision: saved.revision, layer: {
    tipo: 'midia', midia: 'media:ausente', x: 50, y: 50, largura: 25, altura: 25,
  } }, true);
  const codigo = `export default function Scene(){
    const f: number = useCurrentFrame();
    const x = interpolate(f, [0, 24], [0, 80]);
    return <AbsoluteFill><Camada index={0}/><Camada index={1}/>
      <div style={{position:"absolute",left:x,top:0,width:"100%",height:"10%",backgroundColor:"#00FF00"}}/>
      <Sequence from={3}><Camada index={2}/></Sequence>
    </AbsoluteFill>
  }`;
  const coded = await call('motion_plan_get', {});
  coded.plan.beats[1].props.codigo = codigo;
  coded.plan.beats[1].props.camadas.push({ tipo:'legenda', efeito:'sombra', x:50, y:80, largura:90, altura:18,
    cor:'#FFFFFF', tamanho:6, falas:[{ inicio:0, fim:0.8, texto:'Exemplo' }] });
  const bad = structuredClone(coded.plan);
  bad.beats[1].props.codigo = 'export default function Scene(){return <div>{fetch("https://example.invalid")}</div>}';
  assert.match(await call('motion_plan_set', { plan:bad, baseRevision:saved.revision }, true), /TSX:/);
  const written = await call('motion_plan_set', { plan:coded.plan, baseRevision:saved.revision });
  const { project } = await application.inspectProject(created.path);
  assert.equal(project.motion.beats[1].props.codigo, codigo);
  assert.equal(project.productionId, created.project.productionId);
  assert.ok(project.productionId);
  assert.equal(project.revision, written.revision);
  assert.deepEqual(project.motion.beats[0], page.beats[0]);
  assert.deepEqual(project.motion.beats[1].props.camadas[1], layer);
  const delivery = await application.productionDeliverable({ path: created.path });
  assert.equal(delivery.checks.find(check => check.id === 'visual').advisory, true);
  assert.equal(delivery.checks.find(check => check.id === 'music').ok, true);
  assert.equal(delivery.checks.find(check => check.id === 'captions').label, 'Legendas manuais');
  assert.equal(delivery.complete, false);
  const outputDirectory = path.join(root, 'pacotes');
  await mkdir(outputDirectory);
  const bundle = await application.exportProject({ path: created.path, outputDirectory });
  const restored = await application.importPackage({ packagePath: bundle.path, parentDirectory: path.join(root, 'restaurado') });
  assert.deepEqual(restored.project.motion, project.motion);
  assert.equal(restored.project.productionId, project.productionId);
  console.log('OK MCP stdio, revisão, mídia ausente, ID e restauração do plano misto');
  const source = path.join(root, 'fonte.mp4');
  execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=12:d=3',
    '-f','lavfi','-i','anullsrc=r=16000:cl=mono:d=3','-c:v','libx264','-g','12','-c:a','aac', source]);
  const imported = await application.importMedia({ path: created.path, baseRevision: project.revision, source, rights: 'owned' });
  const mediaId = imported.project.media[0].id;
  const request = { mediaId, duration:3, audio:true, frames:3, limit:1 };
  const first = await call('video_analyze', request);
  assert.equal(first.hasAudio, true);
  assert.equal(first.frameCount, 3);
  assert.equal(first.nextOffset, 1);
  assert.equal(first.transcribed, false);
  for (const file of [first.manifest, first.audio, first.sheet, first.frames[0].file]) assert.ok((await readFile(file)).length > 20);
  const second = await call('video_analyze', { ...request, offset:1 });
  assert.ok(second.cached && second.frames[0].seconds > first.frames[0].seconds);
  const keys = await call('video_analyze', { ...request, mode:'keyframes', limit:3 });
  assert.deepEqual(keys.frames.map(f => f.seconds), [0,1,2]);
  assert.match(await call('video_analyze', { ...request, mediaId:'../arquivo' }, true), /Parâmetros inválidos/);
  const invalidDuration = await call('video_analyze', { ...request, duration:125 }, true);
  assert.match(invalidDuration, /-32602.*video_analyze.*<=120.*duration/i);
  // Test double checks only the Whisper adapter, offset conversion and artifact path.
  // No model weights or speech recognition are claimed in CI.
  const originalFeature = application.requireFeature;
  const originalFactory = application.mediaOps.transcriberFactory;
  try {
    application.requireFeature = async name => assert.equal(name, 'transcription');
    application.mediaOps.transcriberFactory = async () => ({
      transcribe: async file => {
        assert.equal((await readFile(file)).subarray(0, 4).toString(), 'RIFF');
        return { json: { transcription: [{ offsets: { from: 100, to: 600 }, text: 'fixture' }] } };
      },
    });
    const adapter = await call('video_analyze', { ...request, start:1, duration:1, transcribe:true });
    assert.deepEqual(adapter.segments, [{ start:1.1, end:1.6, text:'fixture' }]);
    assert.deepEqual(JSON.parse(await readFile(adapter.transcript, 'utf8')), adapter.segments);
    console.log('OK adaptador Whisper com fixture, sem reconhecimento real');
  } finally {
    application.requireFeature = originalFeature;
    application.mediaOps.transcriberFactory = originalFactory;
  }
  console.log('OK vídeo local, FFprobe, frames, keyframes, WAV, folha de contato, cache e limites');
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
    sample.motion.beats[1].props.codigo = codigo
      .replace('index={0}', 'index={1}').replace('index={1}/><Camada index={1}', 'index={1}/><Camada index={2}')
      .replace('<Sequence from={3}><Camada index={2}', '<Sequence from={3}><Camada index={3}')
      .replace('<AbsoluteFill>', '<AbsoluteFill><Camada index={0}/><Camada index={4}/>');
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
    const green = execFileSync('ffmpeg', ['-v', 'error', '-ss', '1.6', '-i', output, '-vf',
      'crop=8:8:iw/2:ih/20,scale=1:1', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    assert.ok(green[1] > 170 && green[0] < 80 && green[2] < 80, 'O JSX deve chegar ao MP4');
    console.log('OK PNG e MP4', aspectRatio, width, height, duration, codec_name);
  }
} finally {
  await client.close();
  await new Promise(resolve => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
