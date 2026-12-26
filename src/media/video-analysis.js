import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, realpath, readFile, stat, writeFile, rm, rename } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { sha256File } from './media-service.js';
import { segmentsFromWhisper } from './transcript-store.js';
import { readProjectDirectory } from '../server/project-registry.js';

const execute = promisify(execFile);
async function run(command, args, options) {
  try { return await execute(command, args, options); }
  catch (error) {
    const message = String(error.stderr || error.message).trim().slice(-320);
    throw new Error(command + ': ' + message);
  }
}
const options = z.strictObject({
  path: z.string().min(1), mediaId: z.string().regex(/^media_[a-f0-9]{16}$/),
  start: z.number().min(0).max(86400).default(0), duration: z.number().positive().max(120).default(30),
  frames: z.number().int().min(1).max(24).default(8), mode: z.enum(['sample', 'keyframes']).default('sample'),
  audio: z.boolean().default(false), transcribe: z.boolean().default(false),
  offset: z.number().int().min(0).max(500).default(0), limit: z.number().int().min(1).max(12).default(6),
});
const formats = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm'];
const busy = new WeakSet();
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function analyzeVideo(app, input) {
  const parsed = options.safeParse(input);
  if (!parsed.success) throw new Error('Parâmetros inválidos para análise de vídeo.');
  const { path: directory, mediaId, offset, limit, ...request } = parsed.data;
  await app.ready();
  if (busy.has(app)) throw new Error('Já há uma análise de vídeo em andamento.');
  busy.add(app);
  try {
    return await app.activities.track(directory, 'análise de vídeo', async signal => {
      const project = await readProjectDirectory(directory);
      const item = project.media.find(media => media.id === mediaId);
      if (item?.kind !== 'video' || !['owned','authorized','licensed'].includes(item.rights))
        throw new Error('Use um vídeo importado com direitos confirmados.');
      const hash = item.sha256;
      const extension = path.extname(item.uri).toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(hash) || mediaId !== 'media_' + hash.slice(0, 16) ||
          !['.mp4','.mov','.m4v','.mkv','.webm'].includes(extension)) throw new Error('Objeto de vídeo inválido.');
      const root = await realpath(app.media.root);
      const file = path.join(root, 'objects', hash.slice(0, 2), hash + extension);
      if (await realpath(file) !== file) throw new Error('Link de mídia recusado.');
      const info = await stat(file);
      if (!info.isFile() || info.size > 2 * 1024 ** 3 || info.nlink !== 1) throw new Error('Arquivo irregular ou acima de 2 GiB.');
      const key = digest(['analysis-v1', hash, info.size, info.mtimeMs, info.ctimeMs, request]);
      const cache = path.join(await realpath(app.dataDirectory), 'video-analysis');
      await mkdir(cache, { recursive: true, mode: 0o700 });
      if (await realpath(cache) !== cache) throw new Error('Diretório de análise inválido.');
      const dest = path.join(cache, key);
      const manifest = path.join(dest, 'manifest.json');
      const verified = async target => {
        if (await realpath(target) !== target) throw new Error('Link em cache de análise.');
        const metadata = await stat(target);
        if (!metadata.isFile() || metadata.nlink !== 1 || metadata.size > 5 * 1024 ** 2)
          throw new Error('Artefato de análise inválido.');
      };
      let result;
      try {
        await verified(manifest);
        result = JSON.parse(await readFile(manifest, 'utf8'));
        if (result.key !== key) throw new Error('Manifesto desatualizado.');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const cached = Boolean(result);
      if (!cached) {
        if (await sha256File(file) !== hash) throw new Error('Conteúdo do vídeo mudou.');
        const work = await mkdtemp(path.join(cache, '.work-'));
        try {
          result = await extract(app, file, work, request, signal);
          result.key = key;
          await writeFile(path.join(work, 'manifest.json'), JSON.stringify(result), { flag: 'wx' });
          await rename(work, dest);
        } finally { await rm(work, { recursive: true, force: true }); }
      }
      const { frames, segments, ...summary } = result;
      if (!Array.isArray(frames) || frames.length > 24 || !Array.isArray(segments) || segments.length > 500)
        throw new Error('Manifesto inválido.');
      const artifacts = frames.map((_, i) => 'frame-' + String(i + 1).padStart(3, '0') + '.jpg');
      if (frames.length) artifacts.push('sheet.jpg');
      if (summary.audio) artifacts.push('audio.wav');
      if (summary.transcribed) artifacts.push('transcript.json');
      await Promise.all(artifacts.map(name => verified(path.join(dest, name))));
      const total = Math.max(frames.length, segments.length);
      return { mediaId, revision: project.revision, cached, manifest, ...summary,
        audio: summary.audio ? path.join(dest, 'audio.wav') : null,
        sheet: frames.length ? path.join(dest, 'sheet.jpg') : null,
        transcript: summary.transcribed ? path.join(dest, 'transcript.json') : null,
        frameCount: frames.length, segmentCount: segments.length,
        frames: frames.slice(offset, offset + limit).map((seconds, i) => ({
          seconds, file: path.join(dest, 'frame-' + String(offset + i + 1).padStart(3, '0') + '.jpg'),
        })),
        segments: segments.slice(offset, offset + limit), offset,
        nextOffset: offset + limit < total ? offset + limit : null,
      };
    }, { cancellable: true });
  } finally { busy.delete(app); }
}

async function extract(app, file, work, request, signal) {
  const opts = { signal, timeout: 45000, maxBuffer: 512 * 1024, killSignal: 'SIGKILL', cwd: work };
  const probe = await run('ffprobe', ['-v','error', ...formats, '-show_entries',
    'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate', '-of','json', file], opts);
  const { streams, format } = JSON.parse(probe.stdout);
  const video = streams.find(s => s.codec_type === 'video');
  const hasAudio = streams.some(s => s.codec_type === 'audio');
  const duration = Number(format.duration);
  if (!video || !(video.width * video.height <= 4096 * 2160) || !Number.isFinite(duration) || duration <= request.start)
    throw new Error('Vídeo ausente, acima de 4K ou trecho inválido.');
  const seconds = Math.min(request.duration, duration - request.start);
  const start = String(request.start);
  const base = ['-nostdin','-hide_banner','-threads','2', ...formats, '-ss', start];
  const keyframes = request.mode === 'keyframes';
  const step = seconds / request.frames;
  const filters = ['trim=duration=' + seconds,
    ...(keyframes ? [] : ["select='isnan(prev_selected_t)+gte(t-prev_selected_t," + step + ")'"]),
    'trim=end_frame=' + request.frames, 'showinfo', 'scale=480:270:force_original_aspect_ratio=decrease',
    'pad=480:270:(ow-iw)/2:(oh-ih)/2', 'setsar=1'];
  const { stderr } = await run('ffmpeg', [...base, ...(keyframes ? ['-skip_frame','nokey'] : []),
    '-i', file, '-map','0:v:0','-an','-vf',filters.join(','), '-fps_mode','vfr',
    '-frames:v', String(request.frames), '-threads','1', 'frame-%03d.jpg'], opts);
  const frames = [...stderr.matchAll(/Parsed_showinfo[^\n]*?\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:([\d.e+-]+)/g)]
    .map(match => Number((request.start + Number(match[1])).toFixed(4)));
  if (frames.length > request.frames || frames.some(n => !Number.isFinite(n))) throw new Error('Tempos de quadro inválidos.');
  if (frames.length) {
    await Promise.all(frames.map((_, i) => stat(path.join(work, 'frame-' + String(i + 1).padStart(3,'0') + '.jpg'))));
    await run('ffmpeg', ['-nostdin','-v','error','-i','frame-%03d.jpg','-vf',
      'scale=240:135,tile=4x' + Math.ceil(frames.length / 4), '-frames:v','1','-threads','1','sheet.jpg'], opts);
  }
  const audio = hasAudio && (request.audio || request.transcribe);
  const wav = path.join(work, 'audio.wav');
  if (audio) await run('ffmpeg', [...base, '-v','error','-i',file,'-map','0:a:0','-vn','-t',String(seconds),
    '-ac','1','-ar','16000','-c:a','pcm_s16le',wav], opts);
  let segments = [];
  const transcribed = audio && request.transcribe;
  if (transcribed) {
    await app.requireFeature('transcription');
    const engine = await app.mediaOps.transcriberFactory();
    const output = await engine.transcribe(wav, { signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]) });
    segments = segmentsFromWhisper(output.json).map(s => ({
      start: request.start + s.start, end: request.start + s.end, text: s.text.slice(0, 500),
    }));
    if (segments.length > 500) throw new Error('Reduza o intervalo da transcrição.');
    await writeFile(path.join(work, 'transcript.json'), JSON.stringify(segments));
  }
  return { video, duration, start: request.start, seconds, mode: request.mode, hasAudio, audio, transcribed,
    frames, segments, ...(transcribed ? { engine: 'whisper-large-v3', language: 'pt' } : {}) };
}
