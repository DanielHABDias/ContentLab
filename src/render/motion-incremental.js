import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, mkdir, copyFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { encostados, passagemDe } from '../motion/kit/passagens-regras.js';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** Music and SFX have no visual effect on muted render segments; narration remains a visual dependency for waveforms. */
export function skipIncrementalAsset(relative, { excludeMusic = false, musicPath = null } = {}) {
  const normalized = relative.split(path.sep).join('/');
  const stagedMusic = typeof musicPath === 'string' ? musicPath.replace(/^public:/, '').replaceAll('\\', '/').replace(/^\/+/, '') : null;
  return normalized.startsWith('sfx/') || Boolean(excludeMusic && stagedMusic && normalized === stagedMusic);
}
export function incrementalRanges(beats, fps, totalFrames) {
  if (!Number.isInteger(totalFrames) || totalFrames < 1 || !Number.isFinite(fps) || fps <= 0) throw new Error('Timeline inválida');
  const boundaries = new Set([0, totalFrames]);
  for (const beat of beats) {
    const start = Math.round(beat.at * fps);
    const stop = start + Math.max(1, Math.round(beat.duration * fps));
    for (const n of [start, stop]) if (n > 0 && n < totalFrames) boundaries.add(n);
  }
  const ordered = [...boundaries].sort((a,b)=>a-b);
  return ordered.slice(0,-1).map((from,i)=>[from,ordered[i+1]-1]);
}

/** Muted video dependencies: scenes, nearby flash/overlays and global caption/time settings. */
export function incrementalKey(props, frameRange, environment, scopedMedia = null) {
  // O vídeo do intervalo é mudo: trilha, volume da voz e duração total só afetam o áudio e não entram na chave.
  const { beats, duration, musicVolume, duck, musicPause, musicFade, musicStart, musicRamp, musicParts, voiceVolume, ...global } = props.plan;
  const [from,to] = frameRange;
  const fps = global.fps;
  const frames = seconds => Math.max(0, Math.round(seconds * fps));
  const assets = scopedMedia && Object.create(null);
  const local = beats.filter((beat, index) => {
    const start = frames(beat.at);
    const end = start + Math.max(1, frames(beat.duration));
    const next = beats[index + 1];
    const tail = next && encostados(beat, next, fps) ? passagemDe(next, beat, fps).quadros : 0;
    const id = scopedMedia?.ids[index];
    if (id && start <= to && end + tail > from) assets[id] = scopedMedia.entries[id];
    return (start <= to + 5 && Math.max(end - 1, start + 5) >= from) || (tail > 0 && end <= to && end + tail > from);
  });
  const entradas = beats.flatMap((beat, index) => {
    const previous = beats[index - 1];
    if (!previous || beat.transicao !== 'janela' || local.includes(previous)) return [];
    const start = frames(beat.at);
    const passagem = passagemDe(beat, previous, fps);
    const end = start + passagem.quadros + (passagem.modo === 'empurrar' ? 1 : 0);
    if (start > to || end <= from) return [];
    return [{ index, modo: passagem.modo, ...(passagem.modo === 'janela' ? { janela: passagem.janela, titulo: passagem.titulo } : {}) }];
  });
  return digest({ version: 1, environment, frameRange, global, assets:assets ?? props.assets, words:props.words, personagem:props.personagem, local, ...(entradas.length ? { entradas } : {}) });
}
/** Scene previews include mixed audio, unlike the muted incremental video cache. */
export function scenePreviewKey(props, frameRange, environment) {
  const { duration, musicVolume, duck, musicPause, musicFade, musicStart, musicRamp, musicParts, voiceVolume } = props.plan;
  return digest({ version: 1, video: incrementalKey(props, frameRange, environment), audio: { narration: props.narration, music: props.music, duration, musicVolume, duck, musicPause, musicFade, musicStart, musicRamp, musicParts, voiceVolume } });
}
async function fileDigest(file) {
  const hash=createHash('sha256');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest('hex');
}
// Only scenes and props whose asset reads were audited can use the scoped key.
const scopedProps = {
  titulo: ['palavras'],
  evidencia: ['midia', 'rotulo', 'legenda', 'tela', 'som'],
  numero: ['valor', 'de', 'sufixo', 'rotulo', 'fonte'],
  frase: ['linhas', 'destaque'],
  cta: ['pergunta'],
};

export async function scopedIncrementalMedia(props, publicDir) {
  const ids = [];
  for (const beat of props.plan.beats) {
    if (!Object.hasOwn(scopedProps, beat.scene) ||
        Object.keys(beat.props ?? {}).some(key => !scopedProps[beat.scene].includes(key)) ||
        (beat.extras ?? []).some(extra => extra.tipo !== 'ondaSonora' &&
          !(extra.tipo === 'caixinha' && extra.preset === 'fonte'))) return null;
    const ref = beat.scene === 'evidencia' && beat.props?.midia;
    const id = typeof ref === 'string' && /^media:([\w.-]+)$/.exec(ref)?.[1];
    if (beat.scene === 'evidencia' && (!id || !Object.hasOwn(props.assets, id))) return null;
    ids.push(id);
  }
  const media = Object.entries(props.assets);
  if (!media.length || media.some(([id]) => !ids.includes(id))) return null;
  const paths = new Set();
  const entries = Object.create(null);
  for (const [id, asset] of media) {
    const relative = /^public:(media\/[\w.-]+)$/.exec(asset.src)?.[1];
    if (!relative || relative === 'media/.' || relative === 'media/..' || paths.has(relative)) return null;
    paths.add(relative);
    entries[id] = { asset, hash: await fileDigest(path.join(publicDir, relative)) };
  }
  return { ids, paths, entries };
}

/** Hash source and staged bytes, not mtimes. Conservatively invalidates all on shared asset changes. */
export async function treeDigest(root, skip = () => false) {
  const entries=[];
  async function walk(directory) {
    const children=(await readdir(directory,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name));
    for(const item of children) {
      const file=path.join(directory,item.name);
      if(item.isDirectory()) await walk(file);
      else if(item.isFile()) { if(!skip(path.relative(root,file))) entries.push([path.relative(root,file),await fileDigest(file)]); }
      else throw new Error('Entrada não regular no cache: '+item.name);
    }
  }
  await walk(root);
  return digest(entries);
}
export async function publishCached(source,target) {
  await mkdir(path.dirname(target),{recursive:true});
  const temp=target+'.'+randomUUID()+'.partial';
  try { await copyFile(source,temp); await rename(temp,target); }
  finally { await rm(temp,{force:true}); }
}

/** Pure orchestration seam. Only finalize when every range is valid. Other ranges still run after isolated failures. */
export async function renderRanges(ranges, { signal, resolve, render, onProgress=()=>{}, workers=1, diagnostics=null, retryFailed=false, onRetry=()=>{} }) {
  if(!Number.isSafeInteger(workers)||workers<1||workers>4)throw new Error('Quantidade de workers inválida');
  const results=new Array(ranges.length);const failures=[];let next=0,done=0;
  diagnostics?.plan(ranges.length);
  const worker=async()=>{
    while(next<ranges.length&&!signal?.aborted){
      const index=next++;const range=ranges[index];
      diagnostics?.rangeStarted();
      try {
        let file,invalid=false;
        const endLookup=diagnostics?.measure('lookup');
        try { file=diagnostics?await resolve(range,()=>{invalid=true;}):await resolve(range); }
        finally { endLookup?.(); }
        const cached=Boolean(file);
        if(cached)diagnostics?.hit();
        if(!file&&!signal?.aborted){
          diagnostics?.miss(invalid);
          const endRender=diagnostics?.measure('renderMiss');
          try { file=await render(range); } finally { endRender?.(); }
        }
        if(!signal?.aborted){results[index]={range,file,cached};diagnostics?.rangeFinished('completed');}
        else diagnostics?.rangeFinished('cancelled');
      }catch(error){
        if(!signal?.aborted){failures.push({range,error:String(error.message||error)});diagnostics?.rangeFinished('failed');}
        else diagnostics?.rangeFinished('cancelled');
      }
      done++;onProgress(retryFailed ? results.filter(Boolean).length : done,ranges.length);
    }
  };
  await Promise.all(Array.from({length:Math.min(workers,ranges.length)},worker));
  if(signal?.aborted)throw Object.assign(new Error('Render cancelado'),{code:'CANCELLED'});
  // A transient browser/encoder failure must not force a second bundle and job.
  // Retry only unresolved ranges, sequentially, after the first pass is finished.
  if(retryFailed && failures.length){
    const firstFailures=failures.splice(0);
    for(const failure of firstFailures){
      if(signal?.aborted)break;
      onRetry(failure);
      const index=ranges.indexOf(failure.range);
      const endRetry=diagnostics?.measure('retryRange');
      try{
        const cachedFile=await resolve(failure.range);
        const file=cachedFile || await render(failure.range);
        if(!signal?.aborted)results[index]={range:failure.range,file,cached:Boolean(cachedFile)};
      }catch(error){if(!signal?.aborted)failures.push({range:failure.range,error:String(error.message||error),firstError:failure.error});}
      finally{endRetry?.();}
      onProgress(results.filter(Boolean).length,ranges.length);
    }
  }
  if(signal?.aborted)throw Object.assign(new Error('Render cancelado'),{code:'CANCELLED'});
  if(failures.length)throw Object.assign(new Error('Falharam '+failures.length+' intervalos; cache válido preservado'),{code:'MOTION_SEGMENTS_FAILED',details:failures});
  return results;
}

export async function writeConcatList(file, paths) {
  // paths are generated cache filenames; escape quotes for the ffconcat demuxer.
  await writeFile(file,paths.map(value=>"file '"+value.replaceAll("'","'\\''")+"'").join('\n')+'\n');
}
