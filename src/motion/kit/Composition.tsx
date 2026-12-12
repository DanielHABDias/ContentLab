import React from 'react';
import { AbsoluteFill, Audio, Composition, Sequence, staticFile, useCurrentFrame, CalculateMetadataFunction } from 'remotion';
import { ANTON, C, Film, resolvePublic, useAnton } from './fx';
import { Thumbnail, calculateThumb } from './Thumbnail';
import { Post, calculatePost } from './Post';
import { SCENES_3D } from './three';
import { Character, PersonagemCtx } from './Personagem';
import { Asset, Assets, SCENES } from './scenes';
import { TelaFinal } from './telafinal';
import { narrationSegments, narrationToVideo, pauseWindows } from './pausas.js';
import { NarracaoCtx } from './onda-sonora';
import { Textura, TexturaAnalogica, balancoProjetor } from './movimento';
import { Beat, CamadaBeats } from './passagens';
export type { Beat, Direcao, Transicao } from './passagens';

/**
 * Composição única do roteiro em beats (contrato `contentlab-motion-v1`).
 * Tempos em segundos; o editor resolve `media:<id>` em `assets` (caminhos da pasta pública).
 */
export type Word = { start: number; end: number; text: string };
export type MotionProps = {
  plan: { fps: number; width: number; height: number; duration: number; beats: Beat[]; captions?: boolean; musicVolume?: number; duck?: number; pausas?: Array<{ em: number; duracao: number }>; musicPause?: number; musicFade?: number; musicStart?: number; musicRamp?: number; musicParts?: Array<{ at: number; inicio?: number; duracao?: number }>; voiceVolume?: number; textura?: Textura };
  assets: Record<string, Asset>;
  narration?: string | null; music?: string | null; words?: Word[];
  /** Personagem do projeto: arquivo da pose → PNG pronto (`pose` = nome sem o sufixo da variante) e os tons de cada pose. */
  personagem?: Character;
};

const NO_CAPTION = new Set(['titulo', 'cta', 'telafinal']);
const ALL_SCENES: Record<string, React.FC<any>> = { ...SCENES, ...SCENES_3D, telafinal: TelaFinal };

/** Legenda palavra a palavra: blocos de até 3 palavras; a palavra falada fica amarela. */
const Captions: React.FC<{ words: Word[]; fps: number; hidden: (t: number) => boolean; vertical?: boolean }> = ({ words, fps, hidden, vertical }) => {
  const t = useCurrentFrame() / fps;
  if (hidden(t)) return null;
  const blocks: Word[][] = []; let block: Word[] = [];
  for (const word of words) {
    const length = block.reduce((sum, item) => sum + item.text.length + 1, 0) + word.text.length;
    if (block.length && (block.length >= 3 || length > 18 || word.start - block[block.length - 1].end > 0.6)) { blocks.push(block); block = []; }
    block.push(word);
    if (/[.!?…,;:]$/.test(word.text)) { blocks.push(block); block = []; }
  }
  if (block.length) blocks.push(block);
  const current = blocks.find((b, i) => t >= b[0].start - 0.05 && t < (blocks[i + 1]?.[0].start ?? b[b.length - 1].end + 0.4));
  if (!current || t > current[current.length - 1].end + 0.12) return null;
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', paddingBottom: vertical ? '24%' : 70, pointerEvents: 'none', zIndex: 1000 }}>
      <div style={{ fontFamily: ANTON, fontSize: vertical ? 78 : 66, background: 'rgba(11,11,16,.88)', padding: '4px 26px', borderRadius: 10, boxShadow: `6px 6px 0 ${C.red}`, textTransform: 'uppercase', letterSpacing: 1 }}>
        {current.map((w, i) => <span key={i} style={{ color: t >= w.start && t < w.end + 0.1 ? C.yellow : '#fff' }}>{w.text}{i < current.length - 1 ? ' ' : ''}</span>)}
      </div>
    </AbsoluteFill>
  );
};


export const MotionVideo: React.FC<MotionProps> = (raw) => {
  useAnton();
  const { plan, assets, narration, music, words: spoken = [], personagem = { poses: {} } } = resolvePublic(raw) as MotionProps;
  const { fps, beats } = plan; const textura = plan.textura ?? 'filme'; const quadro = useCurrentFrame();
  const frames = (s: number) => Math.max(0, Math.round(s * fps));
  // Pausas na narração (trechos com o áudio original da obra): a voz e as palavras andam para frente no vídeo.
  const pausas = plan.pausas || [];
  const words = pausas.length ? spoken.map(w => ({ ...w, start: narrationToVideo(w.start, pausas), end: narrationToVideo(w.end, pausas) })) : spoken;
  const holes = pauseWindows(pausas);
  // A trilha fica num nível constante sob toda a narração (sem subir nos respiros entre frases);
  // só volta ao volume cheio depois da última palavra, numa rampa curta.
  const lastWordEnd = words.length ? Math.max(...words.map(w => w.end)) : 0;
  const RISE = 1.5;
  // Uma pausa no quadro zero dá espaço à trilha antes da voz. Outras pausas dão espaço ao áudio da obra.
  const openingEnd = holes[0]?.start === 0 ? holes[0].end : 0;
  // Toda mudança de som é gradual (curva suave): nada sobe ou desce de uma vez.
  const smooth = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
  const EDGE = 0.3; // metade da janela de fade nas bordas de uma pausa (o áudio da obra entra e sai junto)
  const duck = plan.duck ?? 0.25; const base = plan.musicVolume ?? 0.5; const pauseLevel = plan.musicPause ?? 0.12;
  const fadeOut = plan.musicFade ?? 3;
  const ramp = plan.musicRamp ?? 0;
  const underVoice = (t: number) => {
    if (!words.length) return 1;
    const after = t - (lastWordEnd + 0.3);
    return after <= 0 ? duck : after >= RISE ? 1 : duck + (1 - duck) * smooth(after / RISE);
  };
  const holeWeight = (t: number) => Math.max(0, ...holes.filter(h => h.start > 0).map(h => smooth((t - (h.start - EDGE)) / (2 * EDGE)) * (1 - smooth((t - (h.end - EDGE)) / (2 * EDGE)))));
  const musicVolume = (f: number) => {
    const t = f / fps;
    let level: number;
    if (ramp > 0 && openingEnd > 0 && t < openingEnd + ramp) level = t < openingEnd ? 1 : 1 - (1 - duck) * smooth((t - openingEnd) / ramp);
    else if (openingEnd > 0 && t < openingEnd) level = duck + (1 - duck) * Math.min(1, (openingEnd - t) / 0.22);
    else level = underVoice(t);
    const w = holeWeight(t);
    level = level * (1 - w) + pauseLevel * w;
    const tail = fadeOut > 0 ? Math.min(1, Math.max(0, (plan.duration - t) / fadeOut)) : 1;
    return base * level * tail;
  };
  const captionHidden = (t: number) => beats.some(b => b.legenda === false || NO_CAPTION.has(b.scene) ? t >= b.at && t < b.at + b.duration && (b.legenda !== true) : false);
  return (
    <Assets.Provider value={assets}>
      <PersonagemCtx.Provider value={personagem}>
      <NarracaoCtx.Provider value={{ src: narration || null, words: spoken, pausas }}>
      <AbsoluteFill style={{ background: '#000' }}>
        <AbsoluteFill style={textura === 'nenhuma' ? undefined : { transform: `${balancoProjetor(quadro, plan.width)} scale(1.003)` }}><CamadaBeats beats={beats} fps={fps} cenas={ALL_SCENES} /></AbsoluteFill>
        {textura !== 'nenhuma' && <Film />}
        <TexturaAnalogica tipo={textura} />
        {plan.captions !== false && words.length > 0 && <Captions words={words} fps={fps} hidden={captionHidden} vertical={plan.height > plan.width} />}
        {narration && narrationSegments(pausas).map(seg => (
          <Sequence key={`voz-${seg.from}`} from={frames(seg.at)} durationInFrames={seg.to === null ? undefined : Math.max(1, frames(seg.to - seg.from))}><Audio src={narration} trimBefore={frames(seg.from)} volume={plan.voiceVolume ?? 1} /></Sequence>
        ))}
        {music && !plan.musicParts?.length && <Audio src={music} loop trimBefore={frames(plan.musicStart || 0)} volume={musicVolume} />}
        {music && (plan.musicParts || []).map((part, i, parts) => {
          const end = part.duracao ? part.at + part.duracao : parts[i + 1]?.at ?? plan.duration;
          return <Sequence key={`trilha-${i}`} from={frames(part.at)} durationInFrames={Math.max(1, frames(end - part.at))}><Audio src={music} trimBefore={frames(part.inicio || 0)} volume={f => musicVolume(f + frames(part.at))} /></Sequence>;
        })}
        {beats.flatMap(beat => (beat.sfx || []).map((cue, i) => (
          <Sequence key={`${beat.id}-${i}`} from={frames(beat.at + (cue.at || 0))} durationInFrames={frames(3)}><Audio src={staticFile(`sfx/${cue.name}.wav`)} volume={cue.volume ?? 0.5} /></Sequence>
        )))}
      </AbsoluteFill>
      </NarracaoCtx.Provider>
      </PersonagemCtx.Provider>
    </Assets.Provider>
  );
};

const calculateMetadata: CalculateMetadataFunction<MotionProps> = ({ props }) => ({
  durationInFrames: Math.max(1, Math.ceil(props.plan.duration * props.plan.fps)), fps: props.plan.fps, width: props.plan.width, height: props.plan.height,
});

export const Root: React.FC = () => (
  <>
    <Composition id="KitMotion" component={MotionVideo} calculateMetadata={calculateMetadata} durationInFrames={1} fps={30} width={1920} height={1080}
      defaultProps={{ plan: { fps: 30, width: 1920, height: 1080, duration: 3, beats: [{ id: 'b1', scene: 'titulo', at: 0, duration: 3, props: { palavras: ['CONTENT LAB'] } }] }, assets: {} }} />
    <Composition id="KitThumb" component={Thumbnail} calculateMetadata={calculateThumb} durationInFrames={1} fps={30} width={1280} height={720}
      defaultProps={{ assets: {}, texto: 'O HERÓI *CHATO*' }} />
    <Composition id="KitPost" component={Post} calculateMetadata={calculatePost} durationInFrames={1} fps={30} width={1080} height={1080}
      defaultProps={{ assets: {}, card: 'capa', titulo: 'O HERÓI *CHATO*' }} />
  </>
);
