import { workEstimate, voiceEstimate } from './job-timing.js';
import { takeSegments, validateSegments } from '../audio/audio-edits.js';
import { OmniVoiceVoice } from '../audio/omnivoice-voice.js';
import { OmniVoiceRuntime } from '../audio/omnivoice-runtime.js';
import { voiceMode, VOICE_MODES, voiceIdentity, OMNIVOICE_SAMPLE_LIMIT, OMNIVOICE_REFERENCE_MAX, OMNIVOICE_PRESET, OMNIVOICE_MODEL, omniVoiceModel, voicePrecision, OMNIVOICE_STEPS } from '../core/voice-modes.js';
import { copyFile, mkdir, mkdtemp, rm, stat, realpath, readFile, writeFile, rename } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { NarrationStore, VOICE_CHECK_PHRASE, VOICE_SAMPLE_TEXT, VoiceProfileStore, generationKey, measureAudio, normalizeTreatment, renderParts, scenesFromScript, splitSpeech, toWav, treatParts } from '../audio/narration-service.js';
import os from 'node:os';
import { processAlive, readLock, withProjectLock } from '../core/project-lock.js';
import { LifecycleError } from './project-lifecycle.js';
import { readProjectDirectory } from './project-registry.js';
import { TranscriptStore, validWordTimings, hasRunawayRepetition } from '../media/transcript-store.js';
import { sha256File } from '../media/media-service.js';
import { cleanAutomatically,chooseNoiseProfile,AUTOMATIC_RECIPE } from '../audio/voice-cleanup.js';
import { NoiseProfileStore } from '../audio/noise-profile-store.js';
import { extractCleanCapture, extractRawCapture } from '../audio/denoise.js';
import { VoiceClipStore, voiceClipInput } from '../audio/voice-clip-store.js';
import { CAPTURE_FORMAT } from '../audio/capture-preset.js';
import { VOICE_CLIP_RECORD_LIMIT_SECONDS } from '../core/voice-clip-limits.js';

const AUDIO_EXTENSIONS = ['.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.webm', '.mp4', '.mov', '.mkv'];
const MAX_UPLOAD = 2 * 1024 ** 3;
const PREVIEW_SECONDS = 20;

/**
 * Narração e voz (F17): takes gravados/importados, cortes e ordem não destrutivos,
 * tratamento com preview, montagem medida e voz clonada OmniVoice em fila por cena,
 * com cache e consentimento obrigatório. Usa a mesma fila de jobs da mídia.
 */
export class NarrationOperations {
  constructor(app, { voice = null, voiceCleanup = cleanAutomatically } = {}) {
    this.app = app;
    this.cleanVoice=voiceCleanup;this.noiseQueue=Promise.resolve();
    this.voiceFactory = voice || (async (settings = app.settings.voice) => {
      const mode = voiceMode(settings?.mode);
      if (mode.id === 'omnivoice') return new OmniVoiceVoice({ settings:{...settings}, toolsDirectory:app.setup.toolsDirectory, tools:this.tools, planner:() => app.setup.voicePlan({mode:mode.id,precision:voicePrecision(settings?.precision)}), onMeasured:value => app.setup.recordCalibration(omniVoiceModel(settings)+':steps'+OMNIVOICE_STEPS, value) });
      throw new LifecycleError('OMNIVOICE_TEST_ONLY','Ative o OmniVoice somente para testes privados nas Configurações.');
    });
  }

  get jobs() { return this.app.mediaOps.jobs; }
  get profiles() { return new VoiceProfileStore(path.join(this.app.dataDirectory, 'voices')); }
  get omni() { return this.app.settings.voice?.mode === 'omnivoice'; }
  async profileList() {
    if (this.omni) await this.profiles.ensureOmniPreset();
    return await this.profiles.list();
  }
  profileAvailable(profile) {
    if (profile.kind === 'design') return this.omni && profile.id === OMNIVOICE_PRESET.id;
    return this.omni && (profile.measures?.durationSeconds >= 3 && profile.measures?.durationSeconds <= OMNIVOICE_REFERENCE_MAX+.01);
  }
  publicProfile(profile) { return {...publicProfile(profile), available:this.profileAvailable(profile)}; }
  async connect({ start = false } = {}) {
    await this.app.ready();
    if (!this.omni || this.app.settings.voice.privateTest !== true) throw new LifecycleError('OMNIVOICE_TEST_ONLY','Selecione o OmniVoice e confirme o teste privado nas Configurações.');
    return new OmniVoiceRuntime({toolsDirectory:this.app.setup.toolsDirectory,precision:this.app.settings.voice?.precision}).inspect();
  }
  async #generationProfile(id) {
    if (id === OMNIVOICE_PRESET.id && this.omni) await this.profiles.ensureOmniPreset();
    if (!this.omni || this.app.settings.voice.privateTest !== true) throw new LifecycleError('OMNIVOICE_TEST_ONLY','Ative o OmniVoice somente para testes privados.');
    const profile = await this.profiles.read(id);
    if (profile.kind !== 'design' && (!profile.consent?.granted || !profile.consent?.holder)) throw new LifecycleError('CONSENT_REQUIRED','Perfil sem consentimento do titular.');
    if (this.omni && profile.kind !== 'design') {
      const expected=path.join(this.profiles.root,profile.id,'sample.wav');
      if (path.resolve(profile.samplePath || '') !== expected || await realpath(expected).catch(()=>null) !== await realpath(path.join(this.profiles.root,profile.id)).then(dir=>path.join(dir,'sample.wav')).catch(()=>null) || await sha256File(expected).catch(()=>null) !== profile.sampleSha256) throw new LifecycleError('INVALID_VOICE_REFERENCE','A referência local do perfil foi alterada ou não pertence ao perfil; crie novamente a partir da gravação autorizada.');
    }
    if (!this.profileAvailable(profile)) throw new LifecycleError('OMNIVOICE_REFERENCE_LENGTH','Para o OmniVoice selecione uma referência de 3–20 s (ideal 3–10 s) com a transcrição exata; crie um novo perfil a partir da referência maior. A voz padrão só funciona com OmniVoice.');
    return profile;
  }
  get tools() { return { ffmpeg: this.app.media?.ffmpeg || 'ffmpeg', ffprobe: this.app.media?.ffprobe || 'ffprobe' }; }
  get noise(){return new NoiseProfileStore({root:path.join(this.app.dataDirectory,'audio'),toolsDirectory:this.app.setup?.toolsDirectory||this.app.defaults.roots.tools,...this.tools});}
  async #cleanup(source,target,metadata,signal){
    await this.app.requireFeature('narration.ai');
    const profile=chooseNoiseProfile(await this.noise.list(),metadata);
    const processing=await this.cleanVoice({source,target,profileFile:profile?(await this.noise.file(profile.id)).file:null,deepFilter:await this.app.setup.toolPath('deep-filter'),...this.tools,signal});
    return {...processing,recipe:AUTOMATIC_RECIPE,profileId:profile?.id||null};
  }
  noiseProfiles(){return this.noise.list();}
  noiseFile({profileId}){return this.noise.file(profileId);}
  noiseUpload(input){const next=this.noiseQueue.catch(()=>{}).then(async()=>{await this.app.requireFeature('narration.pauses');return this.app.activities.track(this.app.dataDirectory,'gravação do ruído do ambiente',()=>this.noise.upload(input));});this.noiseQueue=next.catch(()=>{});return next;}
  noiseClear({profileId}){const next=this.noiseQueue.catch(()=>{}).then(()=>this.noise.clear(profileId));this.noiseQueue=next.catch(()=>{});return next;}

  async #store(directory) { await readProjectDirectory(directory); return new NarrationStore(directory); }

  /** Estado completo da tela: sessão, cenas do roteiro (com cache/obsoleto), perfis e presets. */
  async state({ path: directory }) {
    const project = await readProjectDirectory(directory);
    const store = new NarrationStore(directory);
    const session = await store.read();
    const profiles = await this.profileList();
    const scenes = scenesFromScript(project.creative?.script);
    const takes = session.takes.map(take => {
      if (take.origin !== 'generated') return take;
      const scene = scenes.find(item => item.id === take.sceneId);
      const profile = profiles.find(item => item.id === take.profileId);
      return { ...take, stale: !scene || !profile || generationKey({ model: voiceIdentity(this.app.settings.voice) || take.model, profile, text: scene.voiceText || scene.text, voiceStyle:scene.voiceStyle }) !== take.cacheKey };
    });
    return {
      narration: { ...session, takes },
      transcription: await this.transcriptionState(directory, project, session),
      // Por cena: duas cenas com o mesmo texto têm a mesma chave, mas cada uma precisa do próprio take.
      scenes: scenes.map(scene => ({ ...scene, generated: Object.fromEntries(profiles.map(profile => [profile.id, takes.find(take => take.origin === 'generated' && take.sceneId === scene.id && take.cacheKey === generationKey({ model: voiceIdentity(this.app.settings.voice) || take.model, profile, text: scene.voiceText || scene.text, voiceStyle:scene.voiceStyle }))?.id || null])) })),
      profiles: profiles.map(profile => this.publicProfile(profile)),
      previewSeconds: PREVIEW_SECONDS,
    };
  }

  async transcriptionState(directory, project, session) {
    const media = project.media.find(item => item.id === session.assembled?.mediaId);
    if (!media) return { status: 'missing', words: 0 };
    const transcript = await new TranscriptStore(directory).read(media.id);
    const ready = !session.assembled.outdated && transcript?.meta?.sha256 === media.sha256 && transcript.meta.model === 'whisper-large-v3' && validWordTimings(transcript.words) && !hasRunawayRepetition(transcript.words) && media.transcript?.model === 'whisper-large-v3' && media.transcript.language === transcript.meta.language && media.transcript.words === transcript.words.length;
    const job = this.jobs.list({ projectPath: directory }).find(item => item.kind === 'transcription' && item.label.endsWith(media.id));
    return { status: ready ? 'ready' : ['queued', 'running'].includes(job?.state) ? job.state : job?.state === 'failed' ? 'failed' : 'pending', mediaId: media.id, model: 'whisper-large-v3', words: ready ? transcript.words.length : 0, error: ready ? null : job?.error || null };
  }

  async importFiles({ path: directory, sources = [] }) {
    if (!Array.isArray(sources) || !sources.length || sources.length > 50 || sources.some(source => typeof source !== 'string')) throw new Error('Escolha de 1 a 50 arquivos de áudio');
    await this.app.requireFeature('narration.treatment');
    const store = await this.#store(directory);
    return await this.app.activities.track(directory, 'importação de takes', async () => {
      const results = [];
      for (const source of sources) {
        try {
          const take = await store.createTake({ source, name: path.parse(source).name, origin: 'import', ...this.tools });
          await store.mutate(undefined, session => { session.takes.push(take); });
          results.push({ source, status: 'imported', takeId: take.id });
        } catch (error) { results.push({ source, status: 'failed', error: error.message }); }
      }
      return { results, imported: results.filter(item => item.status === 'imported').length, failed: results.filter(item => item.status === 'failed').length };
    });
  }

  /** Gravação do microfone (ou arquivo arrastado) enviada pelo navegador. */
  async upload({ path: directory, name, origin = 'recording', capture, metadata, stream, size }) {
    await this.app.requireFeature('narration.treatment');
    const store = await this.#store(directory);
    if (capture && (!['deepfilternet3-pcm-v1','deepfilternet3-pcm-v2'].includes(capture) || origin !== 'recording')) throw new Error('Formato de captura inválido');
    if(metadata?.recordingId){
      if(!/^[a-f0-9-]{36}$/.test(metadata.recordingId))throw Error('Identificador de gravação inválido.');
      const existing=await store.read();const take=existing.takes.find(t=>t.recordingId===metadata.recordingId);if(take){stream.resume();return{take,revision:existing.revision};}
    }
    if (!(size > 0) || size > MAX_UPLOAD) throw new Error('Envie um áudio de até 2 GB');
    const safeName = path.basename(String(name || 'gravacao.webm')).replace(/[^\w.\- ]+/g, '_').slice(-120) || 'gravacao.webm';
    if (!AUDIO_EXTENSIONS.includes(path.extname(safeName).toLowerCase())) throw new Error('Formato de áudio não suportado');
    const staging = path.join(store.root, 'staging', randomUUID());
    await mkdir(staging, { recursive: true });
    const file = path.join(staging, safeName);
    try {
      let received = 0;
      stream.on('data', chunk => { received += chunk.length; if (received > size) stream.destroy(new Error('Tamanho maior que o anunciado')); });
      await pipeline(stream, createWriteStream(file, { mode: 0o600 }));
      if (received !== size) throw new Error('Envio incompleto');
      return await this.app.activities.track(directory, 'gravação de take', async () => {
        const take = await store.createTake({ source: file, name: origin === 'recording' ? `Gravação ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : path.parse(safeName).name, origin: origin === 'recording' ? 'recording' : 'import', moveSource: true, capture, ...this.tools });
        if(metadata)take.captureMetadata=metadata;
        if(metadata?.recordingId)take.recordingId=metadata.recordingId;
        if(origin==='recording'){
          const cleaned=store.resolve(take.file)+'.pending.wav';
          try{const receipt=await this.#cleanup(store.resolve(capture?take.original:take.file),cleaned,metadata);const hash=await sha256File(cleaned);await rename(cleaned,store.resolve(take.file));take.sha256=hash;take.cleanup=receipt;}
          catch(e){take.cleanupError=e.message;}finally{await rm(cleaned,{force:true});}
        }
        const { session } = await store.mutate(undefined, value => { value.takes.push(take); });
        return { take, revision: session.revision };
      });
    } finally { await rm(staging, { recursive: true, force: true }); }
  }

  /** Renomeia ou corta (início/fim em segundos) sem tocar no arquivo. `trim: null` desfaz o corte. */
  async updateTake({ path: directory, baseRevision, takeId, name, trim, segments }) {
    const store = await this.#store(directory);
    const { session } = await store.mutate(baseRevision, value => {
      const take = requireTake(value, takeId);
      if (name !== undefined) { if (!String(name).trim()) throw new Error('Nome vazio'); take.name = String(name).trim().slice(0, 80); }
      const before = JSON.stringify(takeSegments(take));
      if (trim !== undefined && segments !== undefined) throw new Error('Escolha corte simples ou trechos, não ambos');
      if (trim !== undefined) {
        delete take.segments;
        if (trim === null) take.trim = null;
        else {
          const start = Number(trim.start); const end = Number(trim.end);
          if (!(start >= 0) || !(end > start) || end > take.durationSeconds + 0.01) throw new Error(`Corte inválido: use de 0 a ${take.durationSeconds.toFixed(2)} s`);
          if (end - start < 0.1) throw new Error('O corte precisa de ao menos 0,1 s');
          take.trim = { start: round(start), end: round(Math.min(end, take.durationSeconds)) };
        }
      }
      if (segments !== undefined) { take.segments = segments === null ? null : validateSegments(segments, take.durationSeconds); take.trim = null; }
      if (before !== JSON.stringify(takeSegments(take)) && value.assembled?.takeIds.includes(takeId)) value.assembled = { ...value.assembled, outdated: true };
    });
    return { narration: session };
  }

  async reorder({ path: directory, baseRevision, order }) {
    const store = await this.#store(directory);
    const { session } = await store.mutate(baseRevision, value => {
      if (!Array.isArray(order) || order.length !== value.takes.length || new Set(order).size !== order.length) throw new Error('A nova ordem deve conter todos os takes uma vez');
      value.takes = order.map(id => requireTake(value, id));
    });
    return { narration: session };
  }

  async deleteTake({ path: directory, baseRevision, takeId }) {
    const store = await this.#store(directory);
    const { session } = await store.mutate(baseRevision, async value => {
      requireTake(value, takeId);
      value.takes = value.takes.filter(take => take.id !== takeId);
      if (value.assembled?.takeIds.includes(takeId)) value.assembled = { ...value.assembled, outdated: true };
    });
    await store.removeTakeFiles(takeId);
    return { narration: session };
  }

  async #pauseTools(settings) {
    const ffprobe = this.tools.ffprobe;
    if (settings.pauseStyle === 'original') return {ffprobe};
    await this.app.requireFeature('narration.pauses');
    return {ffprobe, vad:{binary:await this.app.setup.toolPath('whisper-vad-speech-segments'),model:this.app.setup.modelPath('silero-vad')}};
  }

  /** Preview A/B dos primeiros segundos: sem tratamento e com tratamento, ambos medidos. */
  async preview({ path: directory, takeIds, treatment }) {
    await this.app.requireFeature('narration.treatment');
    const store = await this.#store(directory);
    const session = await store.read();
    const settings = normalizeTreatment(treatment);
    const parts = this.#parts(store, session, takeIds);
    const ai = await this.#pauseTools(settings);
    const key = createHash('sha256').update(JSON.stringify({ parts, settings })).digest('hex').slice(0, 24);
    return await this.app.activities.track(directory, 'preview de narração', async () => {
      const before = path.join(store.root, 'previews', `${key}-original.wav`);
      const { target: after, removedSeconds } = await treatParts(this.tools.ffmpeg, parts, path.join(store.root, 'previews', `${key}-tratado.wav`), settings, { rawOutput: before, limitSeconds: PREVIEW_SECONDS, ai });
      return { treatment: settings, removedSeconds, original: { file: path.basename(before), measures: await measureAudio(this.tools, before) }, treated: { file: path.basename(after), measures: await measureAudio(this.tools, after) } };
    });
  }

  /**
   * Monta os takes na ordem, aplica o tratamento, valida WAV 48 kHz mono e
   * vincula o resultado ao projeto como mídia de áudio (direitos: própria).
   */
  async assemble({ path: directory, baseRevision, takeIds, treatment }) {
    await this.app.requireFeature('narration.treatment');
    const store = await this.#store(directory);
    const session = await store.read();
    if (baseRevision !== undefined && baseRevision !== session.revision) throw Object.assign(new Error(`A narração mudou (revisão ${session.revision}); recarregue antes de montar`), { code: 'NARRATION_CONFLICT' });
    const settings = normalizeTreatment(treatment);
    const ids = takeIds?.length ? takeIds : session.takes.map(take => take.id);
    const parts = this.#parts(store, session, ids, await this.#pacing(directory, session, ids, settings));
    const privateTest = ids.some(id=>session.takes.find(take=>take.id===id)?.usage==='private-noncommercial-test');
    const ai = await this.#pauseTools(settings);
    return this.jobs.start({ kind: 'narration.assemble', projectPath: directory, estimate: workEstimate(parts.reduce((sum,p)=>sum+Math.max(0,(p.end||0)-(p.start||0)),0), settings.pauseStyle==='original' ? .5 : 2, 'assemble:'+settings.pauseStyle, 15), label: `Montar narração (${ids.length} take${ids.length === 1 ? '' : 's'})`, run: ({ signal, progress }) => this.app.activities.track(directory, 'montagem de narração', async activitySignal => {
      let treatmentSteps = 0;
      const { target: output } = await treatParts(this.tools.ffmpeg, parts, path.join(store.root, 'assembled', `narracao-${Date.now()}.wav`), settings, { signal: AbortSignal.any([signal, activitySignal]), ai, onProgress: value => { treatmentSteps = value.total; progress({ ...value, total: value.total + 2 }); } });
      progress({ phase: 'Medindo áudio final', done: treatmentSteps });
      const measures = await measureAudio(this.tools, output);
      if (!measures.wav48kMono) throw new Error('A montagem não saiu em WAV 48 kHz mono');
      progress({ phase: 'Vinculando ao projeto', done: treatmentSteps + 1 });
      const attached = await this.app.mediaOps.attach(directory, await this.app.media.importFile(output), { rights: privateTest ? 'pending' : 'owned', source: { type: 'file', value: output }, name: privateTest ? 'Narração montada · teste privado OmniVoice' : 'Narração montada', role: 'narration' });
      const previous = (await store.read()).assembled;
      // O tratamento salvo é o da gravação própria; a montagem da voz de IA não o sobrescreve.
      const recorded = ids.some(id => session.takes.find(take => take.id === id)?.origin !== 'generated');
      await store.mutate(undefined, value => { if (recorded) value.treatment = settings; value.assembled = { file: path.relative(store.root, output), takeIds: ids, treatment: settings, measures, ...(privateTest ? {usage:'private-noncommercial-test'} : {}), mediaId: attached.mediaId, createdAt: new Date().toISOString() }; });
      if (previous?.file && previous.file !== path.relative(store.root, output)) await rm(store.resolve(previous.file), { force: true });
      const current = await readProjectDirectory(directory);
      await this.app.runProjectAction({ path: directory, baseRevision: current.revision, action: { type: 'narration.set', mediaId: attached.mediaId } });
      progress({ phase: 'Narração montada', done: treatmentSteps + 2, total: treatmentSteps + 2 });
      // A transcrição não começa sozinha: a pessoa pode tratar o áudio fora antes e só então transcrever.
      return { mediaId: attached.mediaId, measures, transcription: await this.transcriptionState(directory, await readProjectDirectory(directory), await store.read()) };
    }, { cancellable: true }) });
  }

  /** Arquivo de áudio para ouvir na interface: take, preview, montagem ou amostra do perfil. */
  async reveal({ path: directory }) {
    const { file } = await this.file({ path: directory, assembled: true });
    const folder = path.dirname(file);
    await this.app.opener.reveal(folder);
    return { revealed: folder, file };
  }

  async file({ path: directory, takeId, preview, assembled, profileId, sampleId, check, original }) {
    let target;
    if(sampleId)target=this.#stagedSample(sampleId);
    else if (profileId) {
      const profile = await this.profiles.read(profileId);
      target = check ? profile.checkSample?.file : original?profile.originalSamplePath||profile.samplePath:profile.samplePath;
      if (check && !target) throw Object.assign(new Error('Este perfil ainda não tem amostra da voz clonada'), { code: 'ENOENT' });
    } else {
      const store = await this.#store(directory);
      const session = await store.read();
      if (takeId) { const take = requireTake(session, takeId); target = store.resolve(original ? take.original : take.file); }
      else if (preview) { if (!/^[a-f0-9]{24}-(original|tratado)\.wav$/.test(preview)) throw new Error('Preview inválido'); target = path.join(store.root, 'previews', preview); }
      else if (assembled && session.assembled) target = store.resolve(session.assembled.file);
    }
    if (!target) throw Object.assign(new Error('Arquivo não encontrado'), { code: 'ENOENT' });
    const info = await stat(target);
    const types = { '.wav': 'audio/wav', '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.flac': 'audio/flac' };
    return { file: target, size: info.size, contentType: types[path.extname(target).toLowerCase()] || 'application/octet-stream' };
  }

  /**
   * Cria o perfil a partir da amostra gravada em “Minha voz” (`sampleId`, fora de qualquer
   * projeto) ou de um take já existente num projeto (`path` + `takeId`).
   */
  async createProfile({ path: directory, takeId, sampleId, name, holder, consent, referenceText, referenceSelection }) {
    if(consent!==true||!String(holder||'').trim())throw Object.assign(new Error('Consentimento explícito do titular é obrigatório'),{code:'CONSENT_REQUIRED'});
    // VoiceStudio expects a short correctly transcribed, untreated prompt. Keep the
    // whole take but create a separate reference with explicitly selected boundaries.
    return this.#createOmniProfile({directory,takeId,sampleId,name,holder,consent,referenceText,referenceSelection});
  }

  async #createOmniProfile({directory,takeId,sampleId,name,holder,consent,referenceText,referenceSelection}) {
    const temp = path.join(this.#stagingRoot(),randomUUID()+'.wav');
    await mkdir(this.#stagingRoot(),{recursive:true,mode:0o700});
    let original, source;
    if (sampleId) {
      const dir = path.dirname(this.#stagedSample(sampleId));
      original = path.join(dir,'original.wav');
      const receipt = await readFile(path.join(dir,'sample.json'),'utf8').then(JSON.parse);
      if (/^incoming\.[a-z0-9]+$/.test(receipt.source)) source = path.join(dir,receipt.source);
    } else {
      const store=await this.#store(directory),take=requireTake(await store.read(),takeId);
      original=store.resolve(take.capture?take.original:take.file); source=store.resolve(take.original);
    }
    try {
      const {durationSeconds} = await measureAudio(this.tools,original);
      // 20 s is the conservative conditioning limit here, not a claimed native GGUF hard limit.
      const start = referenceSelection?.start ?? 0, end = referenceSelection?.end ?? durationSeconds;
      if (![start,end].every(Number.isFinite) || start<0 || end>durationSeconds+.015 || end-start < 3 || end-start > OMNIVOICE_REFERENCE_MAX+.015 || durationSeconds > OMNIVOICE_SAMPLE_LIMIT+2) throw new LifecycleError('OMNIVOICE_REFERENCE_LENGTH','Escolha um trecho contínuo de 3 a 20 s (ideal 3–10 s), dentro da gravação de até 120 s; escreva somente a fala desse trecho.');
      await renderParts(this.tools.ffmpeg,[{file:original,start,end:Math.min(end,durationSeconds)}],temp);
      const profile=await this.profiles.create({name,holder,consent,referenceText,samplePath:temp,originalSamplePath:original,sourcePath:source,referenceSelection:{start,end,durationSeconds},model:OMNIVOICE_MODEL,...this.tools});
      if(sampleId)await rm(path.dirname(this.#stagedSample(sampleId)),{recursive:true,force:true});
      return {profile:this.publicProfile(profile)};
    } finally { await rm(temp,{force:true}); }
  }

  /** Tela “Minha voz”: perfis gravados e o texto de leitura da amostra. */
  async voiceStudio() {
    await this.app.ready();
    const profiles = await this.profileList();
    return { profiles: await Promise.all(profiles.map(async profile => ({ ...this.publicProfile(profile), clips: await this.#clipStore(profile).list() }))), recordedClips: await this.#clipStore().list(), noiseProfiles:await this.noise.list(), sampleText: VOICE_SAMPLE_TEXT, sampleLimitSeconds: OMNIVOICE_SAMPLE_LIMIT, referenceMaxSeconds: OMNIVOICE_REFERENCE_MAX, voiceMode: this.app.settings.voice?.mode || 'manual', checkPhrase: VOICE_CHECK_PHRASE };
  }

  /** Uma geração de voz por vez: as cenas do projeto e a amostra de conferência disputam a mesma RAM. */
  #voiceRunning() { return this.jobs.list().some(job => ['voice.generate', 'voice.check', 'voice.clip'].includes(job.kind) && ['queued', 'running'].includes(job.state)); }

  #clipStore(profile) {
    return new VoiceClipStore(profile ? path.join(this.profiles.root, profile.id, 'clips') : path.join(this.profiles.root, '.recorded-clips'));
  }

  async #renderRecordedClip({ capture, stream, size, segments, treatment }, output, signal) {
    if (capture !== CAPTURE_FORMAT) throw new Error('Gravação inválida.');
    // Stereo float32 at 48 kHz, with margin for the final capture buffer.
    if (!Number.isInteger(size) || size < 44 || size > (VOICE_CLIP_RECORD_LIMIT_SECONDS + 1) * 48000 * 8 + 44) throw new Error('Grave uma fala de até 60 segundos.');
    const settings = normalizeTreatment(treatment ?? { pauseStyle: 'original' });
    const ai = await this.#pauseTools(settings);
    const directory = path.dirname(output);
    const incoming = path.join(directory, 'capture.wav');
    const source = path.join(directory, 'microfone.wav');
    let received = 0;
    stream.on('data', chunk => { received += chunk.length; if (received > size) stream.destroy(new Error('Tamanho maior que o anunciado.')); });
    await pipeline(stream, createWriteStream(incoming, { mode: 0o600 }), { signal });
    if (received !== size) throw new Error('Envio incompleto.');
    await extractCleanCapture({ source: incoming, target: source, capture, ...this.tools, signal });
    await rm(incoming);
    const original = await measureAudio(this.tools, source);
    if (!original.wav48kMono || !(original.durationSeconds > 0) || original.durationSeconds > VOICE_CLIP_RECORD_LIMIT_SECONDS + 1) throw new Error('A fala deve ser um WAV mono de até 60 segundos.');
    const kept = segments == null ? [] : validateSegments(segments, original.durationSeconds);
    const full = segments == null || (kept.length === 1 && kept[0].start === 0 && kept[0].end === original.durationSeconds);
    const parts = full ? [{ file: source }] : kept.map(part => ({ ...part, file: source }));
    if (full && settings.pauseStyle === 'original' && settings.volumePercent === 100) {
      await rename(source, output);
      return original.durationSeconds;
    }
    await treatParts(this.tools.ffmpeg, parts, output, settings, { ai, signal });
    await rm(source);
    return (await measureAudio(this.tools, output)).durationSeconds;
  }

  async previewRecordedClip(input) {
    await this.app.requireFeature('narration.treatment');
    return this.app.activities.track(this.app.dataDirectory, 'prévia da fala gravada', async signal => {
      const directory = await mkdtemp(path.join(os.tmpdir(), 'contentlab-clip-preview-'));
      try {
        const output = path.join(directory, 'preview.wav');
        const durationSeconds = await this.#renderRecordedClip(input, output, signal);
        return { audio: await readFile(output), durationSeconds };
      } finally { await rm(directory, { recursive: true, force: true }); }
    }, { cancellable: true });
  }

  async recordClip({ name, recordingId, ...input }) {
    await this.app.requireFeature('narration.treatment');
    const fields = voiceClipInput(name, '', { requireText: false });
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(recordingId ?? '')) throw new Error('Gravação inválida.');
    const id = 'clip_' + createHash('sha256').update(recordingId).digest('hex').slice(0, 16);
    return this.app.activities.track(this.app.dataDirectory, 'salvando fala do microfone', async signal => {
      const clips = this.#clipStore();
      const existing = await clips.read(id).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (existing) { input.stream.resume(); return { clip: existing.clip }; }
      const clip = await clips.create({ id, ...fields, origin: 'recording',
        writeAudio: output => this.#renderRecordedClip(input, output, signal),
      });
      return { clip };
    }, { cancellable: true });
  }

  async #clipProfile(id) {
    const profile = await this.profiles.read(id);
    if (profile.id !== id || (profile.kind !== 'design' && !profile.consent?.granted)) throw new Error('Perfil sem consentimento válido.');
    return profile;
  }

  async generateClip({ profileId, name, text }) {
    const fields = voiceClipInput(name, text);
    await this.app.requireFeature('voice.synthetic');
    const profile = await this.#generationProfile(profileId);
    const voice = await this.voiceFactory();
    const directory = path.join(this.app.dataDirectory, 'voices');
    const lockDirectory = path.join(directory, '.generation');
    await mkdir(lockDirectory, { recursive: true });
    return this.jobs.start({ kind: 'voice.clip', projectPath: directory, estimate: voiceEstimate(estimateSpeech(fields.text), (await Promise.resolve().then(()=>this.app.setup.voicePlan()).catch(()=>null))?.estimate?.realtimeFactor, 'clip:'+voice.model), label: 'Gerar fala: ' + fields.name, run: ({ signal, progress }) => withProjectLock(lockDirectory, 'geração de voz', async () => {
      const current = await this.#clipProfile(profile.id);
      const clips = this.#clipStore(current);
      progress({ done: 0, total: 1, phase: 'Gerando a fala' });
      const clip = await clips.create({ ...fields, ...(voice instanceof OmniVoiceVoice ? {usage:'private-noncommercial-test'} : {}), writeAudio: async output => {
        await voice.generate({ text: fields.text, profile: current, output, signal });
        const measures = await measureAudio(this.tools, output);
        if (!measures.wav48kMono) throw new Error('A fala não saiu em WAV 48 kHz mono.');
        return measures.durationSeconds;
      } });
      progress({ done: 1, total: 1, phase: 'Fala salva' });
      return { profileId, clip };
    }).catch(error => { throw error.code === 'PROJECT_LOCKED' ? voiceBusy(error.details.owner) : error; }) });
  }

  /** Migra uma fala existente sem gerar de novo nem modificar o áudio de origem. */
  async adoptClip({ path: directory, profileId, name }) {
    const profile = await this.#clipProfile(profileId);
    const project = await readProjectDirectory(directory);
    const store = new NarrationStore(directory);
    const session = await store.read();
    const takeIds = session.assembled?.takeIds;
    if (takeIds?.length !== 1) throw new Error('A montagem precisa ter exatamente um take.');
    const take = requireTake(session, takeIds[0]);
    const scene = scenesFromScript(project.creative?.script).find(item => item.id === take.sceneId);
    if (take.origin !== 'generated' || take.profileId !== profile.id || !scene) throw new Error('A montagem não é uma fala gerada por este perfil.');
    const source = store.resolve(session.assembled.file);
    const hash = await sha256File(source);
    const id = 'clip_' + createHash('sha256').update(project.id + ':' + hash).digest('hex').slice(0, 16);
    const clip = await this.#clipStore(profile).create({ id, name, text: scene.text, ...(take.usage ? {usage:take.usage} : {}), writeAudio: async output => {
      await copyFile(source, output);
      const measures = await measureAudio(this.tools, output);
      if (!measures.wav48kMono || await sha256File(output) !== hash) throw new Error('Não foi possível copiar a fala original.');
      return measures.durationSeconds;
    } });
    return { clip };
  }

  async clipFile({ profileId, clipId }) {
    return this.#clipStore(profileId ? await this.#clipProfile(profileId) : undefined).read(clipId);
  }

  async useClip({ path: directory, profileId, clipId }) {
    await this.app.requireFeature('media.import');
    await readProjectDirectory(directory);
    const { clip, file } = await this.clipFile({ profileId, clipId });
    return this.app.activities.track(directory, 'adicionando fala da biblioteca', async () => this.app.mediaOps.attach(
      directory, await this.app.media.importFile(file), { name: clip.usage === 'private-noncommercial-test' ? clip.name+' · teste privado OmniVoice' : clip.name, role: 'content', rights: clip.usage === 'private-noncommercial-test' ? 'pending' : 'owned', source: { type: 'file', value: file } },
    ));
  }

  async deleteClip({ profileId, clipId }) {
    await this.#clipStore(profileId ? await this.#clipProfile(profileId) : undefined).remove(clipId);
    return { deleted: true };
  }

  #stagingRoot() { return path.join(this.app.dataDirectory, 'voices', '.staging'); }

  #stagedSample(sampleId) {
    if (!/^[a-f0-9-]{36}$/.test(String(sampleId))) throw new Error('Amostra inválida');
    return path.join(this.#stagingRoot(), String(sampleId), 'amostra.wav');
  }

  /**
   * Recebe a gravação da amostra de voz feita em “Minha voz”. Fica numa área temporária
   * global (`<dados>/voices/.staging/`) até virar perfil; nenhum projeto é tocado.
   */
  async uploadSample({name,stream,size,capture,metadata,sampleId=randomUUID()}) {
    await this.app.requireFeature('narration.treatment');
    if(!(size>0)||size>200*1024**2)throw Error('Envie um áudio de até 200 MB');
    this.#stagedSample(sampleId);
    const extension=path.extname(String(name||'amostra.webm')).toLowerCase();
    if(!AUDIO_EXTENSIONS.includes(extension))throw Error('Formato de áudio não suportado');
    const directory=path.dirname(this.#stagedSample(sampleId));await mkdir(directory,{recursive:true,mode:0o700});
    const incoming=path.join(directory,'incoming'+extension),pending=incoming+'.partial';
    try{
      let received=0;stream.on('data',chunk=>{received+=chunk.length;if(received>size)stream.destroy(Error('Tamanho maior que o anunciado'));});
      await pipeline(stream,createWriteStream(pending,{mode:0o600}));if(received!==size)throw Error('Envio incompleto');await rename(pending,incoming);
      const original=path.join(directory,'original.wav');
      if(capture)await extractRawCapture({source:incoming,target:original,capture,...this.tools});else await toWav(this.tools.ffmpeg,incoming,original);
      const wav=path.join(directory,'amostra.wav');
      const cleanup=(await copyFile(original,wav),{recipe:'raw-omnivoice-v1',pauseCuts:false});
      const measures=await measureAudio(this.tools,wav);
      if(measures.durationSeconds>120.015) throw new LifecycleError('OMNIVOICE_REFERENCE_LENGTH','Importe até 120 s da gravação, sem recorte automático.');
      await writeFile(path.join(directory,'sample.json'),JSON.stringify({source:path.basename(incoming),metadata,cleanup}),{mode:0o600});await rm(path.join(directory,'failed.json'),{force:true});
      return {sampleId,measures,cleanup};
    }catch(e){await writeFile(path.join(directory,'failed.json'),JSON.stringify({error:e.message}),{mode:0o600});e.details={...e.details,sampleId};throw e;}
    finally{await rm(pending,{force:true});}
  }

  /** Descarta uma amostra gravada que a pessoa não quis transformar em perfil. */
  async discardSample({ sampleId }) {
    await rm(path.dirname(this.#stagedSample(sampleId)), { recursive: true, force: true });
    return { discarded: true };
  }

  /**
   * Gera a frase curta de conferência com a própria voz do perfil (“ouvir como ficou”).
   * Usa a mesma trava global da geração por cena: uma geração por computador.
   */
  async generateCheckSample({ profileId }) {
    await this.app.requireFeature('voice.synthetic');
    const profile = await this.#generationProfile(profileId);
    const lockDirectory = path.join(this.app.dataDirectory, 'voices', '.generation');
    await mkdir(lockDirectory, { recursive: true });
    const owner = await readLock(lockDirectory);
    if (owner && !owner.corrupt && owner.pid !== process.pid && (owner.hostname !== os.hostname() || processAlive(owner.pid))) throw voiceBusy(owner);
    const voice = await this.voiceFactory();
    const plan = await this.app.setup.voicePlan();
    const factor = plan.estimate?.realtimeFactor || null;
    const estimateSeconds = factor ? Math.round(estimateSpeech(VOICE_CHECK_PHRASE) * factor) : null;
    return this.jobs.start({ kind: 'voice.check', estimate: voiceEstimate(estimateSpeech(VOICE_CHECK_PHRASE), factor, 'check:'+voice.model), projectPath: path.join(this.app.dataDirectory, 'voices'), label: `Amostra de “${profile.name}”${estimateSeconds ? ` · cerca de ${minutes(estimateSeconds)}` : ''}`, run: ({ signal, progress }) => withProjectLock(lockDirectory, 'geração de voz', async () => {
      progress({ done: 0, total: 1, phase: 'Gerando a frase de conferência' });
      const output = this.profiles.checkSamplePath(profileId);
      await voice.generate({ text: VOICE_CHECK_PHRASE, profile, output, signal });
      const measures = await measureAudio(this.tools, output);
      await this.profiles.recordCheckSample(profileId, { phrase: VOICE_CHECK_PHRASE, measures });
      progress({ done: 1, total: 1 });
      return { profileId, durationSeconds: measures.durationSeconds };
    }).catch(error => { throw error.code === 'PROJECT_LOCKED' ? voiceBusy(error.details.owner) : error; }) });
  }

  async voicePlan() {
    await this.app.ready();
    const mode = voiceMode(this.app.settings.voice?.mode);
    const plan = await this.app.setup.voicePlan({ mode: mode.id });
    return { queueBusy: Boolean(this.app.workScheduler.active), plan: { ...plan, mode: mode.id }, modes: VOICE_MODES, revision: this.app.settings.revision };
  }

  /**
   * Gera a narração das cenas do roteiro com a voz clonada do perfil (OmniVoice, consentimento
   * obrigatório). Retorna um job; cenas já geradas com o mesmo texto e perfil vêm do cache.
   */
  /** Sintetiza falas avulsas (áudio secundário) sem criar takes nem tocar na narração principal. Reaproveita o que já foi gerado. */
  async synthesizeLines({ profileId, language, privateTest, directory, lines, signal, onLine = () => {} }) {
    await this.app.requireFeature('voice.synthetic');
    if (!this.omni || privateTest !== true) throw new LifecycleError('OMNIVOICE_TEST_ONLY','Confirme que esta geração é para teste privado não comercial.');
    if (!profileId) throw new LifecycleError('VOICE_PROFILE_REQUIRED', 'Escolha um perfil de voz (voice_options).');
    const profile = await this.#generationProfile(profileId);
    const settings = { ...this.app.settings.voice, language: language === 'pt' ? 'Portuguese' : 'English' };
    const voice = await this.voiceFactory(settings);
    await mkdir(directory, { recursive: true });
    const files = [];
    for (const [index, text] of lines.entries()) {
      signal?.throwIfAborted();
      const file = path.join(directory, `${generationKey({ model: voice.model || voiceIdentity(settings), profile, text })}.wav`);
      if (!await stat(file).catch(() => null)) await voice.generate({ text, profile, output: file, signal });
      files.push(file); onLine(index + 1);
    }
    return files;
  }

  async generate({ path: directory, profileId, sceneIds, privateTest, language }) {
    await this.app.requireFeature('voice.synthetic');
    if (!this.omni || privateTest !== true) throw new LifecycleError('OMNIVOICE_TEST_ONLY','Confirme que esta geração é para teste privado não comercial.');
    if (this.jobs.list({ projectPath: directory }).some(job => job.kind === 'voice.generate' && ['queued', 'running'].includes(job.state))) throw new LifecycleError('VOICE_BUSY', 'Este projeto já tem uma geração de voz na fila; aguarde ou cancele');
    if (!profileId) throw new LifecycleError('VOICE_PROFILE_REQUIRED', 'Escolha um perfil de voz: grave a sua voz em “Minha voz” antes de gerar a narração');
    const project = await readProjectDirectory(directory);
    const profile = await this.#generationProfile(profileId);
    const all = scenesFromScript(project.creative?.script);
    const scenes = sceneIds?.length ? sceneIds.map(id => all.find(scene => scene.id === id) || (() => { throw new Error(`Cena desconhecida: ${id}`); })()) : all;
    if (!scenes.length) throw new Error('O roteiro não tem texto em blocos de narração');
    // Uma geração por computador também entre processos (interface, CLI e MCP): cada uma pode usar a RAM quase toda.
    const lockDirectory = path.join(this.app.dataDirectory, 'voices', '.generation');
    await mkdir(lockDirectory, { recursive: true });
    const owner = await readLock(lockDirectory);
    if (owner && !owner.corrupt && owner.pid !== process.pid && (owner.hostname !== os.hostname() || processAlive(owner.pid))) throw voiceBusy(owner);
    const store = new NarrationStore(directory);
    if (language !== undefined && !['pt','en'].includes(language)) throw new LifecycleError('INVALID_VOICE_MODE', 'Use pt ou en.');
    const voiceSettings = { ...this.app.settings.voice, ...(language ? { language: language === 'en' ? 'English' : 'Portuguese' } : {}) };
    const voice = await this.voiceFactory(voiceSettings);
    const plan = await this.app.setup.voicePlan();
    const factor = plan.estimate?.realtimeFactor || null;
    return this.jobs.start({ kind: 'voice.generate', projectPath: directory, estimate: voiceEstimate(scenes.reduce((sum,scene)=>sum+estimateSpeech(scene.voiceText||scene.text),0), factor, 'generate:'+voice.model), label: `Gerar voz: ${scenes.length} cena${scenes.length === 1 ? '' : 's'}`, run: ({ signal, progress }) => this.app.activities.track(directory, 'geração de voz', activitySignal => withProjectLock(lockDirectory, 'geração de voz', async () => {
      const combined = AbortSignal.any([signal, activitySignal]);
      const results = [];
      const totalBasisSeconds=scenes.reduce((sum,scene)=>sum+estimateSpeech(scene.voiceText||scene.text),0);
      let completedBasisSeconds=0, measuredBasisSeconds=0, measuredSeconds=0, samples=0;
      const reportWork=()=>progress({ workProgress:{totalBasisSeconds,completedBasisSeconds,measuredBasisSeconds,measuredSeconds,samples} });
      for (const [index, scene] of scenes.entries()) {
        const sceneBasis=estimateSpeech(scene.voiceText||scene.text), sceneStarted=performance.now();
        if (combined.aborted) throw Object.assign(new Error('Cancelado'), { code: 'CANCELLED' });
        const cacheKey = generationKey({ model: voice.model || voiceIdentity(voiceSettings), profile, text: scene.voiceText || scene.text, voiceStyle:scene.voiceStyle });
        const sameKey = (await store.read()).takes.filter(take => take.origin === 'generated' && take.cacheKey === cacheKey);
        const existing = sameKey.find(take => take.sceneId === scene.id);
        if (existing) { results.push({ sceneId: scene.id, status: 'cached', takeId: existing.id }); completedBasisSeconds+=sceneBasis; reportWork(); continue; }
        const extra = { sceneId: scene.id, profileId: profile.id, cacheKey, model: voice.model || voiceIdentity(voiceSettings), ...(voice instanceof OmniVoiceVoice ? { usage:'private-noncommercial-test', sourceEngine:'OmniVoice.cpp 040c8b3 GGUF '+voicePrecision(voiceSettings.precision) } : {}) };
        // Mesmo texto já gerado em outra cena: reaproveita o áudio, mas a cena ganha o próprio take.
        const twin = sameKey.find(take => take.original || take.file);
        if (twin) {
          const take = await store.createTake({ source: store.resolve(twin.original || twin.file), name: `Voz · ${scene.label}`, origin: 'generated', signal: combined, extra, ...this.tools });
          await store.mutate(undefined, value => { value.takes.push(take); });
          results.push({ sceneId: scene.id, status: 'cached', takeId: take.id });
          completedBasisSeconds+=sceneBasis; reportWork(); continue;
        }
        const estimateSeconds = factor ? Math.round(estimateSpeech(scene.text) * factor) : null;
        progress({ done: index, total: scenes.length, sceneId: scene.id, sceneStartedAt: new Date().toISOString(), estimateSeconds, phase: `${scene.label}${estimateSeconds ? ` · cerca de ${minutes(estimateSeconds)}` : ''}` });
        const cacheFile = path.join(store.root, 'generated', `${cacheKey}.wav`);
        const cacheMiss=!(await stat(cacheFile).catch(() => null));
        if (cacheMiss) {
          await mkdir(path.dirname(cacheFile), { recursive: true });
          const chunks = splitSpeech(scene.voiceText || scene.text);
          if (chunks.length === 1) await voice.generate({ text: chunks[0], voiceStyle: scene.voiceStyle, profile, output: cacheFile, signal: combined });
          else {
            const staging = await mkdtemp(path.join(path.dirname(cacheFile), '.blocks-'));
            try {
              const parts = [];
              for (const [part, text] of chunks.entries()) {
                combined.throwIfAborted();
                progress({ part: part + 1, parts: chunks.length, phase: scene.label + ' · trecho ' + (part + 1) + '/' + chunks.length });
                const file = path.join(staging, 'part-' + part + '.wav');
                await voice.generate({ text, voiceStyle: scene.voiceStyle, profile, output: file, signal: combined });
                parts.push({ file });
              }
              const joined = path.join(staging, 'joined.wav');
              await renderParts(this.tools.ffmpeg, parts, joined, { signal: combined });
              combined.throwIfAborted(); await rename(joined, cacheFile);
            } finally { await rm(staging, { recursive: true, force: true }); }
          }
        }
        const take = await store.createTake({ source: cacheFile, name: `Voz · ${scene.label}`, origin: 'generated', signal: combined, extra, ...this.tools });
        await store.mutate(undefined, value => { value.takes.push(take); });
        await rm(cacheFile, { force: true });
        results.push({ sceneId: scene.id, status: 'generated', takeId: take.id }); completedBasisSeconds+=sceneBasis; if(cacheMiss){measuredBasisSeconds+=sceneBasis;measuredSeconds+=(performance.now()-sceneStarted)/1000;samples++;} reportWork();
      }
      progress({ done: scenes.length, total: scenes.length, sceneId: null, sceneStartedAt: null, estimateSeconds: null });
      return { results, generated: results.filter(item => item.status === 'generated').length, cached: results.filter(item => item.status === 'cached').length };
    }).catch(error => { throw error.code === 'PROJECT_LOCKED' ? voiceBusy(error.details.owner) : error; }), { cancellable: true }) });
  }

  /** O que some ao excluir o perfil: takes gerados e montagens que os usam, por projeto conhecido. */
  async profileReport({ profileId }) {
    const profile = await this.profiles.read(profileId);
    const projects = [];
    for (const card of await this.app.registry.list({ withSize: false })) {
      if (card.status && card.status !== 'ready') continue;
      const store = new NarrationStore(card.path);
      const session = await store.read().catch(() => null);
      const takes = session?.takes.filter(take => take.profileId === profileId) || [];
      if (!takes.length) continue;
      let bytes = 0;
      for (const take of takes) bytes += (await stat(store.resolve(take.file)).catch(() => ({ size: 0 }))).size + (await stat(store.resolve(take.original)).catch(() => ({ size: 0 }))).size;
      const assembled = Boolean(session.assembled?.takeIds.some(id => takes.some(take => take.id === id)));
      projects.push({ path: card.path, title: card.title, takes: takes.map(take => ({ id: take.id, name: take.name })), bytes, assembled, mediaId: assembled ? session.assembled.mediaId : null });
    }
    return { profile: publicProfile(profile), projects, takes: projects.reduce((sum, item) => sum + item.takes.length, 0), bytes: projects.reduce((sum, item) => sum + item.bytes, 0) };
  }

  async deleteProfile({ profileId, confirm }) {
    if (profileId === OMNIVOICE_PRESET.id) throw new LifecycleError('BUILTIN_PROFILE','A voz padrão faz parte do motor; exclua apenas as falas geradas, se desejar.');
    const report = await this.profileReport({ profileId });
    if (confirm !== true) throw new LifecycleError('CONFIRMATION_REQUIRED', 'Confirme a exclusão do perfil e dos áudios gerados', report);
    if (this.#voiceRunning()) throw new LifecycleError('VOICE_BUSY', 'Cancele a geração de voz antes de excluir o perfil');
    const failures = [];
    for (const item of report.projects) {
      try {
        const store = new NarrationStore(item.path);
        const ids = item.takes.map(take => take.id);
        let assembledFile = null;
        await store.mutate(undefined, value => {
          value.takes = value.takes.filter(take => !ids.includes(take.id));
          if (value.assembled?.takeIds.some(id => ids.includes(id))) { assembledFile = value.assembled.file; value.assembled = null; }
        });
        for (const id of ids) await store.removeTakeFiles(id);
        if (assembledFile) await rm(store.resolve(assembledFile), { force: true });
        if (item.mediaId) {
          const project = await readProjectDirectory(item.path);
          if (project.media.some(media => media.id === item.mediaId)) await this.app.mediaOps.remove({ path: item.path, baseRevision: project.revision, mediaId: item.mediaId, detachUsages: true });
        }
      } catch (error) { failures.push({ path: item.path, error: error.message }); }
    }
    if (!failures.length) await this.profiles.remove(profileId);
    return { ...report, deleted: !failures.length, failures };
  }

  /** Ritmo e respiro por take: o respiro é maior depois de uma fala que termina em pergunta. */
  async #pacing(directory, session, takeIds, settings) {
    const { speed, gapMs, questionGapMs } = settings;
    if (speed === undefined && gapMs === undefined && questionGapMs === undefined) return null;
    const scenes = new Map(scenesFromScript((await readProjectDirectory(directory)).creative?.script).map(scene => [scene.id, scene.text]));
    return takeIds.map((id, index) => {
      const question = /\?["”')\]]*\s*$/.test(scenes.get(requireTake(session, id).sceneId) || '');
      const gap = index === takeIds.length - 1 ? 0 : question ? questionGapMs ?? gapMs : gapMs;
      return { speed, gapAfter: (gap || 0) / 1000 };
    });
  }

  #parts(store, session, takeIds, pacing = null) {
    if (!Array.isArray(takeIds) || !takeIds.length) throw new Error('Selecione ao menos um take');
    return takeIds.flatMap((id, index) => {
      const take = requireTake(session, id);
      const file = store.resolve(take.file);
      const originalFile = take.origin === 'generated' ? file : store.resolve(take.original);
      const segments = takeSegments(take).map(part => ({file, originalFile, ...part}));
      if (pacing) segments.forEach((part, position) => Object.assign(part, { speed: pacing[index].speed, gapAfter: position === segments.length - 1 ? pacing[index].gapAfter : 0 }));
      return segments;
    });
  }
}

function voiceBusy(owner) { return new LifecycleError('VOICE_BUSY', `Outra geração de voz está rodando neste computador (PID ${owner.pid}); aguarde ou cancele por lá`, { owner }); }
function publicProfile(profile) {
  const { id, name, kind, referenceText, consent, measures, model, createdAt, checkSample, referenceSelection } = profile;
  return { id, name, ...(kind ? {kind} : {}), referenceText, consent, ...(referenceSelection ? {referenceSelection} : {}), cleaned:profile.cleanup?.recipe===AUTOMATIC_RECIPE, hasOriginal:Boolean(profile.originalSamplePath), durationSeconds: measures?.durationSeconds ?? null, model, createdAt, checkSample: checkSample ? { phrase: checkSample.phrase, generatedAt: checkSample.generatedAt, durationSeconds: checkSample.measures?.durationSeconds ?? null } : null };
}
function requireTake(session, id) { const take = session.takes.find(item => item.id === id); if (!take) throw new Error(`Take desconhecido: ${id}`); return take; }
function round(value) { return Math.round(value * 1000) / 1000; }
/** Duração falada aproximada em PT-BR (~15 caracteres por segundo). */
export function estimateSpeech(text) { return Math.max(1, text.length / 15); }
function minutes(seconds) { return seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`; }
