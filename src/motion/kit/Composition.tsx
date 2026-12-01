import React, { useState } from 'react';
import { AbsoluteFill, Audio, Composition, Sequence, staticFile, useCurrentFrame, CalculateMetadataFunction } from 'remotion';
import { ANTON, C, Film, Flash, resolvePublic, useAnton } from './fx';
import { Thumbnail, calculateThumb } from './Thumbnail';
import { SCENES_3D } from './three';
import { Extra, Extras } from './overlays';
import { FaixasBeat } from './cinema';
import { Character, PersonagemCtx } from './Personagem';
import { Asset, Assets, SCENES } from './scenes';
import { BackgroundSlot } from './stage';
import { TelaFinal } from './telafinal';
import { narrationSegments, narrationToVideo, pauseWindows } from './pausas.js';
import { InicioBeat, NarracaoCtx } from './onda-sonora';
import { Moldura, MolduraObra, molduraDoBeat } from './moldura';
import { ObraCtx } from './stage';

/**
 * Composição única do roteiro em beats (contrato `contentlab-motion-v1`).
 * Tempos em segundos; o editor resolve `media:<id>` em `assets` (caminhos da pasta pública).
 */
/** Quadros em que o beat anterior continua visível por baixo do próximo (fusão fluida). */
const FLUID_TAIL = 10;
/**
 * Fusão fluida entre beats: os elementos do beat que sai somem rápido e só o fundo fica; um fundo novo cruza por cima e,
 * logo depois, os elementos do beat seguinte entram. Sem corte seco, sem flash e sem rush.
 */
const Fluida: React.FC<{ len: number; tail: number; fluidIn: boolean; children: React.ReactNode }> = ({ len, tail, fluidIn, children }) => {
  const f = useCurrentFrame();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const bgIn = fluidIn ? Math.min(1, f / 8) : 1;
  const fgIn = fluidIn ? Math.max(0, Math.min(1, (f - 4) / 6)) : 1;
  const fgOut = tail ? Math.max(0, Math.min(1, (f - len) / 5)) : 0;
  return (
    <AbsoluteFill>
      <AbsoluteFill ref={setSlot} style={{ opacity: bgIn }} />
      <BackgroundSlot.Provider value={slot}>
        {slot && <AbsoluteFill style={{ opacity: fgIn * (1 - fgOut), transform: `scale(${(0.96 + 0.04 * fgIn) * (1 - fgOut * 0.06)})`, filter: fgOut > 0 ? `blur(${fgOut * 6}px)` : undefined }}>{children}</AbsoluteFill>}
      </BackgroundSlot.Provider>
    </AbsoluteFill>
  );
};

export type Beat = { id: string; scene: string; at: number; duration: number; props?: Record<string, unknown>; sfx?: Array<{ name: string; at?: number; volume?: number }>; flash?: boolean; transicao?: 'fluida' | 'corte'; legenda?: boolean; extras?: Extra[]; faixas?: 'cinema' | 'ornamento'; obra?: string; espelhar?: boolean; moldura?: boolean | Moldura };
export type Word = { start: number; end: number; text: string };
export type MotionProps = {
  plan: { fps: number; width: number; height: number; duration: number; beats: Beat[]; captions?: boolean; musicVolume?: number; duck?: number; pausas?: Array<{ em: number; duracao: number }>; musicPause?: number; musicFade?: number; musicStart?: number; musicParts?: Array<{ at: number; inicio?: number; duracao?: number }>; voiceVolume?: number };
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
  const { fps, beats } = plan;
  const frames = (s: number) => Math.max(0, Math.round(s * fps));
  // Pausas na narração (trechos com o áudio original da obra): a voz e as palavras andam para frente no vídeo.
  const pausas = plan.pausas || [];
  const words = pausas.length ? spoken.map(w => ({ ...w, start: narrationToVideo(w.start, pausas), end: narrationToVideo(w.end, pausas) })) : spoken;
  const holes = pauseWindows(pausas);
  // A trilha fica num nível constante sob toda a narração (sem subir nos respiros entre frases);
  // só volta ao volume cheio depois da última palavra, numa rampa curta.
  const lastWordEnd = words.length ? Math.max(...words.map(w => w.end)) : 0;
  const RISE = 1.5;
  const inHole = (t: number) => holes.some(h => t >= h.start - 0.2 && t < h.end + 0.2);
  const duck = plan.duck ?? 0.25; const base = plan.musicVolume ?? 0.5; const pauseLevel = plan.musicPause ?? 0.12;
  const fadeOut = plan.musicFade ?? 3;
  const underVoice = (t: number) => {
    if (!words.length) return 1;
    const after = t - (lastWordEnd + 0.3);
    return after <= 0 ? duck : after >= RISE ? 1 : duck + (1 - duck) * (after / RISE);
  };
  const musicVolume = (f: number) => {
    const t = f / fps;
    const level = inHole(t) ? pauseLevel : underVoice(t);
    const tail = fadeOut > 0 ? Math.min(1, Math.max(0, (plan.duration - t) / fadeOut)) : 1;
    return base * level * tail;
  };
  const captionHidden = (t: number) => beats.some(b => b.legenda === false || NO_CAPTION.has(b.scene) ? t >= b.at && t < b.at + b.duration && (b.legenda !== true) : false);
  return (
    <Assets.Provider value={assets}>
      <PersonagemCtx.Provider value={personagem}>
      <NarracaoCtx.Provider value={{ src: narration || null, words: spoken, pausas }}>
      <AbsoluteFill style={{ background: '#000' }}>
        {beats.map(beat => {
          const Scene = ALL_SCENES[beat.scene];
          const len = Math.max(1, frames(beat.duration));
          const index = beats.indexOf(beat); const next = beats[index + 1];
          const fluidIn = index > 0 && (beat.transicao ?? 'fluida') === 'fluida';
          // O beat que sai fica montado alguns quadros por baixo do próximo, que entra com fusão: o fundo e as formas se transformam sem corte seco.
          const tail = next && Math.abs(frames(next.at) - (frames(beat.at) + len)) <= 1 && (next.transicao ?? 'fluida') === 'fluida' ? FLUID_TAIL : 0;
          return Scene ? <Sequence key={beat.id} from={frames(beat.at)} durationInFrames={len + tail} style={{ isolation: 'isolate', zIndex: 0 }}><InicioBeat.Provider value={frames(beat.at)}><ObraCtx.Provider value={{ obra: beat.obra, espelhar: beat.espelhar }}><Fluida len={len} tail={tail} fluidIn={fluidIn}><Scene len={len} {...(beat.props || {})} />{beat.extras?.length ? <Extras extras={beat.extras} fps={fps} beatLen={len} /> : null}{beat.faixas ? <FaixasBeat tipo={beat.faixas} /> : null}{(() => { const m = molduraDoBeat(beat); return m ? <MolduraObra moldura={m} len={len} /> : null; })()}</Fluida></ObraCtx.Provider></InicioBeat.Provider></Sequence> : null;
        })}
        {beats.filter(b => b.flash !== false && b.transicao === 'corte' && b.at > 0).map(b => <Flash key={`f${b.id}`} at={frames(b.at)} length={5} />)}
        <Film />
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
  </>
);
