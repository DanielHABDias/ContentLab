#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, stat, statfs } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { fixture, scenarios, statistics, prepareRun, prepareAssets, assetNames } from './benchmark-motion-fixture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (program, args) => execFileSync(program, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 });
const ff = args => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args]);
const probe = file => JSON.parse(run('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file]));
const sha256 = async file => createHash('sha256').update(await readFile(file)).digest('hex');

async function child(dir, assets, scenario, scale, three, cancelMs, numericLoudness) {
  const { MotionRenderer } = await import('../src/render/motion-renderer.js');
  const { motionPlanSchema } = await import('../src/core/contracts.js');
  const { project } = fixture(assets, scenario, { scale, three, numericLoudness });
  project.motion = motionPlanSchema.parse(project.motion);
  const controller = new AbortController();
  const timer = cancelMs ? setTimeout(() => controller.abort(), cancelMs) : null;
  try {
    const result = await new MotionRenderer(dir).render(project, { output: path.join(dir, 'video.mp4'), scale, signal: controller.signal });
    if (result.status !== (cancelMs ? 'cancelled' : 'completed')) throw new Error(`Estado inesperado: ${result.status}`);
    console.log(JSON.stringify({ event: 'benchmark.result', status: result.status }));
  } finally { if (timer) clearTimeout(timer); }
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--child') { await child(args[1], args[2], args[3], Number(args[4]), args[5] === 'true', Number(args[6]), args[7] === 'true'); return; }
  if (!args.includes('--run')) throw new Error('Uso: node scripts/benchmark-motion.mjs --run [--repeats=5] [--hd] [--three] [--cancel-ms=500] [--assets-from=DIR] [--references] [--smoke] [--numeric-loudness]');
  const smoke = args.includes('--smoke');
  const repeats = smoke ? 0 : Number(args.find(a => a.startsWith('--repeats='))?.split('=')[1] ?? 5);
  const cancelMs = Number(args.find(a => a.startsWith('--cancel-ms='))?.split('=')[1] ?? 0);
  if (!Number.isInteger(repeats) || repeats < 0 || repeats > 10 || !Number.isSafeInteger(cancelMs) || cancelMs < 0) throw new Error('Argumentos inválidos');
  const scale = args.includes('--hd') ? 2/3 : 1, three = args.includes('--three'), numericLoudness = args.includes('--numeric-loudness');
  const revision = run('git', ['-C', root, 'rev-parse', 'HEAD']).trim();
  if (run('git', ['-C', root, 'status', '--porcelain']).trim()) throw new Error('Use uma árvore de benchmark limpa e versionada');
  const work = await mkdtemp(path.join(os.tmpdir(), 'contentlab-benchmark-'));
  const assets = path.join(work, 'assets');
  const temp = path.join(work, 'tmp'); await mkdir(temp);
  console.log(`Artefatos isolados: ${work}`);
  await prepareAssets(assets, args.find(a => a.startsWith('--assets-from='))?.slice('--assets-from='.length));
  const report = { revision, preset: scale === 1 ? 'full-hd' : 'hd', scale, three, numericLoudness, repeats, smoke, workersRequested: 1, environment: { platform: os.platform(), release: os.release(), cpu: os.cpus()[0]?.model, threads: os.cpus().length, ramBytes: os.totalmem(), freeRamBytesAtStart: os.freemem(), workspaceFsType: (await statfs(work)).type, node: process.version, ffmpeg: run('ffmpeg', ['-version']).split('\n')[0], ffprobe: run('ffprobe', ['-version']).split('\n')[0], gpu: null, vram: null, chromium: null, pageCache: 'não controlado', remotion: JSON.parse(await readFile(path.join(root, 'node_modules/remotion/package.json'), 'utf8')).version }, assets: Object.fromEntries(await Promise.all(assetNames.map(async name => [name, await sha256(path.join(assets,name))]))), runs: [] };
  const save = () => writeFile(path.join(work, 'report.json'), JSON.stringify(report, null, 2));
  await save();
  async function execute(rep, scenario, warmDir, cancellation = 0, inputScenario = scenario) {
    const dir = await prepareRun(work, `${rep}-${scenario}${cancellation ? '-cancel' : ''}`, warmDir);
    const env = { ...process.env, TMPDIR: temp, CONTENTLAB_DATA_DIR: dir, CONTENTLAB_PROJECTS_DIR: dir, XDG_DATA_HOME: dir, XDG_CACHE_HOME: dir, CONTENTLAB_RENDER_DIAGNOSTICS: '1', CONTENTLAB_RENDER_DIAGNOSTIC_REVISION: revision, CONTENTLAB_INCREMENTAL_MOTION: scenario.startsWith('I') ? '0' : '1', CONTENTLAB_INCREMENTAL_WORKERS: '1' };
    const start = performance.now();
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--child', dir, assets, inputScenario, String(scale), String(three), String(cancellation), String(numericLoudness)], { env, cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const elapsedMs = performance.now() - start;
    const diagnostics = (result.stderr || '').split('\n').flatMap(line => { try { const x = JSON.parse(line); return x.event === 'contentlab.motion.diagnostics' ? [x] : []; } catch { return []; } });
    const row = { rep, scenario, inputScenario, cancellation, elapsedMs, diagnostic: diagnostics.length === 1 ? diagnostics[0] : null, exitCode: result.status, signal: result.signal, cpu: null, rss: null, vram: null, inspection: null, artifactHash: null, status: 'failed' }; report.runs.push(row);
    if (result.error) row.spawnErrorCode = result.error.code || null;
    try {
      if (result.status !== 0 || diagnostics.length !== 1 || diagnostics[0].sourceRevision !== revision || diagnostics[0].status !== (cancellation ? 'cancelled' : 'completed')) throw new Error('Execução ou diagnóstico incompleto');
      if (!cancellation) {
        const output = path.join(dir, 'video.mp4'); row.inspection = probe(output); delete row.inspection.format.filename;
        const video = row.inspection.streams.find(s => s.codec_type === 'video');
        if (!video || video.codec_name !== 'h264' || video.width !== Math.round(1920 * scale) || video.height !== Math.round(1080 * scale) || Number(video.nb_read_frames) !== 720 || !row.inspection.streams.some(s => s.codec_type === 'audio') || Math.abs(Number(row.inspection.format.duration) - 24) > .2) throw new Error('Saída fora do contrato da fixture');
        row.artifactHash = await sha256(output);
        ff(['-i', output, '-map', '0:v:0', '-f', 'framemd5', path.join(dir, 'frames.md5')]);
        ff(['-i', output, '-map', '0:a:0', '-c:a', 'pcm_s16le', path.join(dir, 'decoded.wav')]);
        const loudness = spawnSync('ffmpeg', ['-hide_banner','-nostats','-i',output,'-af','ebur128=peak=true','-f','null','-'], { encoding: 'utf8' });
        if (loudness.status !== 0) throw new Error('Falha na medição de áudio');
        await writeFile(path.join(dir, 'loudness.txt'), loudness.stderr);
      }
      if (cancellation && await stat(path.join(dir, 'video.mp4')).catch(error => { if (error.code === 'ENOENT') return null; throw error; })) throw new Error('Cancelamento publicou vídeo final');
      row.status = cancellation ? 'cancelled' : 'completed';
      const counts = diagnostics[0].ranges;
      row.cacheExpectation = cancellation || scenario.startsWith('I') || scenario === 'C' ? null : scenario === 'F' ? counts.hits === 0 && counts.misses === counts.planned : counts.misses === 0 && counts.hits === counts.planned;
    } catch (error) { row.reason = error.message; throw error; } finally { await save(); }
    return dir;
  }
  try {
    for (let rep = 0; rep <= repeats; rep++) {
      const cold = await execute(rep, 'F');
      for (const scenario of rep % 2 ? ['Q','A','C','I'] : ['I','C','A','Q']) await execute(rep, scenario, scenario === 'I' ? null : cold);
    }
    if (args.includes('--references')) {
      await execute('reference', 'I-A', null, 0, 'A');
      await execute('reference', 'I-C', null, 0, 'C');
    }
    if (cancelMs) await execute('control', 'F', null, cancelMs);
  } finally {
    report.summary = Object.fromEntries(scenarios.map(s => {
      const rows = report.runs.filter(r => typeof r.rep === 'number' && r.rep > 0 && r.scenario === s && r.status === 'completed' && !r.cancellation);
      const byPhase = field => Object.fromEntries([...new Set(rows.flatMap(r => Object.keys(r.diagnostic[field] || {})))].map(key => [key, statistics(rows.map(r => r.diagnostic[field]?.[key]).filter(Number.isFinite))]));
      return [s, { totalMs: statistics(rows.map(r => r.diagnostic.totalMs)), elapsedMs: statistics(rows.map(r => r.elapsedMs)), phasesMs: byPhase('phasesMs'), rangeWorkMs: byPhase('rangeWorkMs') }];
    }));
    await save();
  }
}
await main();
