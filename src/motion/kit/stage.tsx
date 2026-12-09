import quadrinhosHq from '../../../assets/kit/backgrounds/quadrinhos-hq.png';
import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { AbsoluteFill, Img as RImg, OffthreadVideo, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, Halftone, Espiral, Stars, ease } from './fx';
import { PapelDobrasReal, PapelFacetado } from './papel';

export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
export type Asset = { src: string; kind: 'image' | 'video'; w?: number; h?: number; alfa?: boolean; obra?: string; format?: string };
/** Imagem bem mais alta que larga (capa de HQ, pôster). */
export const isPortrait = (asset?: Asset | null) => Boolean(asset && asset.kind === 'image' && asset.w && asset.h && asset.h > asset.w * 1.1);
export const Assets = createContext<Record<string, Asset>>({});
export const useAsset = (ref?: string): Asset | null => { const assets = useContext(Assets); if (!ref) return null; const id = ref.startsWith('media:') ? ref.slice(6) : ref; return assets[id] || null; };
export type Base = { len: number };

/**
 * Regra das obras: mídia de filme, desenho ou série sai ESPELHADA (flip horizontal) e com filtro de TV forte por padrão;
 * jogo e HQ não. O tipo vem do beat (`obra`, `espelhar`) ou da própria mídia (`obra` na importação). Só a mídia espelha:
 * textos, legendas e logos por cima continuam legíveis.
 */
export const OBRAS_ESPELHADAS = new Set(['filme', 'desenho', 'serie']);
export type ObraBeat = { obra?: string; espelhar?: boolean };
export const ObraCtx = createContext<ObraBeat>({});
export const useObra = () => useContext(ObraCtx);
/** A mídia `asset` deve sair espelhada neste beat? */
export const deveEspelhar = (beat: ObraBeat, asset?: Partial<Asset> | null) => beat.espelhar ?? OBRAS_ESPELHADAS.has(beat.obra || asset?.obra || '');
/** Tipo efetivo da obra (beat primeiro, depois a mídia). */
export const tipoObra = (beat: ObraBeat, asset?: Partial<Asset> | null) => beat.obra || asset?.obra;
/**
 * Estilo espelhado sem mudar o enquadramento: espelha o resultado em torno do centro do elemento, mesmo quando a mídia
 * tem `transformOrigin` fora do centro (foco no rosto): a origem é espelhada e um translate compensa a diferença.
 */
export const estiloEspelhado = (style: React.CSSProperties = {}): React.CSSProperties => {
  const origem = String(style.transformOrigin || '50% 50%').trim().split(/\s+/);
  const x = /%$/.test(origem[0]) ? parseFloat(origem[0]) : origem[0] === 'left' ? 0 : origem[0] === 'right' ? 100 : 50;
  const resto = origem.slice(1).join(' ') || '50%';
  const ajuste = Math.abs(x - 50) > 0.01 ? ` translateX(${(100 - 2 * x).toFixed(2)}%)` : '';
  return { ...style, transformOrigin: `${100 - x}% ${resto}`, transform: `scaleX(-1) ${style.transform || ''}${ajuste}`.trim() };
};
/** `Img` do kit: igual ao do Remotion, mas espelha sozinho as mídias da obra que devem sair espelhadas (pela regra acima). */
export const Img: React.FC<React.ComponentProps<typeof RImg>> = props => {
  const assets = useContext(Assets); const beat = useObra();
  const asset = Object.values(assets).find(a => a.src === props.src);
  const flip = asset ? deveEspelhar(beat, asset) : false;
  return <RImg {...props} data-espelhada={flip ? '1' : undefined} style={flip ? estiloEspelhado(props.style) : props.style} />;
};
export type Bg = 'estrelas' | 'espiral' | 'meio-tom' | 'solido' | 'gradiente' | 'grade-neon' | 'papel' | 'papel-dobras' | 'halftone' | 'quadrinhos';
/** Cores nomeadas (fundos e textos): as três da HQ mais uma paleta moderna e sólida para o fundo `solido`. */
export const COLORS: Record<string, string> = { branco: '#FFFFFF', preto: '#0E0E12', cinza: '#2B2D35', 'cinza-claro': '#D9DCE3', amarelo: '#FFD21F', vermelho: '#FF3B4E', azul: '#2F6BFF', verde: '#19C37D', roxo: '#7B5CFF', laranja: '#FF8A1F', tinta: C.ink };
export const color = (name?: string, fallback = C.white) => (name && (COLORS[name] || (/^#[0-9a-f]{6}$/i.test(name) ? name : null))) || fallback;

/** Palco: tamanho do vídeo e orientação. */
export const useStage = () => { const { width: W, height: H } = useVideoConfig(); return { W, H, V: H > W }; };
/** Tamanho de fonte que faz a palavra mais longa caber na largura (o texto quebra linha nas demais). */
export const fit = (text: string, width: number, max: number, lines = 3) => {
  const words = String(text).split(/\s+/).filter(Boolean);
  const longest = Math.max(3, ...words.map(word => word.length));
  const byWord = width / (longest * 0.58);
  const byLines = (width * lines) / Math.max(4, String(text).length * 0.6);
  return Math.min(max, byWord, Math.max(byLines, max * 0.45));
};

/** Fundo por nome. */
/**
 * Fundo quadrinhos: colagem enorme de painéis de HQ (6400×3600, bem maior que o Full HD, sem emendas) arrastada na
 * diagonal, da direita inferior para a esquerda superior. A borda direita completa a esquerda e a de baixo completa a de cima,
 * então o fim da imagem emenda no começo sem que se perceba. Levemente desfocada e escurecida para não roubar a atenção.
 */
const Quadrinhos: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: '#16141c' }}>
      <AbsoluteFill style={{ backgroundImage: `url(${quadrinhosHq})`, backgroundSize: '6400px 3600px', backgroundPosition: `${-f * 1.5}px ${-f * 0.85}px`, filter: 'blur(6px) brightness(.62) saturate(.9)' }} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 35%, rgba(0,0,0,.92))' }} />
    </AbsoluteFill>
  );
};

/** Mistura uma cor #RRGGBB com preto (k = quanto da cor fica). */
const escurecer = (hex: string, k: number) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');

/** Degradê vertical de cinema (padrão vermelho #E3001B → quase preto), com um bloom de luz no alto que respira devagar. */
const Gradiente: React.FC<{ tint?: string }> = ({ tint }) => {
  const f = useCurrentFrame();
  const top = color(tint, '#E3001B');
  return (
    <AbsoluteFill style={{ background: `linear-gradient(to bottom, ${top} 0%, ${escurecer(top, 0.55)} 42%, ${escurecer(top, 0.08)} 100%)` }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 70% 55% at ${50 + Math.sin(f / 70) * 6}% 8%, rgba(255,210,170,.28), transparent 70%)`, mixBlendMode: 'screen' }} />
    </AbsoluteFill>
  );
};

/** Grade neon (estilo Tron): piso em perspectiva com linhas brilhantes correndo para a câmera e o horizonte aceso. */
const GradeNeon: React.FC<{ tint?: string }> = ({ tint }) => {
  const f = useCurrentFrame();
  const luz = color(tint, '#3FE0FF');
  return (
    <AbsoluteFill style={{ background: 'linear-gradient(to bottom, #05030f 0%, #120a2e 48%, #05030f 100%)', overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 80% 30% at 50% 50%, ${luz}55, transparent 70%)` }} />
      <div style={{ position: 'absolute', left: '-50%', right: '-50%', top: '50%', height: '120%', transformOrigin: '50% 0%', transform: 'perspective(600px) rotateX(72deg)', backgroundImage: `linear-gradient(${luz} 3px, transparent 3px), linear-gradient(90deg, ${luz} 3px, transparent 3px)`, backgroundSize: '120px 120px', backgroundPosition: `0 ${(f * 4) % 120}px`, filter: `drop-shadow(0 0 6px ${luz})`, opacity: 0.85, maskImage: 'linear-gradient(to bottom, transparent, #000 25%)', WebkitMaskImage: 'linear-gradient(to bottom, transparent, #000 25%)' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 'calc(50% - 2px)', height: 4, background: luz, boxShadow: `0 0 24px 6px ${luz}` }} />
    </AbsoluteFill>
  );
};

export const BackgroundLayer: React.FC<{ kind?: Bg; tint?: string }> = ({ kind = 'estrelas', tint }) => {
  if (kind === 'quadrinhos') return <Quadrinhos />;
  if (kind === 'gradiente') return <Gradiente tint={tint} />;
  if (kind === 'grade-neon') return <GradeNeon tint={tint} />;
  if (kind === 'espiral') return <Espiral bg={color(tint, C.yellow)} />;
  if (kind === 'meio-tom') return <Halftone bg={color(tint, C.blue)} dot="rgba(255,255,255,.12)" />;
  // Paper drawn in code, four modes (see papel.tsx); `papel` is the faceted one.
  if (kind === 'papel') return <PapelFacetado />;
  if (kind === 'papel-dobras') return <PapelDobrasReal />;
  if (kind === 'halftone') return <Halftone />;
  // Cor sólida: só muda o `tom` (padrão preto). Usada nas cenas de texto em Anton.
  if (kind === 'solido') return <AbsoluteFill style={{ background: color(tint, COLORS.preto) }} />;
  return <Stars />;
};

/** Camada de fundo do beat: quando existe, o `Background` se desenha nela (e não dentro da cena), para o fundo poder ficar enquanto os elementos saem. */
export const BackgroundSlot = createContext<HTMLElement | null>(null);

/** Deslocamento acumulado do fundo em quadros: linear no começo, satura suavemente perto de 300 (nunca para de repente). */
export const deriva = (f: number) => 300 * (1 - Math.exp(-Math.max(0, f) / 300));

/** Fundo por nome, em um plano próprio: anda devagar contra o conteúdo (parallax 2.5D) e fica um pouco maior que o quadro para não mostrar borda. */
export const Background: React.FC<{ kind?: Bg; tint?: string }> = ({ kind = 'estrelas', tint }) => {
  const f = useCurrentFrame();
  const slot = useContext(BackgroundSlot);
  // Deriva com ease-out: começa na velocidade de antes e desacelera aos poucos, sem parar seco.
  const d = deriva(f);
  const layer = <AbsoluteFill style={{ transform: `translate(${(-d * 0.16).toFixed(2)}px, ${(d * 0.07).toFixed(2)}px) scale(1.1)` }}><BackgroundLayer kind={kind} tint={tint} /></AbsoluteFill>;
  return slot ? createPortal(layer, slot) : layer;
};

/** Entrada com zoom e desfoque de movimento + câmera em movimento contínuo (nunca parada). */
export const Camera: React.FC<{ children: React.ReactNode; push?: number; from?: number; fixed?: boolean }> = ({ children, push = 0.00035, from = 1.18, fixed = false }) => {
  const f = useCurrentFrame();
  if (fixed) return <AbsoluteFill>{children}</AbsoluteFill>;
  // Entrada com estouro: passa um pouco do enquadramento final (0,97) e assenta em 1.
  const s = interpolate(f, [0, 5, 10], [from, 0.97, 1], { ...clamp, easing: ease });
  const b = interpolate(f, [0, 5], [10, 0], clamp);
  return <AbsoluteFill style={{ transform: `scale(${s * (1 + Math.min(f, 300) * push)}) rotate(${Math.sin(f / 40) * 0.4}deg)`, filter: b > 0.2 ? `blur(${b}px)` : undefined }}>{children}</AbsoluteFill>;
};

/** O áudio original da obra entra e sai em fade (0,6 s): começa antes de a narração acabar e termina com a narração já de volta. */
const SOM_FADE = 0.6;
const smoothFade = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };

/** Mídia (imagem ou vídeo sem áudio) cobrindo a caixa, com Ken Burns: entrar, sair ou panorâmica. */
export const Media: React.FC<{ asset: Asset | null; len: number; motion?: 'entrar' | 'sair' | 'panoramica' | 'fixo'; fit?: 'cover' | 'contain'; style?: React.CSSProperties; inicio?: number; som?: boolean; volume?: number; zoom?: number; foco?: string }> = ({ asset, len, motion = 'entrar', fit = 'cover', style: extra, inicio = 0, som = false, volume = 1, zoom = 1, foco }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig(); const beat = useObra();
  if (!asset) return <AbsoluteFill style={{ background: C.ink }} />;
  // Ken Burns com easy in/out leve: metade linear (não para) e metade senoidal (acelera e freia).
  const lin = Math.max(0, Math.min(1, f / Math.max(1, len))); const t = 0.5 * lin + 0.5 * (0.5 - 0.5 * Math.cos(Math.PI * lin));
  const scale = (motion === 'fixo' ? 1 : fit === 'contain' ? (motion === 'sair' ? 0.98 - 0.04 * t : 0.94 + 0.04 * t) : (motion === 'sair' ? 1.18 - 0.14 * t : 1.04 + 0.14 * t)) * zoom;
  const x = motion === 'panoramica' ? interpolate(t, [0, 1], [-4, 4]) : 0;
  // `foco` (object-position) escolhe a parte que fica no quadro quando a mídia é cortada (ex.: '50% 20%' = rosto no alto).
  const style: React.CSSProperties = { width: '100%', height: '100%', objectFit: fit, objectPosition: foco, transform: `scale(${scale}) translateX(${x}%)`, transformOrigin: foco, ...extra };
  // Vídeo: `inicio` escolhe o trecho da fonte; `som` deixa ouvir o áudio original (trecho com pausa na narração).
  if (asset.kind !== 'video') return <Img src={asset.src} style={style} />;
  const flip = deveEspelhar(beat, asset);
  return <OffthreadVideo src={asset.src} muted={!som} volume={som ? (fr: number) => volume * smoothFade(fr / Math.max(1, Math.round(SOM_FADE * fps))) * smoothFade((len - fr) / Math.max(1, Math.round(SOM_FADE * fps))) : 0} trimBefore={Math.max(0, Math.round(inicio * fps))} style={flip ? estiloEspelhado(style) : style} data-espelhada={flip ? '1' : undefined} />;
};
