import { compilePlan } from '../motion/scene-code.js';
import { withProjectCacheLease } from './project-cache-lease.js';
import { copyFile, link, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import { pauseTotal } from '../motion/kit/pausas.js';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { cleanMetadata } from './clean-metadata.js';
import { pngSize } from '../core/character-pack.js';
import { sceneFrameRange } from './scene-preview.js';
import { createMotionDiagnostics } from './motion-diagnostics.js';
import { incrementalRanges, incrementalKey, scenePreviewKey, skipIncrementalAsset, scopedIncrementalMedia, treeDigest, publishCached, renderRanges, writeConcatList } from './motion-incremental.js';

const run = promisify(execFile);
// Versões reais das dependências que mudam pixels: entram na chave do cache incremental.
const CACHE_DEPENDENCIES = ['remotion', '@remotion/renderer', '@remotion/bundler', '@remotion/three', 'three', 'react', 'react-dom'];
const INCREMENTAL_ENCODER = { codec: 'h264', crf: 18 }; // usado no renderMedia por intervalo e na chave do cache
async function dependencyVersions(root) {
  return Object.fromEntries(await Promise.all(CACHE_DEPENDENCIES.map(async name => [name, await readFile(path.join(root, 'node_modules', name, 'package.json'), 'utf8').then(text => JSON.parse(text).version).catch(() => null)])));
}
const here = import.meta.url.startsWith('file:') ? path.dirname(fileURLToPath(import.meta.url)) : path.join(process.cwd(), 'src/render');
export const KIT_ENTRY = path.resolve(here, '../motion/kit/index.ts');
export const KIT_ASSETS = path.resolve(here, '../../assets/kit');
const SIZES = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] };
const LOUDNESS_TARGET = -14;
export const renderIncrementalWav = (renderMedia, options, outputLocation) => renderMedia({ ...options, scale: Math.min(options.scale, 0.5), codec: 'wav', outputLocation });
/** Cenas 3D (Three.js) precisam de WebGL no Chrome headless: ANGLE sobre SwiftShader funciona sem GPU. */
const SCENES_3D = new Set(['paineis3d']);
const chromium = plan => (plan.beats.some(beat => SCENES_3D.has(beat.scene)) ? { gl: 'swangle' } : {});

/** Reserve CPU and memory for the desktop instead of using Remotion's half-RAM cache default. */
export function renderResources({ cpus = os.availableParallelism(), freeMemory = os.freemem() } = {}) {
  const gib = 1024 ** 3;
  const budget = Math.max(256 * 1024 ** 2, freeMemory - 2 * gib);
  return {
    concurrency: Math.max(1, Math.min(4, cpus - 2, Math.floor(budget / gib))),
    offthreadVideoThreads: 2,
    offthreadVideoCacheSizeInBytes: Math.floor(Math.min(gib, budget / 4)),
    mediaCacheSizeInBytes: Math.floor(Math.min(256 * 1024 ** 2, budget / 8)),
  };
}

/**
 * Render do modo composição: o plano de motion (beats do kit) vira um único vídeo Remotion.
 * Prepara a pasta pública (fonte, SFX, poses do personagem do projeto e só as mídias citadas), resolve `media:<id>`, renderiza com
 * narração, legenda por palavra e trilha com ducking, e normaliza o áudio para −14 LUFS com limitador.
 */
/**
 * Personagem do projeto (`project.character`, importado com character_import): copia os PNGs das poses para a
 * pasta pública e devolve `{ poses: arquivo → { src, w, h, pose }, tons: pose → tons }` para o kit. Sem personagem, vazio.
 */
export async function stageCharacter(project, publicDir) {
  const character = project.character; const poses = {}; const tons = {}; const especiais = [];
  if (!character) return { poses, tons };
  for (const [pose, entry] of Object.entries(character.poses)) {
    tons[pose] = entry.tons || [];
    if (entry.especial) especiais.push(pose);
    for (const file of entry.arquivos) {
      const item = project.media.find(media => media.id === character.files[file]);
      if (!item?.uri) continue;
      const size = await pngSize(item.uri).catch(() => null); if (!size) continue;
      await place(item.uri, path.join(publicDir, 'personagem', file));
      poses[file.slice(0, -4)] = { src: `public:personagem/${file}`, ...size, pose };
    }
  }
  return { poses, tons, ...(especiais.length ? { especiais } : {}) };
}

export class MotionRenderer {
  constructor(root, { ffmpeg = 'ffmpeg', ffprobe = 'ffprobe' } = {}) { this.root = path.resolve(root); this.ffmpeg = ffmpeg; this.ffprobe = ffprobe; this.bundles = new Map(); }

  /** Frames de prévia (PNG) em segundos escolhidos, sem áudio: para o agente conferir o visual antes do render. */
  async stills(project, { seconds, directory, scale = 0.5, signal }) {
    return this.render(project, { stills: { seconds, directory }, scale, output: null, signal });
  }

  /** WAV da composição sem a narração principal: base do áudio secundário (outro idioma). */
  async audioBed(project, { output, words, signal, onProgress }) {
    return this.render(project, { output: null, signal, onProgress, scale: 0.5, bed: { output, words } });
  }

  /** Clipes de revisão da composição, sem recortar/recriar o plano nem normalizar cada trecho. */
  async sceneClips(project, { scenes, directory, signal, onScene, reuse, scale = 0.5 }) {
    return this.render(project, { output: null, signal, scale, sceneClips: { scenes, directory, onScene, reuse } });
  }

  /**
   * Thumbnails do kit (`KitThumb`, 1280×720 ou o tamanho pedido): cada variante é um still com a mídia
   * da obra, até 4 palavras em Anton e, se houver, o personagem do projeto na pose do humor. Devolve um PNG por variante em `directory`.
   */
  async thumbnails(project, { variants, directory, width = 1280, height = 720 }) {
    const work = await mkdtemp(path.join(os.tmpdir(), 'contentlab-thumb-')); const publicDir = path.join(work, 'public');
    try {
      await place(path.join(KIT_ASSETS, 'fonts/Anton-Regular.ttf'), path.join(publicDir, 'brand/Anton-Regular.ttf'));
      await place(path.join(KIT_ASSETS, 'fonts/teko/Teko.ttf'), path.join(publicDir, 'brand/Teko.ttf'));
      await place(path.join(KIT_ASSETS, 'fonts/bebas-neue/BebasNeue-Regular.ttf'), path.join(publicDir, 'brand/BebasNeue-Regular.ttf'));
      await place(path.join(KIT_ASSETS, 'fonts/saira-extra-condensed/SairaExtraCondensed-Black.ttf'), path.join(publicDir, 'brand/SairaExtraCondensed-Black.ttf'));
      const personagem = await stageCharacter(project, publicDir);
      const assets = await this.#stageMedia(project, mediaRefs({ beats: variants.map(variant => ({ props: variant })) }), publicDir);
      const { bundle } = await import('@remotion/bundler'); const { renderStill, selectComposition } = await import('@remotion/renderer');
      const serveUrl = await bundle({ entryPoint: KIT_ENTRY, outDir: path.join(work, 'bundle'), publicDir, enableCaching: true, onProgress: () => {} });
      await mkdir(directory, { recursive: true }); const files = [];
      for (const { label, ...variant } of variants) {
        const inputProps = { ...variant, assets, personagem, width, height };
        const composition = await selectComposition({ serveUrl, id: 'KitThumb', inputProps, logLevel: 'error' });
        const file = path.join(directory, `thumb-${label}.png`);
        await renderStill({ serveUrl, composition, frame: 0, output: file, inputProps, logLevel: 'error', overwrite: true });
        files.push({ label, file });
      }
      return files;
    } catch (error) {
      throw error.code ? error : Object.assign(new Error(`Thumbnail do kit falhou: ${String(error.message).split('\n').slice(0, 3).join(' ')}`), { code: 'MOTION_RENDER_FAILED' });
    } finally { await rm(work, { recursive: true, force: true }); }
  }

  /**
   * Posts do kit (`KitPost`, still 1080×1080): um PNG por card. Cada card é `{ file, ...props }`; `file` é o nome do
   * PNG dentro de `directory` (pode ter subpasta). Mídias `media:<id>` e o personagem do projeto são preparados uma vez.
   */
  async posts(project, { cards, directory }) {
    const work = await mkdtemp(path.join(os.tmpdir(), 'contentlab-post-')); const publicDir = path.join(work, 'public');
    try {
      await place(path.join(KIT_ASSETS, 'fonts/Anton-Regular.ttf'), path.join(publicDir, 'brand/Anton-Regular.ttf'));
      const personagem = await stageCharacter(project, publicDir);
      const assets = await this.#stageMedia(project, mediaRefs({ beats: cards.map(card => ({ props: card })) }), publicDir);
      const { bundle } = await import('@remotion/bundler'); const { renderStill, selectComposition } = await import('@remotion/renderer');
      const serveUrl = await bundle({ entryPoint: KIT_ENTRY, outDir: path.join(work, 'bundle'), publicDir, enableCaching: true, onProgress: () => {} });
      const files = [];
      for (const { file: name, ...card } of cards) {
        const inputProps = { ...card, assets, personagem };
        const composition = await selectComposition({ serveUrl, id: 'KitPost', inputProps, logLevel: 'error' });
        const file = path.join(directory, name); await mkdir(path.dirname(file), { recursive: true });
        await renderStill({ serveUrl, composition, frame: 0, output: file, inputProps, logLevel: 'error', overwrite: true });
        files.push({ name, file });
      }
      return files;
    } catch (error) {
      throw error.code ? error : Object.assign(new Error(`Post do kit falhou: ${String(error.message).split('\n').slice(0, 3).join(' ')}`), { code: 'MOTION_RENDER_FAILED' });
    } finally { await rm(work, { recursive: true, force: true }); }
  }

  /** Copia para a pasta pública só as mídias citadas e devolve o mapa id → { src: public:…, kind }. */
  async #stageMedia(project, ids, publicDir) {
    const assets = {};
    for (const id of ids) {
      const item = project.media.find(media => media.id === id);
      if (!item?.uri) throw Object.assign(new Error(`Mídia citada não está no projeto: ${id}`), { code: 'MEDIA_MISSING' });
      const file = `media/${id}${path.extname(item.uri).toLowerCase()}`; await place(item.uri, path.join(publicDir, file));
      // Largura e altura deixam a cena enquadrar imagem vertical sem cortar o rosto.
      const { width, height } = item.metadata || {};
      const alfa = item.kind === 'video' ? undefined : await pngAlfa(item.uri);
      assets[id] = { src: `public:${file}`, kind: item.kind === 'video' ? 'video' : 'image', ...(width && height ? { w: width, h: height } : {}), ...(alfa === undefined ? {} : { alfa }), ...(item.obra ? { obra: item.obra } : {}) };
    }
    return assets;
  }

  async render(project, { output, signal, onProgress = () => {}, scale = 1, stills = null, sceneClips = null, bed = null, cacheOwner = null }) {
    const plan = await compilePlan(project.motion); const inputs = project.motionInputs || {};
    const [width, height] = SIZES[project.aspectRatio] || SIZES['16:9'];
    const fps = project.timeline?.fps || 30;
    const diagnostics = !stills && !sceneClips && !bed ? createMotionDiagnostics() : null;
    let diagnosticStatus = 'failed';
    diagnostics?.phase('staging');
    let work;
    try { work = await mkdtemp(path.join(os.tmpdir(), 'contentlab-motion-')); }
    catch (error) { diagnostics?.finish('failed'); throw error; }
    const publicDir = path.join(work, 'public');
    try {
      if (signal?.aborted) { diagnosticStatus = 'cancelled'; return { status: 'cancelled', output: null }; }
      onProgress({ phase: 'Preparando mídias', progress: 0.01 });
      await mkdir(path.join(publicDir, 'brand'), { recursive: true }); await mkdir(path.join(publicDir, 'sfx'), { recursive: true }); await mkdir(path.join(publicDir, 'media'), { recursive: true });
      await place(path.join(KIT_ASSETS, 'fonts/Anton-Regular.ttf'), path.join(publicDir, 'brand/Anton-Regular.ttf'));
      const personagem = await stageCharacter(project, publicDir);
      const used = new Set(plan.beats.flatMap(beat => beat.sfx || []).map(cue => cue.name));
      for (const name of used) await place(path.join(KIT_ASSETS, 'sfx', `${name}.wav`), path.join(publicDir, 'sfx', `${name}.wav`));
      const assets = await this.#stageMedia(project, mediaRefs(plan), publicDir);
      let narration = null; let music = null;
      if (!bed && plan.narration !== false && inputs.narration) {
        const extension = path.extname(inputs.narration);
        const filename = inputs.voiceMediaId ? `narracao-${inputs.voiceMediaId}${extension}` : `narracao${extension}`;
        await place(inputs.narration, path.join(publicDir, 'media', filename)); narration = `public:media/${filename}`;
      }
      if (plan.music && inputs.music) {
        const extension = path.extname(inputs.music);
        const filename = plan.music.mediaId ? `trilha-${plan.music.mediaId}${extension}` : `trilha${extension}`;
        await place(inputs.music, path.join(publicDir, 'media', filename)); music = `public:media/${filename}`;
      }
      if (plan.beats.some(beat => beat.scene === 'telafinal')) await place(path.join(KIT_ASSETS, 'backgrounds/comic-page.png'), path.join(publicDir, 'assets/kit/backgrounds/comic-page.png'));
      const end = Math.max(...plan.beats.map(beat => beat.at + beat.duration), (inputs.narrationSeconds || 0) + pauseTotal(plan.pausas));
      const props = { plan: { fps, width: even(width * scale), height: even(height * scale), duration: end, beats: plan.beats, captions: plan.captions, musicVolume: plan.music?.volume, duck: plan.music?.duck, musicPause: plan.music?.pausa, musicFade: plan.music?.fade, musicStart: plan.music?.inicio, musicRamp: plan.music?.rampa, musicParts: plan.music?.trechos || [], pausas: plan.pausas || [], voiceVolume: plan.voz?.volume, ...(plan.textura ? { textura: plan.textura } : {}) }, assets, narration, music, personagem, words: plan.narration !== false ? inputs.words || [] : [] };
      // Cama de áudio (sem a voz principal): as janelas da outra fala entram como "palavras" só para a trilha abaixar sob elas.
      if (bed) { props.narration = null; props.words = bed.words; props.plan = { ...props.plan, captions: false, pausas: [] }; }
      const scaled = scale === 1 ? props : { ...props, plan: { ...props.plan, width, height } };

      diagnostics?.phase('bundle');
      const { bundle } = await import('@remotion/bundler'); const { renderMedia, selectComposition, makeCancelSignal } = await import('@remotion/renderer');
      onProgress({ phase: 'Preparando o kit de motion', progress: 0.03 });
      const serveUrl = await bundle({ entryPoint: KIT_ENTRY, outDir: path.join(work, 'bundle'), publicDir, enableCaching: true, onProgress: () => {} });
      const inputProps = scaled;
      const chromiumOptions = chromium(plan);
      const browserExecutable = stills || bed ? process.env.CONTENTLAB_BROWSER_EXECUTABLE || undefined : undefined;
      diagnostics?.phase('selectComposition');
      const composition = await selectComposition({ serveUrl, id: 'KitMotion', inputProps, chromiumOptions, browserExecutable, logLevel: 'error' });
      if (bed) {
        onProgress({ phase: 'Mixando trilha e efeitos', progress: 0.5 });
        const { cancelSignal, cancel: stop } = makeCancelSignal(); signal?.addEventListener('abort', stop, { once: true });
        try { await renderIncrementalWav(renderMedia, { serveUrl, composition, inputProps, scale, chromiumOptions, browserExecutable, ...renderResources(), logLevel: 'error', cancelSignal }, bed.output); }
        finally { signal?.removeEventListener('abort', stop); }
        return { status: 'completed', output: bed.output };
      }
      if (stills) {
        const { renderStill } = await import('@remotion/renderer'); await mkdir(stills.directory, { recursive: true }); const files = [];
        for (const [index, second] of stills.seconds.entries()) { signal?.throwIfAborted(); const file = path.join(stills.directory, `still-${index}.png`); await renderStill({ serveUrl, composition, frame: Math.min(composition.durationInFrames - 1, Math.max(0, Math.round(second * fps))), output: file, inputProps, scale, chromiumOptions, browserExecutable, logLevel: 'error' }); files.push(file); }
        return { status: 'completed', files };
      }
      if (sceneClips) {
        // A fila já limita o job pai. Compartilhar bundle e processar um intervalo por vez:
        // não multiplicar o orçamento de CPU/RAM de renderResources.
        await mkdir(sceneClips.directory, { recursive: true });
        const { cancelSignal, cancel } = makeCancelSignal();
        signal?.addEventListener('abort', cancel, { once: true });
        const results = []; let sceneEnvironment = null;
        try {
          if (signal?.aborted) return { status: 'cancelled', scenes: [] };
          for (const scene of sceneClips.scenes) {
            if (signal?.aborted) break;
            const output = path.join(sceneClips.directory, scene.file);
            const temporary = path.join(work, `${scene.id}.partial.mp4`);
            await sceneClips.onScene(scene.id, { state: 'running' });
            try {
              const beat = plan.beats.find(item => item.id === scene.id);
              if (!beat) throw new Error('Cena não encontrada no plano');
              const frameRange = sceneFrameRange(beat, fps, composition.durationInFrames);
              // Mesma cena, mesmo conteúdo e mesmo ambiente: reaproveita o clipe de outra revisão.
              sceneEnvironment ||= await this.#environment(publicDir, scale, chromiumOptions);
              const key = scenePreviewKey(inputProps, frameRange, sceneEnvironment);
              const reused = await sceneClips.reuse?.(scene.id, key, frameRange);
              if (reused) { const row = { state: 'completed', file: reused, frameRange, key, reused: true }; await sceneClips.onScene(scene.id, row); results.push({ id: scene.id, ...row }); continue; }
              await renderMedia({ serveUrl, composition, frameRange, codec: 'h264', crf: 22, outputLocation: temporary, inputProps, scale, chromiumOptions, ...renderResources(), logLevel: 'error', cancelSignal });
              if (signal?.aborted) break;
              const inspection = await this.inspect(temporary);
              const expected = (frameRange[1] - frameRange[0] + 1) / fps;
              if (!Number.isFinite(inspection.duration) || Math.abs(inspection.duration - expected) > Math.max(.2, 2 / fps)) throw new Error('Duração da prévia divergente');
              // A pasta temporária pode estar em outro filesystem. Copiar e publicar por rename local.
              const pending = `${output}.partial`;
              try { await copyFile(temporary, pending); if (signal?.aborted) break; await rename(pending, output); }
              finally { await rm(pending, { force: true }); }
              const row = { state: 'completed', file: scene.file, frameRange, key };
              await sceneClips.onScene(scene.id, row);
              results.push({ id: scene.id, ...row });
            } catch (error) {
              if (signal?.aborted) break;
              const row = { state: 'failed', error: String(error.message || error).slice(0, 400) };
              await sceneClips.onScene(scene.id, row);
              results.push({ id: scene.id, ...row });
            } finally { await rm(temporary, { force: true }); }
          }
        } finally { signal?.removeEventListener('abort', cancel); }
        return { status: signal?.aborted ? 'cancelled' : results.some(row => row.state === 'failed') ? 'partial' : 'completed', scenes: results };
      }
      const raw = path.join(work, 'raw.mp4'); let renderStats=null;
      const { cancelSignal: cancel, cancel: stop } = makeCancelSignal(); signal?.addEventListener('abort', stop, { once: true });
      try {
        if (signal?.aborted) { diagnosticStatus = 'cancelled'; return { status: 'cancelled', output: null }; }
        if (process.env.CONTENTLAB_INCREMENTAL_MOTION !== '0') {
          diagnostics?.mode('incremental');
          const runIncremental = cache => this.#incremental({ renderMedia, serveUrl, composition, inputProps, scale, chromiumOptions, cancel, signal, raw, work, publicDir, onProgress, diagnostics, cache });
          if (cacheOwner && process.platform === 'linux') {
            let started = false;
            renderStats=await withProjectCacheLease(cacheOwner.root, cacheOwner.directory, project.id, async cache => {
              started = true;
              return await runIncremental(cache);
            }).catch(error => {
              if (started) throw error;
              return runIncremental();
            });
          } else renderStats=await runIncremental();
        } else {
          diagnostics?.mode('continuous');
          diagnostics?.phase('renderContinuous');
          await renderMedia({ serveUrl, composition, codec: 'h264', crf: 18, outputLocation: raw, inputProps, scale, chromiumOptions, ...renderResources(), logLevel: 'error', cancelSignal: cancel, onProgress: ({ progress }) => onProgress({ phase: 'Renderizando a composição', progress: 0.05 + progress * 0.85 }) });
        }
      } finally { signal?.removeEventListener('abort', stop); }
      if (signal?.aborted) { diagnosticStatus = 'cancelled'; return { status: 'cancelled', output: null }; }
      diagnostics?.phase('finalizeAudio');
      onProgress({ phase: 'Ajustando o volume', progress: 0.92 });
      const temporary = `${output}.partial.mp4`;
      await this.finalizeAudio(raw, temporary, plan.loudness === null ? null : plan.loudness ?? LOUDNESS_TARGET);
      diagnostics?.phase('metadata');
      onProgress({ phase: 'Tirando os metadados', progress: 0.96 });
      await cleanMetadata(this, temporary, output); await rm(temporary, { force: true });
      diagnostics?.phase('inspect');
      onProgress({ phase: 'Conferindo o arquivo', progress: 0.98 });
      const result = { status: 'completed', output: path.resolve(output), cached: false, uncachedRender:renderStats?.uncachedRender===true, inspection: await this.inspect(output) };
      diagnosticStatus = 'completed';
      return result;
    } catch (error) {
      if (signal?.aborted || /cancel/i.test(error.message)) { diagnosticStatus = 'cancelled'; return { status: 'cancelled', output: null }; }
      throw error.code ? error : Object.assign(new Error(`Render da composição falhou: ${String(error.message).split('\n').slice(0, 3).join(' ')}`), { code: 'MOTION_RENDER_FAILED' });
    } finally {
      diagnostics?.phase('cleanup');
      try { await rm(work, { recursive: true, force: true }); }
      catch (error) { diagnosticStatus = 'failed'; throw error; }
      finally { diagnostics?.finish(diagnosticStatus); }
    }
  }

  /** Ambiente que invalida cenas já renderizadas: kit, mídias do vídeo (sem trilha/SFX), escala e dependências. */
  async #environment(publicDir, scale, chromiumOptions, { excludeMusic = false, musicPath = null, scopedPaths } = {}) {
    return {kit:await treeDigest(path.resolve(here,'../motion')), assets:await treeDigest(publicDir, relative => scopedPaths?.has(relative.split(path.sep).join('/')) || skipIncrementalAsset(relative,{excludeMusic,musicPath})), scale, chromiumOptions, node:process.versions.node, platform:process.platform, arch:process.arch, dependencies:await dependencyVersions(path.resolve(here,'../..')), encoder:INCREMENTAL_ENCODER, kitAssets:await treeDigest(path.resolve(here,'../../assets/kit/backgrounds')).catch(()=>null)};
  }

  /** Opt-in: vídeo mudo por intervalo, áudio global uma vez, montagem sem recodificar o vídeo. */
  async #incremental({ renderMedia, serveUrl, composition, inputProps, scale, chromiumOptions, cancel, signal, raw, work, publicDir, onProgress, diagnostics, cache = path.join(this.root, 'motion-incremental-v1') }) {
    diagnostics?.phase('cacheSetup');
    const fps=composition.fps;
    await mkdir(cache,{recursive:true});
    // Segment video is muted: omit only music bytes. Narration stays in the digest because waveforms can affect pixels.
    diagnostics?.phase('hash');
    const scopedMedia = await scopedIncrementalMedia(inputProps, publicDir);
    const environment=await this.#environment(publicDir,scale,chromiumOptions,{excludeMusic:true,musicPath:inputProps.music,scopedPaths:scopedMedia?.paths});
    diagnostics?.phase('ranges');
    const ranges=incrementalRanges(inputProps.plan.beats,fps,composition.durationInFrames);
    const fileFor=range=>path.join(cache,incrementalKey(inputProps,range,environment,scopedMedia)+'.mp4');
    const verified=async(file,range,onInvalid)=>{
      const result=await run(this.ffprobe,['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames,width,height,codec_name','-of','json',file]).catch(()=>null);
      if(!result)return false;
      const v=JSON.parse(result.stdout).streams?.[0];
      const valid=v?.codec_name==='h264'&&Number(v.nb_frames)===range[1]-range[0]+1&&v.width===Math.round(composition.width*scale)&&v.height===Math.round(composition.height*scale);
      if(!valid)onInvalid?.();
      return valid;
    };
    const resources=renderResources();
    const requested=Number(process.env.CONTENTLAB_INCREMENTAL_WORKERS||1);
    const workers=Number.isSafeInteger(requested)&&requested>=1?Math.min(2,requested,resources.concurrency):1;
    const options={serveUrl,composition,inputProps,scale,chromiumOptions,...resources,
      concurrency:Math.max(1,Math.floor(resources.concurrency/workers)),
      offthreadVideoThreads:Math.max(1,Math.floor(resources.offthreadVideoThreads/workers)),
      offthreadVideoCacheSizeInBytes:Math.floor(resources.offthreadVideoCacheSizeInBytes/workers),
      mediaCacheSizeInBytes:Math.floor(resources.mediaCacheSizeInBytes/workers),
      logLevel:'error',cancelSignal:cancel};
    const measuredRanges=new Map(); const totalBasisSeconds=composition.durationInFrames/fps;
    let completedBasisSeconds=0, renderAttempts=0;
    const results=await renderRanges(ranges,{
      signal,workers,diagnostics,retryFailed:true, onRetry:failure=>onProgress({warning:`Repetindo frames ${failure.range.join("–")}: ${String(failure.error).split("\n")[0].slice(0,250)}`}),
      resolve:async (range,onInvalid)=>{const file=fileFor(range);if(!await verified(file,range,onInvalid))return null;completedBasisSeconds+=(range[1]-range[0]+1)/fps;return file;},
      render:async range=>{
        const file=fileFor(range);const part=path.join(work,`range-${range[0]}.mp4`);
        try {
          renderAttempts++; const renderStarted=performance.now();
          const endMedia=diagnostics?.measure('renderMedia');
          try { await renderMedia({...options,frameRange:range,muted:true,codec:INCREMENTAL_ENCODER.codec,crf:INCREMENTAL_ENCODER.crf,outputLocation:part}); }
          finally { endMedia?.(); }
          if(signal?.aborted)throw new Error('Render cancelado');
          const endValidation=diagnostics?.measure('validateSegment');
          try { if(!await verified(part,range))throw new Error('Intervalo de vídeo inválido'); }
          finally { endValidation?.(); }
          const endPublish=diagnostics?.measure('publishSegment');
          try { await publishCached(part,file); } finally { endPublish?.(); }
          measuredRanges.set(range[0],{basis:(range[1]-range[0]+1)/fps,seconds:(performance.now()-renderStarted)/1000});
          return file;
        } finally { await rm(part,{force:true}); }
      },
      onProgress:(done,total)=>{
        const measured=[...measuredRanges.values()];
        onProgress({phase:`Intervalos ${done}/${total}`,progress:.05+.65*done/total,
          // Actual durations of rendered ranges, not hit count; exclude cache
          // hits and overlapping workers from throughput estimation.
          ...(workers===1?{workProgress:{totalBasisSeconds,completedBasisSeconds:completedBasisSeconds+measured.reduce((n,x)=>n+x.basis,0),measuredBasisSeconds:measured.reduce((n,x)=>n+x.basis,0),measuredSeconds:measured.reduce((n,x)=>n+x.seconds,0),samples:measured.length,tailSeconds:totalBasisSeconds*.6+30}}:{})});
      }
    });
    if(signal?.aborted)throw new Error('Render cancelado');
    diagnostics?.phase('concat');
    const concat=path.join(work,'ranges.txt');await writeConcatList(concat,results.map(item=>item.file));
    const video=path.join(work,'joined.mp4');
    await run(this.ffmpeg,['-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i',concat,'-map','0:v:0','-c:v','copy','-an',video]);
    diagnostics?.phase('concatValidation');
    if(!await verified(video,[0,composition.durationInFrames-1]))throw new Error('Montagem de intervalos inválida');
    if(signal?.aborted)throw new Error('Render cancelado');
    diagnostics?.phase('mixWav');
    onProgress({phase:'Renderizando mix global',progress:.75});
    const audio=path.join(work,'mix.wav');
    await renderIncrementalWav(renderMedia,options,audio);
    if(signal?.aborted)throw new Error('Render cancelado');
    diagnostics?.phase('mux');
    await run(this.ffmpeg,['-hide_banner','-loglevel','error','-y','-i',video,'-i',audio,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','192k',raw]);
    diagnostics?.phase('muxInspection');
    const inspection=await this.inspect(raw);
    if(!inspection.audio||Math.abs(inspection.duration-composition.durationInFrames/fps)>.2)throw new Error('Mix global fora da duração');
    return {uncachedRender:renderAttempts===ranges.length && results.every(row=>!row.cached)};
  }

  /** Ganho para o alvo (padrão −14 LUFS, medido) e limitador de pico; sem áudio, só copia. */
  async finalizeAudio(input, output, target = LOUDNESS_TARGET) {
    if (target === null) { await copyFile(input, output); return; }
    const probe = await run(this.ffmpeg, ['-hide_banner', '-nostats', '-i', input, '-af', 'ebur128', '-f', 'null', '-'], { maxBuffer: 64 * 1024 * 1024 }).catch(error => error);
    const measured = Number(String(probe.stderr || '').match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0]);
    if (!Number.isFinite(measured) || measured < -70) { await copyFile(input, output); return; }
    const gain = Math.max(-12, Math.min(18, target - measured));
    await run(this.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-c:v', 'copy', '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.7:attack=1:release=60:level=false`, '-ar', '48000', '-c:a', 'aac', '-flags:a', '+bitexact', '-b:a', '192k', output], { maxBuffer: 16 * 1024 * 1024 });
  }

  async inspect(file) {
    const { stdout } = await run(this.ffprobe, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', file]);
    const value = JSON.parse(stdout); const video = value.streams.find(item => item.codec_type === 'video');
    return { width: video?.width, height: video?.height, fps: video?.r_frame_rate, duration: Number(value.format.duration), audio: value.streams.some(item => item.codec_type === 'audio') };
  }
}

/** IDs `media:<id>` citados em qualquer prop dos beats. */
export function mediaRefs(plan) {
  const found = new Set();
  const walk = value => { if (typeof value === 'string') { const match = /^media:([\w.-]+)$/.exec(value); if (match) found.add(match[1]); } else if (value && typeof value === 'object') Object.values(value).forEach(walk); };
  for (const beat of plan.beats) { walk(beat.props || {}); walk(beat.extras || []); }
  return [...found];
}

/** Alfa real de um PNG (color type 4/6 ou chunk tRNS antes do IDAT); `undefined` quando não é PNG legível. */
export async function pngAlfa(file) {
  let head;
  try { const { open } = await import('node:fs/promises'); const fh = await open(file, 'r'); try { head = Buffer.alloc(8192); const { bytesRead } = await fh.read(head, 0, 8192, 0); head = head.subarray(0, bytesRead); } finally { await fh.close(); } } catch { return undefined; }
  if (head.length < 33 || head.readUInt32BE(0) !== 0x89504e47) return undefined;
  const tipo = head[25]; if (tipo === 4 || tipo === 6) return true;
  for (let i = 8; i + 8 <= head.length;) {
    const nome = head.toString('latin1', i + 4, i + 8);
    if (nome === 'tRNS') return true;
    if (nome === 'IDAT' || nome === 'IEND') return false;
    i += 12 + head.readUInt32BE(i);
  }
  return false;
}

async function place(source, target) {
  if (!(await stat(source).catch(() => null))) throw Object.assign(new Error(`Arquivo ausente: ${path.basename(source)}`), { code: 'MEDIA_MISSING' });
  await mkdir(path.dirname(target), { recursive: true });
  try { await link(source, target); } catch { await copyFile(source, target); }
}
function even(value) { return Math.max(2, Math.round(value / 2) * 2); }
