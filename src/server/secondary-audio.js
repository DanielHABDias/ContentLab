// Áudio secundário (outro idioma): um arquivo de áudio com a duração do vídeo principal, para subir como
// faixa extra (YouTube). O vídeo continua único, com a narração principal; nada aqui re-renderiza imagem.
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { readProjectDirectory } from './project-registry.js';

const run = promisify(execFile);
const RATE = 48_000;
export const DEFAULT_MAX_SPEED = 1.12;

export const secondaryAudioShape = {
  language: z.enum(['en', 'pt']).default('en'),
  segments: z.array(z.object({
    at: z.number().min(0).describe('início no vídeo, em segundos'),
    until: z.number().positive().optional().describe('fim máximo; sem ele vale o início do próximo trecho'),
    text: z.string().trim().min(1).max(500),
  })).min(1).max(600).optional(),
  voiceFile: z.string().optional().describe('alternativa a segments: um áudio de fala já pronto, do tamanho do vídeo'),
  profileId: z.string().optional(),
  privateTest: z.boolean().optional(),
  maxSpeed: z.number().min(1).max(1.25).default(DEFAULT_MAX_SPEED),
};
const inputSchema = z.object(secondaryAudioShape);

export const planHash = project => createHash('sha256').update(JSON.stringify(project.motion)).digest('hex').slice(0, 16);

/** Encaixa cada fala no seu espaço: acelera até `maxSpeed`; o que não couber volta para o texto ser encurtado. */
export function fitSegments(segments, durations, total, maxSpeed = DEFAULT_MAX_SPEED) {
  return segments.map((segment, index) => {
    const end = Math.min(segment.until ?? Infinity, segments[index + 1]?.at ?? total, total);
    const slot = end - segment.at;
    const speed = slot > 0 ? Math.min(Math.max(1, durations[index] / slot), maxSpeed) : maxSpeed;
    const over = durations[index] / speed - Math.max(0, slot);
    return { index, at: segment.at, slot: round(slot), seconds: round(durations[index]), speed: Math.round(speed * 1000) / 1000, over: over > 0.05 ? round(over) : 0 };
  });
}
const round = value => Math.round(value * 100) / 100;

export function checkSegments(segments, total) {
  for (const [index, segment] of segments.entries()) {
    if (segment.at >= total) throw invalid(`Trecho ${index + 1} começa em ${segment.at} s, depois do fim do vídeo (${round(total)} s)`);
    if (index && segment.at <= segments[index - 1].at) throw invalid(`Trechos fora de ordem: o ${index + 1} não começa depois do anterior`);
    if (segment.until !== undefined && segment.until <= segment.at) throw invalid(`Trecho ${index + 1}: until precisa ser maior que at`);
  }
}
const invalid = message => Object.assign(new Error(message), { code: 'INVALID_SEGMENTS' });

async function seconds(ffprobe, file) {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const value = Number(stdout.trim());
  if (!(value > 0)) throw new Error('Áudio sem duração');
  return value;
}

/** Junta as falas em uma única faixa, com silêncio exato entre elas (contado em amostras, sem acumular erro). */
export async function buildVoiceTrack(ffmpeg, files, fit, total, output, { signal } = {}) {
  const work = await mkdtemp(`${output}.partes-`);
  const samples = value => Math.round(value * RATE);
  const format = ['-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_s16le'];
  try {
    const parts = [];
    const silence = async length => {
      if (length <= 0) return;
      const file = path.join(work, `${parts.length}.wav`);
      await run(ffmpeg, ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `anullsrc=r=${RATE}:cl=stereo`, '-af', `atrim=end_sample=${length}`, ...format, file], { signal });
      parts.push(file);
    };
    let cursor = 0;
    for (const [index, item] of fit.entries()) {
      const start = samples(item.at), end = samples(Math.min(item.at + item.slot, total));
      await silence(start - cursor);
      const file = path.join(work, `${parts.length}.wav`);
      await run(ffmpeg, ['-nostdin', '-v', 'error', '-y', '-i', files[index], '-af', `atempo=${item.speed},aresample=${RATE},apad,atrim=end_sample=${end - start}`, ...format, file], { signal });
      parts.push(file); cursor = end;
    }
    await silence(samples(total) - cursor);
    const list = path.join(work, 'partes.txt');
    await writeFile(list, parts.map(file => `file '${file.replaceAll('\\', '/').replaceAll("'", "'\\''")}'`).join('\n'));
    await run(ffmpeg, ['-nostdin', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', output], { signal });
  } finally { await rm(work, { recursive: true, force: true }); }
}

/** Voz sobre a cama (trilha e efeitos), no mesmo alvo de volume do vídeo, com a duração exata. */
export async function mixSecondary(ffmpeg, bed, voice, output, { total, loudness = -14, signal } = {}) {
  const raw = `${output}.mix.wav`;
  try {
    await run(ffmpeg, ['-nostdin', '-v', 'error', '-y', '-i', bed, '-i', voice, '-filter_complex', '[0:a]apad[bed];[bed][1:a]amix=inputs=2:duration=shortest:normalize=0[a]', '-map', '[a]', '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_f32le', raw], { signal });
    const probe = await run(ffmpeg, ['-nostdin', '-hide_banner', '-nostats', '-i', raw, '-af', 'ebur128', '-f', 'null', '-'], { signal, maxBuffer: 64 * 1024 * 1024 });
    const measured = Number(String(probe.stderr).match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0]);
    const gain = loudness !== null && Number.isFinite(measured) && measured > -70 ? Math.max(-12, Math.min(18, loudness - measured)) : 0;
    await run(ffmpeg, ['-nostdin', '-v', 'error', '-y', '-i', raw, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.7:attack=1:release=60:level=false,apad`, '-t', String(total), '-ar', String(RATE), '-c:a', 'pcm_s16le', output], { signal });
  } finally { await rm(raw, { force: true }); }
}

/** Faixas já geradas, com aviso quando o vídeo mudou depois delas. */
export async function listSecondaryAudio(directory, project) {
  const folder = path.join(path.resolve(directory), 'output', 'audio-secundario');
  const names = (await readdir(folder).catch(() => [])).filter(name => /^audio-(en|pt)\.json$/.test(name));
  const items = await Promise.all(names.map(async name => {
    const meta = JSON.parse(await readFile(path.join(folder, name), 'utf8'));
    const file = path.join(folder, `audio-${meta.language}.wav`);
    return existsSync(file) ? { language: meta.language, name: `audio-secundario/audio-${meta.language}.wav`, file, durationSeconds: meta.durationSeconds, createdAt: meta.createdAt, outdated: !project || meta.planHash !== planHash(project) } : null;
  }));
  return items.filter(Boolean);
}

/** Enfileira a geração. `duration`, `bed` e `synthesize` vêm do app (render, renderer e voz). */
export function startSecondaryAudio({ jobs, activities, directory, input, tools, duration, renderBed, synthesize, loudness }) {
  const { language, segments, voiceFile, profileId, privateTest, maxSpeed } = inputSchema.parse(input);
  if (Boolean(segments) === Boolean(voiceFile)) throw invalid('Envie segments (falas com tempo) ou voiceFile (áudio pronto), um dos dois');
  if (jobs.list({ projectPath: directory }).some(job => job.kind === 'audio.secondary' && ['queued', 'running'].includes(job.state))) throw Object.assign(new Error('Já há um áudio secundário deste projeto na fila'), { code: 'VOICE_BUSY' });
  return jobs.start({ kind: 'audio.secondary', projectPath: directory, label: `Áudio secundário (${language.toUpperCase()})`, run: ({ signal, progress }) => activities.track(directory, 'áudio secundário', async activitySignal => {
    const combined = AbortSignal.any([signal, activitySignal]);
    const project = await readProjectDirectory(directory);
    if (!project.motion?.beats?.length) throw Object.assign(new Error('O áudio secundário usa a composição (plano de motion) do vídeo principal'), { code: 'MOTION_REQUIRED' });
    const total = await duration(project);
    const folder = path.join(path.resolve(directory), 'output', 'audio-secundario');
    await mkdir(folder, { recursive: true });
    const work = await mkdtemp(path.join(folder, '.trabalho-'));
    try {
      let words, voice = path.join(work, 'voz.wav'), fit = null;
      if (segments) {
        checkSegments(segments, total);
        progress({ phase: 'Gerando as falas', done: 0, total: segments.length + 2 });
        const files = await synthesize({ profileId, language, privateTest, directory: path.join(folder, 'falas'), lines: segments.map(item => item.text), signal: combined, onLine: done => progress({ phase: `Gerando as falas (${done}/${segments.length})`, done }) });
        const durations = [];
        for (const file of files) durations.push(await seconds(tools.ffprobe, file));
        fit = fitSegments(segments, durations, total, maxSpeed);
        const long = fit.filter(item => item.over);
        // Falas geradas ficam em cache: encurtar o texto e reenviar só sintetiza o que mudou.
        if (long.length) return { status: 'shorten_text', durationSeconds: round(total), overflow: long.map(item => ({ segment: item.index + 1, at: item.at, slotSeconds: item.slot, spokenSeconds: item.seconds, excessSeconds: item.over, text: segments[item.index].text })) };
        await buildVoiceTrack(tools.ffmpeg, files, fit, total, voice, { signal: combined });
        words = fit.map(item => ({ start: item.at, end: round(item.at + item.seconds / item.speed), text: '' }));
      } else {
        const length = await seconds(tools.ffprobe, voiceFile);
        if (length > total + 0.5) throw invalid(`O áudio tem ${round(length)} s e o vídeo ${round(total)} s; ele não pode passar do fim`);
        voice = path.resolve(voiceFile);
        words = [{ start: 0, end: round(Math.min(length, total)), text: '' }];
      }
      progress({ phase: 'Mixando trilha e efeitos' });
      const bed = path.join(work, 'cama.wav');
      await renderBed(project, { output: bed, words, signal: combined });
      const output = path.join(folder, `.audio-${randomUUID().slice(0, 8)}.wav`);
      await mixSecondary(tools.ffmpeg, bed, voice, output, { total, loudness, signal: combined });
      const target = path.join(folder, `audio-${language}.wav`);
      await rename(output, target);
      await writeFile(path.join(folder, `audio-${language}.json`), JSON.stringify({ language, durationSeconds: round(total), planHash: planHash(project), createdAt: new Date().toISOString(), segments: fit }, null, 2));
      return { status: 'completed', language, file: target, durationSeconds: round(total), fastest: fit ? Math.max(...fit.map(item => item.speed)) : 1 };
    } finally { await rm(work, { recursive: true, force: true }); }
  }) });
}
