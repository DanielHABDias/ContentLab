import { OMNIVOICE_PRESET, OMNIVOICE_MODEL } from '../core/voice-modes.js';
import { numberTakes } from './take-numbering.js';
import { scriptChapters } from '../core/script.js';
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { sha256File } from '../media/media-service.js';

const run = promisify(execFile);

import { DEFAULT_TREATMENT, normalizeTreatment, PAUSE_STYLES } from './treatment-settings.js';
export { DEFAULT_TREATMENT, normalizeTreatment };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MIN_PAUSE_MS = 120;
const SILENCE_PEAK_DBFS = -42;
const QUIET_TAIL_GUARD = .045;

async function quietSegments(ffmpeg, file, {signal} = {}) {
  const {stderr} = await run(ffmpeg, ['-hide_banner','-nostats','-i',file,'-af',`silencedetect=noise=${SILENCE_PEAK_DBFS}dB:duration=${MIN_PAUSE_MS / 1000}`,'-f','null','-'], {
    signal, timeout: 30 * 60_000, maxBuffer: 16 * 1024 * 1024,
  });
  const quiet = [];
  let start = null;
  for (const event of stderr.matchAll(/silence_(start|end):\s*([\d.e+-]+)/g)) {
    const time = Number(event[2]);
    if (event[1] === 'start') start = time;
    else if (start !== null && time > start) { quiet.push({start, end:time}); start = null; }
  }
  return quiet;
}

/** Only remove intersections of the speech detector's gaps and measured quiet spans. */
function confirmQuietCuts(plan, quiet, duration) {
  const pieces = [];
  let cursor = 0, quietIndex = 0, removed = 0;
  const considerGap = (start, end) => {
    while (quietIndex < quiet.length && quiet[quietIndex].end <= start) quietIndex++;
    for (let index = quietIndex; index < quiet.length && quiet[index].start < end; index++) {
      const from = Math.max(start, quiet[index].start + QUIET_TAIL_GUARD), to = Math.min(end, quiet[index].end);
      if (to - from < MIN_PAUSE_MS / 1000) continue;
      if (from > cursor) pieces.push({start:cursor, end:from});
      cursor = to; removed += to - from;
    }
  };
  let gapStart = 0;
  for (const piece of plan.pieces) { considerGap(gapStart, piece.start); gapStart = piece.end; }
  considerGap(gapStart, duration);
  if (cursor < duration) pieces.push({start:cursor, end:duration});
  return {pieces, removedSeconds:round(removed, 2)};
}

/** Trechos de fala (em segundos) detectados pelo Silero VAD. */
export async function speechSegments({ binary, model }, file, { signal, padMs = 30 } = {}) {
  const { stdout, stderr } = await run(binary, ['--vad-model', model, '--file', path.resolve(file), '--no-prints', '--vad-min-silence-duration-ms', String(MIN_PAUSE_MS), '--vad-speech-pad-ms', String(padMs)], { timeout: 30 * 60_000, maxBuffer: 16 * 1024 * 1024, signal });
  // O exemplo do whisper.cpp imprime os tempos em centésimos de segundo.
  return [...`${stdout}\n${stderr}`.matchAll(/start = ([\d.]+), end = ([\d.]+)/g)].map(match => ({ start: Number(match[1]) / 100, end: Number(match[2]) / 100 })).filter(item => item.end > item.start);
}

/**
 * Plano de edição a partir dos trechos de fala: cada fala ganha uma folga curta, as pausas
 * longas são encurtadas conforme o ritmo escolhido. O som natural das pausas permanece.
 */
export function editPlan(segments, duration, input) {
  const settings = normalizeTreatment(input);
  if (settings.pauseStyle === 'original' || !segments.length) return null;
  const {seconds: pauseSeconds, before: PRE, after: POST, edge: EDGE} = PAUSE_STYLES[settings.pauseStyle];
  const spans = [];
  for (const segment of segments) {
    const start = clamp(segment.start - PRE, 0, duration); const end = clamp(segment.end + POST, 0, duration);
    const last = spans.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end); else spans.push({ start, end });
  }
  const pieces = []; const gapLength = (length, limit) => Math.min(length, limit);
  const gap = (from, to, limit) => {
    const length = gapLength(to - from, limit);
    if (length < 0.01) return;
    pieces.push({ start: round(from), end: round(from + length) });
  };
  gap(0, spans[0].start, EDGE);
  spans.forEach((span, index) => { pieces.push({ start: round(span.start), end: round(span.end) }); if (spans[index + 1]) gap(span.end, spans[index + 1].start, Math.max(0, pauseSeconds - PRE - POST)); });
  gap(spans.at(-1).end, duration, Math.max(EDGE, .2));
  // Keep contiguous pieces together: only actual cuts require separate spans.
  const contiguous = [];
  for (const piece of pieces) {
    const last = contiguous.at(-1);
    if (last && last.end === piece.start) last.end = piece.end;
    else contiguous.push(piece);
  }
  const kept = contiguous.reduce((sum, piece) => sum + (piece.end - piece.start), 0);
  return { pieces: contiguous, removedSeconds: round(Math.max(0, duration - kept), 2) };
}

async function applyEdit(ffmpeg, source, target, plan, {signal}) {
  return renderParts(ffmpeg, plan.pieces.map(piece => ({file:source, ...piece})), target, {signal});
}

/** Join saved takes, optionally cut confirmed silence, and apply only user-selected gain. */
export async function treatParts(ffmpeg, parts, output, settingsInput, { rawOutput, limitSeconds = null, signal, ai = {}, onProgress = () => {} } = {}) {
  const settings = normalizeTreatment(settingsInput), target = path.resolve(output);
  await mkdir(path.dirname(target),{recursive:true});
  const raw = `${target}.juntado.wav`, edited = `${target}.editado.wav`;
  const total = 2 + Number(settings.pauseStyle !== 'original'); let done = 0;
  const report = phase => onProgress({phase,done,total});
  try {
    report('Juntando takes');
    if (rawOutput) await renderParts(ffmpeg, parts.map(p=>({...p,file:p.originalFile||p.file})), rawOutput, {limitSeconds,signal});
    await renderParts(ffmpeg, parts, raw, {limitSeconds,signal}); done++;
    let current = raw, plan = null;
    if(settings.pauseStyle !== 'original') {
      report('Ajustando o ritmo dos cortes');
      if(!ai.vad?.binary||!ai.vad?.model)throw Object.assign(new Error('Detecção de pausas indisponível. Prepare os recursos de narração em Dependências.'),{code:'DEPENDENCY_MISSING'});
      const duration=(await measureAudio({ffmpeg,ffprobe:ai.ffprobe||'ffprobe'},current)).durationSeconds;
      plan=editPlan(await speechSegments(ai.vad,current,{signal,padMs:PAUSE_STYLES[settings.pauseStyle].detectorPadMs}),duration,settings);
      if (plan?.removedSeconds > .01) {
        plan = confirmQuietCuts(plan, await quietSegments(ffmpeg, current, {signal}), duration);
        if (plan.removedSeconds > .01) { await applyEdit(ffmpeg,current,edited,plan,{signal}); current=edited; }
      }
      done++;
    }
    report('Salvando a narração final');
    signal?.throwIfAborted();
    if (settings.volumePercent === 100) await copyFile(current, target);
    else await ffmpegRun(ffmpeg, ['-i', current, '-af', `volume=${settings.volumePercent / 100}`, ...WAV_OUT, '-y', target], {signal, target});
    done++;
    report('Narração pronta'); return {target, removedSeconds:plan?.removedSeconds||0};
  }finally{await Promise.all([edited,raw].map(file=>rm(file,{force:true})));}
}

const WAV_OUT = ['-c:a', 'pcm_f32le', '-ar', '48000', '-ac', '1'];

/** Converte qualquer áudio/vídeo em WAV PCM 48 kHz mono. */
export async function toWav(ffmpeg, source, target, { signal } = {}) {
  await ffmpegRun(ffmpeg, ['-i', path.resolve(source), '-vn', ...WAV_OUT, '-y', target], { signal, target });
}

/**
 * Monta trechos (com corte não destrutivo) e aplica filtros em um único passo.
 * `parts`: [{ file, start?, end? }]. `limitSeconds` gera só o começo (preview).
 */
export async function renderParts(ffmpeg, parts, output, { filters = [], limitSeconds = null, signal } = {}) {
  if (!parts.length) throw new Error('Selecione ao menos um take');
  const files = [...new Set(parts.map(part => part.file))];
  const inputs = files.flatMap(file => ['-i', file]);
  const chains = parts.map((part, index) => {
    const trim = part.end > 0 ? `atrim=start=${round(part.start || 0)}:end=${round(part.end)},` : part.start > 0 ? `atrim=start=${round(part.start)},` : '';
    return `[${files.indexOf(part.file)}:a]${trim}asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=mono${part.speed && part.speed !== 1 ? `,atempo=${part.speed}` : ''}${part.gapAfter > 0 ? `,apad=pad_dur=${part.gapAfter}` : ''}[p${index}]`;
  });
  const joined = `${parts.map((_, index) => `[p${index}]`).join('')}concat=n=${parts.length}:v=0:a=1[joined]`;
  const tail = filters.length ? `;[joined]${filters.join(',')}[out]` : ';[joined]anull[out]';
  const target = path.resolve(output);
  await mkdir(path.dirname(target), { recursive: true });
  await ffmpegRun(ffmpeg, [...inputs, '-filter_complex', `${chains.join(';')};${joined}${tail}`, '-map', '[out]', ...(limitSeconds ? ['-t', String(limitSeconds)] : []), ...WAV_OUT, '-y', target], { signal, target });
  return target;
}

/** Duração, formato, pico verdadeiro e loudness integrado (EBU R128). */
export async function measureAudio({ ffmpeg = 'ffmpeg', ffprobe = 'ffprobe' }, file) {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,sample_rate,channels:format=duration,format_name', '-of', 'json', path.resolve(file)], { timeout: 60_000 });
  const probe = JSON.parse(stdout); const stream = probe.streams?.[0];
  if (!stream) throw new Error('Arquivo sem áudio');
  const { stderr } = await run(ffmpeg, ['-hide_banner', '-nostats', '-i', path.resolve(file), '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { timeout: 30 * 60_000, maxBuffer: 8 * 1024 * 1024 });
  const lufs = [...stderr.matchAll(/\bI:\s+(-?[\d.]+|-inf) LUFS/g)].at(-1)?.[1];
  const peak = [...stderr.matchAll(/Peak:\s+(-?[\d.]+|-inf) dBFS/g)].at(-1)?.[1];
  const number = value => (value === undefined || value === '-inf' ? null : Number(value));
  const measures = { durationSeconds: round(Number(probe.format?.duration || 0)), codec: stream.codec_name, sampleRate: Number(stream.sample_rate), channels: Number(stream.channels), container: probe.format?.format_name || null, integratedLufs: number(lufs), truePeakDb: number(peak) };
  measures.wav48kMono = ['pcm_s16le', 'pcm_s24le', 'pcm_s32le', 'pcm_f32le'].includes(measures.codec) && measures.sampleRate === 48000 && measures.channels === 1 && /wav/.test(measures.container || '');
  return measures;
}

/** Cenas narráveis do roteiro: parágrafos da abertura, desenvolvimento e payoff (direção visual e fontes não são narradas). */
export const OMNIVOICE_REACTIONS = Object.freeze(["laughter","sigh","confirmation-en","question-en","question-ah","question-oh","question-ei","question-yi","surprise-ah","surprise-oh","surprise-wa","surprise-yo","dissatisfaction-hnn"]);
const nativeReaction = tag => OMNIVOICE_REACTIONS.includes(tag);
function voiceSceneFields(lines,text){
 const voiceText=lines.map(line=>line.voiceText||line.text).join(" ");
 return {...(voiceText!==text?{voiceText}:{}),...(lines.some(line=>line.voiceStyle==="whisper")?{voiceStyle:"whisper"}:{})};
}
export const SCENE_SECTIONS = { hook: 'Abertura', development: 'Desenvolvimento', payoff: 'Payoff' };
export function scenesFromScript(script = {}) {
  const scenes = [];
  if (Array.isArray(script.chapters)) {
    for (const chapter of scriptChapters(script)) for (const block of chapter.blocks) {
      if (block.type !== 'narration') continue;
      const lines = scriptLines(block.text);
      const text = lines.map(line => line.text).join(' ');
      if (text) scenes.push({ id: block.id, section: chapter.id, chapterId: chapter.id, chapterTitle: chapter.title, label: [chapter.title, block.title || 'Narração'].filter(Boolean).join(' · '), text, characters: text.length, lines, ...voiceSceneFields(lines,text) });
    }
    return scenes;
  }
  for (const [section, label] of Object.entries(SCENE_SECTIONS)) {
    const paragraphs = String(script[section] || '').split(/\n\s*\n/).map(scriptLines).filter(lines => lines.length);
    for (const [index, lines] of paragraphs.entries()) {
      const text = lines.map(line => line.text).join(' ');
      scenes.push({ id: `${section}-${index + 1}`, section, label: `${label} ${index + 1}`, text, characters: text.length, lines, ...voiceSceneFields(lines,text) });
    }
  }
  return scenes;
}

/**
 * Linhas faladas de um parágrafo do roteiro. A direção visual entre colchetes (ex.: "[evidencia: capa.jpg]")
 * guia a montagem e nunca é narrada, lida pela voz, legendada nem posta em slide.
 */
export function scriptLines(paragraph = '') {
  return String(paragraph).split(/\n/).map(raw => {
    const tags=[...raw.matchAll(/\[([^\]]*)\]/g)].map(match=>match[1].trim()).filter(Boolean);
    const direction=tags.filter(tag=>!nativeReaction(tag)&&tag!=="voice: whisper");
    const text=raw.replace(/\[[^\]]*\]/g,' ').replace(/\s+/g,' ').trim();
    const voiceText=raw.replace(/\[([^\]]*)\]/g,(match,tag)=>nativeReaction(tag.trim())?' '+match+' ':' ').replace(/\s+/g,' ').trim();
    return {text,direction:direction.join('; ')||null,...(voiceText!==text?{voiceText}:{}),...(tags.includes("voice: whisper")?{voiceStyle:"whisper"}:{})};
  }).filter(line => line.text);
}

/** Keep speech generation bounded even if a script block contains a whole
 * chapter. Prefer sentence boundaries, then words; never split reaction tags.
 * A short block is passed to the engine unchanged. */
export function splitSpeech(text, max = 360) {
  const input = String(text).trim();
  if (input.length <= max) return [input];
  const chunks = [];
  let current = '';
  const append = part => {
    const next = current ? current + ' ' + part : part;
    if (next.length <= max) current = next;
    else { if (current) chunks.push(current); current = part; }
  };
  for (const item of new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(input)) {
    const sentence = item.segment.trim();
    if (!sentence) continue;
    if (sentence.length <= max) append(sentence);
    else for (const token of sentence.match(/\[[^\]]+\]|\S+/g) || []) append(token);
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Chave de cache de uma cena gerada: muda se texto, perfil, amostra ou modelo mudarem. */
export function generationKey({ model = OMNIVOICE_MODEL, profile, text, voiceStyle }) {
  return createHash('sha256').update(JSON.stringify({ model, profile: profile.id, sample: profile.sampleSha256, reference: profile.referenceText, ...(profile.kind === 'design' ? { design: profile.instruct, seed: profile.seed } : {}), ...(voiceStyle?{voiceStyle}:{}), ...(splitSpeech(text).length > 1 ? { segmentation: 'sentence-words-360-v1' } : {}), text: text.trim() })).digest('hex').slice(0, 32);
}

const EMPTY = () => ({ schema: 'contentlab-narration-v1', revision: 0, takes: [], treatment: { ...DEFAULT_TREATMENT }, assembled: null });

/**
 * Sessão de narração do projeto em `<projeto>/narration/`: takes com original
 * preservado, cortes não destrutivos, ordem, tratamento e montagem. Revisão
 * otimista no manifesto; escritas serializadas no processo.
 */
export class NarrationStore {
  static #queues = new Map();

  constructor(projectDirectory) { this.root = path.join(path.resolve(projectDirectory), 'narration'); this.manifest = path.join(this.root, 'narration.json'); }

  async read() {
    try { return numberTakes({ ...EMPTY(), ...JSON.parse(await readFile(this.manifest, 'utf8')) }); }
    catch (error) { if (error.code === 'ENOENT') return EMPTY(); throw error; }
  }

  /** Aplica `change(session)` com conferência de revisão; devolve a sessão salva. */
  async mutate(baseRevision, change) {
    const previous = NarrationStore.#queues.get(this.manifest) || Promise.resolve();
    const next = previous.catch(() => {}).then(async () => {
      const session = await this.read();
      if (baseRevision !== undefined && baseRevision !== null && baseRevision !== session.revision) throw Object.assign(new Error(`A narração mudou (revisão ${session.revision}); recarregue antes de salvar`), { code: 'NARRATION_CONFLICT' });
      const result = await change(session);
      numberTakes(session);
      session.revision += 1;
      await mkdir(this.root, { recursive: true });
      const temporary = `${this.manifest}.${randomUUID()}.tmp`;
      await writeFile(temporary, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 });
      await rename(temporary, this.manifest);
      return { session, result };
    });
    NarrationStore.#queues.set(this.manifest, next);
    try { return await next; } finally { if (NarrationStore.#queues.get(this.manifest) === next) NarrationStore.#queues.delete(this.manifest); }
  }

  resolve(relative) {
    const target = path.resolve(this.root, relative);
    if (!target.startsWith(`${this.root}${path.sep}`)) throw new Error('Caminho fora da narração');
    return target;
  }

  takeDirectory(id) { if (!/^take_[a-z0-9]{6,32}$/.test(id)) throw new Error('ID de take inválido'); return path.join(this.root, 'takes', id); }

  /**
   * Cria um take: guarda o original como veio e um WAV 48 kHz mono de trabalho.
   * `extra` (perfil, cena, chave) marca takes de voz gerada.
   */
  async createTake({ source, name, origin, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', signal, extra = {}, moveSource = false, capture = null }) {
    const id = `take_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const directory = this.takeDirectory(id);
    await mkdir(directory, { recursive: true });
    try {
      const extension = capture ? '.wav' : (path.extname(source).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || ['.bin'])[0];
      const original = path.join(directory, `original${extension}`);
      if (moveSource) await rename(source, original).catch(async () => { await copyFile(source, original); await rm(source, { force: true }); });
      else await copyFile(path.resolve(source), original);
      const work = path.join(directory, 'take.wav');
      if (['deepfilternet3-pcm-v1','deepfilternet3-pcm-v2'].includes(capture)) {
        const { stdout } = await run(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels', '-of', 'json', original]);
        const audio = JSON.parse(stdout).streams?.[0];
        if (audio?.codec_name !== 'pcm_f32le' || audio.channels !== 2 || Number(audio.sample_rate) !== 48000) throw new Error('Captura de narração inválida');
        const raw = path.join(directory, 'original.wav');
        const incoming = path.join(directory, 'capture.wav');
        await rename(original, incoming);
        await ffmpegRun(ffmpeg, ['-i', incoming, '-af', 'pan=mono|c0=c0', '-c:a', 'pcm_f32le', '-ar', '48000', '-y', raw], { signal, target: raw });
        await ffmpegRun(ffmpeg, ['-i', incoming, '-af', 'pan=mono|c0=c1', '-c:a', 'pcm_f32le', '-ar', '48000', '-y', work], { signal, target: work });
        await rm(incoming);
      } else await toWav(ffmpeg, original, work, { signal });
      const measures = await measureAudio({ ffmpeg, ffprobe }, work);
      if (!(measures.durationSeconds > 0.05)) throw new Error('Áudio vazio ou curto demais');
      return { id, name: String(name || 'Take').slice(0, 80), origin, original: path.relative(this.root, original), file: path.relative(this.root, work), sha256: await sha256File(work), durationSeconds: measures.durationSeconds, trim: null, createdAt: new Date().toISOString(), ...(capture ? { capture } : {}), ...extra };
    } catch (error) { await rm(directory, { recursive: true, force: true }); throw error; }
  }

  async removeTakeFiles(id) { await rm(this.takeDirectory(id), { recursive: true, force: true }); }
}

/**
 * Texto de leitura para perfis: a pessoa pode escolher um trecho curto com
 * ritmo, pronúncia e emoção apropriados após gravar uma referência mais longa. Quem gravar pode corrigir o texto se trocar palavras.
 */
export const VOICE_SAMPLE_TEXT = `Olá! Este é o meu perfil de voz para o Content Lab. Vou ler este texto com calma, do jeito que eu falo nos meus vídeos. Hoje o céu amanheceu limpo, e a cidade acordou devagar: o padeiro abriu a porta às seis e quinze, o ônibus passou lotado e alguém gritou lá da esquina. Você já reparou como cada lugar tem um som próprio? Na praia, as ondas quebram sem pressa; na floresta, os pássaros conversam entre os galhos; no centro, as buzinas não param nunca. Eu gosto de histórias que começam pequenas e crescem aos poucos. Um detalhe, uma pergunta, uma ideia que ninguém tinha percebido. Então eu pesquiso, escrevo, gravo e edito, até tudo fazer sentido. Será que vai dar certo? Às vezes dá, às vezes não. Mas cada vídeo me ensina alguma coisa nova. Obrigado por ouvir até aqui, e até a próxima!`;

/** Frase curta gerada com o perfil para a pessoa conferir como a voz clonada ficou. */
export const VOICE_CHECK_PHRASE = 'Testando a minha voz clonada no Content Lab. Será que ficou parecido? Fala comigo nos comentários!';

/** Perfis de voz globais (`<dados>/voices/<id>/`), sempre com consentimento do titular. */
export class VoiceProfileStore {
  constructor(root) { this.root = path.resolve(root); }

  #dir(id) { if (!/^voice_[a-z0-9]{6,32}$/.test(id)) throw new Error('ID de perfil inválido'); return path.join(this.root, id); }

  async create({ name, holder, consent, referenceText, samplePath, originalSamplePath, sourcePath, cleanup, referenceSelection, model = OMNIVOICE_MODEL, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe' }) {
    if (consent !== true || !String(holder || '').trim()) throw Object.assign(new Error('Consentimento explícito do titular é obrigatório'), { code: 'CONSENT_REQUIRED' });
    if (!String(referenceText || '').trim()) throw Object.assign(new Error('Digite exatamente o texto lido na amostra'), { code: 'REFERENCE_TEXT_REQUIRED' });
    if (!String(name || '').trim()) throw new Error('Dê um nome ao perfil');
    const info = await stat(path.resolve(samplePath)).catch(() => null);
    if (!info?.isFile()) throw new Error('Amostra inválida');
    const id = `voice_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const directory = this.#dir(id);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    try {
      const sample = path.join(directory, 'sample.wav');
      await toWav(ffmpeg, samplePath, sample);
      let originalSample = null, sourceFile = null;
      if(originalSamplePath){originalSample=path.join(directory,'original.wav');await copyFile(originalSamplePath,originalSample);}
      if(sourcePath){sourceFile=path.join(directory,'source'+path.extname(sourcePath).toLowerCase());await copyFile(sourcePath,sourceFile);}
      const measures = await measureAudio({ ffmpeg, ffprobe }, sample);
      if (measures.durationSeconds < 3 || measures.durationSeconds > 20.015) throw new Error(`A amostra deve ter de 3 a 20 segundos (tem ${measures.durationSeconds.toFixed(1)} s)`);
      if (measures.integratedLufs === null || measures.integratedLufs < -50) throw new Error('A amostra está silenciosa demais');
      const value = { schema: 'contentlab-voice-profile-v1', id, name: String(name).trim().slice(0, 80), samplePath: sample, sampleSha256: await sha256File(sample), ...(originalSample?{originalSamplePath:originalSample,originalSampleSha256:await sha256File(originalSample)}:{}),...(sourceFile?{sourcePath:sourceFile,sourceSha256:await sha256File(sourceFile)}:{}),...(cleanup?{cleanup}:{}), referenceText: String(referenceText).trim(), consent: { granted: true, holder: String(holder).trim().slice(0, 120), grantedAt: new Date().toISOString(), statement: 'O titular autorizou o uso da própria voz para gerar narrações neste computador.' }, measures, model, ...(referenceSelection ? {referenceSelection} : {}), createdAt: new Date().toISOString() };
      await writeFile(path.join(directory, 'profile.json'), `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
      return value;
    } catch (error) { await rm(directory, { recursive: true, force: true }); throw error; }
  }

  /** Built-in voice design: no human recording, so never fabricate holder consent. */
  async ensureOmniPreset() {
    const directory = this.#dir(OMNIVOICE_PRESET.id);
    await mkdir(directory, { recursive:true, mode:0o700 });
    const value = { schema:'contentlab-voice-profile-v1', ...OMNIVOICE_PRESET, referenceText:null, model:OMNIVOICE_MODEL, createdAt:new Date().toISOString() };
    await writeFile(path.join(directory,'profile.json'), JSON.stringify(value), {mode:0o600, flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});
    return this.read(value.id);
  }

  async read(id) {
    try { return JSON.parse(await readFile(path.join(this.#dir(id), 'profile.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') throw Object.assign(new Error('Perfil de voz não encontrado'), { code: 'UNKNOWN_PROFILE' }); throw error; }
  }

  async list() {
    const entries = await readdir(this.root, { withFileTypes: true }).catch(() => []);
    const profiles = [];
    for (const entry of entries.filter(item => item.isDirectory() && item.name.startsWith('voice_'))) { try { profiles.push(await this.read(entry.name)); } catch { /* perfil incompleto é ignorado */ } }
    return profiles.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** Caminho da amostra "como ficou" (frase curta gerada com o próprio perfil). */
  checkSamplePath(id) { return path.join(this.#dir(id), 'check.wav'); }

  /** Registra no perfil a amostra gerada para conferência; não toca na amostra gravada. */
  async recordCheckSample(id, { phrase, measures }) {
    const profile = await this.read(id);
    const value = { ...profile, checkSample: { file: this.checkSamplePath(id), phrase, measures, generatedAt: new Date().toISOString() } };
    await writeFile(path.join(this.#dir(id), 'profile.json'), `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    return value;
  }

  async remove(id) { await rm(this.#dir(id), { recursive: true, force: true }); }
}

async function ffmpegRun(ffmpeg, args, { signal, target }) {
  try { await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...args], { timeout: 6 * 60 * 60_000, maxBuffer: 8 * 1024 * 1024, signal }); }
  catch (error) {
    await rm(target, { force: true });
    if (signal?.aborted) throw Object.assign(new Error('Cancelado'), { code: 'CANCELLED' });
    throw new Error(`Falha de áudio: ${`${error.stderr || error.message}`.trim().split(/\r?\n/).slice(-2).join(' ')}`);
  }
}

function round(value, digits = 3) { const factor = 10 ** digits; return Math.round(value * factor) / factor; }

