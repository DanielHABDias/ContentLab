import React from 'react';
import { Player, Thumbnail } from '@remotion/player';
import { AbsoluteFill } from 'remotion';
import quadro1 from '../../assets/kit/graphics/demo-quadro-1.svg?url';
import quadro2 from '../../assets/kit/graphics/demo-quadro-2.svg?url';
import quadro3 from '../../assets/kit/graphics/demo-quadro-3.svg?url';
import demoFigure from '../../assets/kit/graphics/demo-personagem.svg?url';
import shield from '../../assets/kit/graphics/escudo.svg?url';
import lamp from '../../assets/kit/graphics/lampada.svg?url';
import scale from '../../assets/kit/graphics/balanca.svg?url';
import { NARRATIVE_SCENES } from '../motion/kit/narrative';
import { Assets, Background, SCENES } from '../motion/kit/scenes';
import { Film } from '../motion/kit/fx';
import { PersonagemCtx } from '../motion/kit/Personagem';
import { TelaFinal } from '../motion/kit/telafinal';
import { Extras } from '../motion/kit/overlays';
import { MolduraObra, molduraDoBeat } from '../motion/kit/moldura';
import { ObraCtx } from '../motion/kit/stage';
import { CamadaBeats } from '../motion/kit/passagens';
import { Post } from '../motion/kit/Post';

/** Prévia de transição: os beats do exemplo (durações em segundos) ficam contíguos, como no plano. */
export const beatsDaPrevia = beats => { let at = 0; return (beats || []).map((beat, i) => { const item = { id: `p${i + 1}`, ...beat, at }; at += beat.duration; return item; }); };

/** Prévias ao vivo do kit no navegador (@remotion/player): as mesmas cenas e fundos do render. */
const FPS = 30;
/** A tela final só monta a página com um personagem: na prévia, um gráfico neutro do kit faz esse papel. */
const DEMO_CHARACTER = { poses: { parado: { src: demoFigure, w: 620, h: 1000 } } };

const SceneLazy3D = React.lazy(() => import('../motion/kit/three').then(module => ({ default: module.SCENES_3D.paineis3d })));

function SceneDemo({ scene, props: raw, len }) {
  // Prévias de extras (caixinhas, onda sonora): o exemplo traz `extras`, desenhados por cima da cena como no render.
  // `obra`, `espelhar` e `moldura` são campos do beat: na prévia valem como no render (mídia espelhada, moldura de cena crua).
  const { extras, obra, espelhar, moldura: molduraProp, ...props } = raw || {};
  const moldura = molduraDoBeat({ scene, props, moldura: molduraProp });
  // A cena WebGL (three.js) é pesada: só carrega quando for a escolhida, para as outras prévias abrirem rápido.
  const Scene = scene === 'telafinal' ? TelaFinal : SCENES[scene] || SceneLazy3D;
  const demoAssets = { demo0: { src: quadro1, kind: 'image', w: 1600, h: 900 }, demo1: { src: quadro2, kind: 'image', w: 1600, h: 900 }, demo2: { src: quadro3, kind: 'image', w: 1600, h: 900 }, demoRecorte: { src: demoFigure, kind: 'image', w: 620, h: 1000 }, ...(NARRATIVE_SCENES[scene] ? { demo0: { src: shield, kind: 'image', w: 1000, h: 1000 }, demo1: { src: lamp, kind: 'image', w: 1000, h: 1000 }, demo2: { src: scale, kind: 'image', w: 1000, h: 1000 } } : {}) };
  const demo = (value, index = 0, nested = false) => Array.isArray(value) ? value.map((item, i) => demo(item, i, true)) : value && typeof value === 'object' ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, demo(item, index, true)])), ...(nested && 'titulo' in value ? { midia: `media:demo${index % 3}` } : {}) } : value;
  const input = NARRATIVE_SCENES[scene] ? { ...demo(props), ...(scene === 'lupaEvidencia' ? { midia: 'media:demo0' } : {}) } : props;
  if (scene === 'transicao') return <PersonagemCtx.Provider value={DEMO_CHARACTER}><Assets.Provider value={demoAssets}><AbsoluteFill style={{ background: '#000' }}><CamadaBeats beats={beatsDaPrevia(props.beats)} fps={FPS} cenas={SCENES}/><Film/></AbsoluteFill></Assets.Provider></PersonagemCtx.Provider>;
  const view = <Assets.Provider value={demoAssets}><AbsoluteFill style={{ background: '#000' }}><React.Suspense fallback={null}>{Scene ? <Scene len={len} {...input}/> : null}</React.Suspense>{extras?.length ? <Extras extras={extras} fps={FPS} beatLen={len}/> : null}{moldura ? <MolduraObra moldura={moldura} len={len}/> : null}<Film/></AbsoluteFill></Assets.Provider>;
  return <PersonagemCtx.Provider value={DEMO_CHARACTER}><ObraCtx.Provider value={{ obra, espelhar }}>{view}</ObraCtx.Provider></PersonagemCtx.Provider>;
}

function BackgroundDemo({ kind, tint }) {
  return <AbsoluteFill><Background kind={kind} tint={tint}/></AbsoluteFill>;
}

export function ScenePlayer({ scene, props, vertical = false, seconds = 5 }) {
  const len = seconds * FPS;
  return <Player component={SceneDemo} inputProps={{ scene, props, len }} durationInFrames={len} fps={FPS}
    compositionWidth={vertical ? 1080 : 1920} compositionHeight={vertical ? 1920 : 1080}
    controls loop autoPlay muted clickToPlay style={{ width: '100%', aspectRatio: vertical ? '9 / 16' : '16 / 9', maxHeight: vertical ? 560 : undefined }}/>;
}

export function BackgroundPlayer({ kind, tint, playing = false }) {
  // Full-HD composition so size-dependent backgrounds (big comic collage) look like the real render.
  const props = { component: BackgroundDemo, inputProps: { kind, tint }, durationInFrames: 10 * FPS, fps: FPS,
    compositionWidth: 1920, compositionHeight: 1080, style: { width: '100%', aspectRatio: '16 / 9' } };
  return playing ? <Player {...props} loop autoPlay muted/> : <Thumbnail {...props} frameToDisplay={60}/>;
}

/** Card de post 1:1 (KitPost) parado, com as mídias de demonstração do kit e um personagem neutro. */
const POST_ASSETS = { demo0: { src: quadro1, kind: 'image', w: 1600, h: 900 }, demo1: { src: quadro2, kind: 'image', w: 1600, h: 900 }, demo2: { src: quadro3, kind: 'image', w: 1600, h: 900 }, demoRecorte: { src: demoFigure, kind: 'image', w: 620, h: 1000 } };
const PostDemo = props => <Post {...props} assets={POST_ASSETS} personagem={DEMO_CHARACTER}/>;
export function PostPreview({ props }) {
  return <Thumbnail component={PostDemo} inputProps={props} durationInFrames={1} fps={FPS} compositionWidth={1080} compositionHeight={1080} frameToDisplay={0} style={{ width: '100%', aspectRatio: '1 / 1' }}/>;
}
