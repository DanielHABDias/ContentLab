import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Img } from './stage';
import { ANTON, C, Punch, anticipate, ease, pop } from './fx';
import { Asset, Background, Base, Bg, Media, clamp, color, fit, useAsset, useStage } from './stage';

/**
 * Cenas para PNGs livres de personagens das obras (recortes com fundo transparente), no lugar do Nox.
 * O PNG é a peça principal; o fundo é a obra desfocada (`midia`) ou um fundo do kit. Sem título obrigatório.
 */
type PersonagemPNG = { midia: string; rotulo?: string; foco?: 'esquerda' | 'centro' | 'direita' };

/** Brilho de recorte: contorno fino e halo na cor da luz, mais uma sombra escura que descola o PNG do fundo. */
export const rimLight = (luz: string, size: number) => `drop-shadow(0 0 ${Math.max(2, size * 0.004)}px ${luz}) drop-shadow(0 0 ${size * 0.025}px ${luz}) drop-shadow(${-size * 0.012}px 0 ${size * 0.03}px ${luz}aa) drop-shadow(0 ${size * 0.03}px ${size * 0.05}px rgba(0,0,0,.55))`;

/** Etiqueta amarela de rótulo (nunca caixa preta atrás de texto). */
const Etiqueta: React.FC<{ text: string; size: number; style?: React.CSSProperties }> = ({ text, size, style }) => (
  <div style={{ position: 'absolute', background: C.yellow, border: `${Math.max(4, size / 9)}px solid ${C.ink}`, borderRadius: size * 0.5, padding: `${size * 0.12}px ${size * 0.5}px`, fontFamily: ANTON, fontSize: size, lineHeight: 1.05, color: C.ink, textTransform: 'uppercase', whiteSpace: 'nowrap', boxShadow: `${size / 10}px ${size / 10}px 0 ${C.ink}`, ...style }}>{text}</div>
);

/** Fundo da cena: a obra desfocada e escurecida (camada mais distante) ou o fundo nomeado do kit. */
const FundoObra: React.FC<{ asset: Asset | null; len: number; inicio?: number; fundo: Bg; tom?: string; blur: number; dx: number }> = ({ asset, len, inicio, fundo, tom, blur, dx }) => (
  <AbsoluteFill style={{ transform: `translateX(${dx}px) scale(1.12)` }}>
    <Background kind={fundo} tint={tom} />
    {asset && <AbsoluteFill style={{ filter: `blur(${blur}px) brightness(.55) saturate(1.1)` }}><Media asset={asset} len={len} motion="entrar" inicio={inicio} /></AbsoluteFill>}
  </AbsoluteFill>
);

/**
 * Personagem em destaque: um PNG grande com luz de recorte (contraluz na cor `luz`), brilho nas bordas, sombra no chão,
 * respiração leve e entrada com antecipação. Parallax 2.5D em três camadas: obra ao fundo, luz/chão no meio, PNG à frente.
 */
export const PersonagemDestaque: React.FC<Base & { personagem: PersonagemPNG; midia?: string; inicio?: number; fundo?: Bg; tom?: string; luz?: string; palavra?: string }> = ({ len, personagem, midia, inicio, fundo = 'solido', tom, luz, palavra }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const png = useAsset(personagem?.midia); const bg = useAsset(midia);
  const light = color(luz, C.blue);
  const enter = anticipate(f, 0, 16);
  const drift = Math.sin(f / 48) * (V ? 18 : 34) + interpolate(f, [0, len], [-1, 1], clamp) * (V ? 14 : 26);
  const breath = 1 + Math.sin(f / 16) * 0.012;
  const h = H * (V ? 0.66 : 0.9);
  const ratio = png?.w && png?.h ? png.w / png.h : 0.62; const w = h * ratio;
  const side = personagem?.foco || (palavra && !V ? 'direita' : 'centro');
  const cx = side === 'esquerda' ? W * 0.3 : side === 'direita' ? W * 0.68 : W / 2;
  const floorY = V ? H * 0.84 : H * 0.97;
  const glow = interpolate(f, [4, 20], [0, 1], { ...clamp, easing: ease }) * (0.85 + 0.15 * Math.sin(f / 11));
  const word = palavra ? pop(f, Math.min(len * 0.35, 18), 9) : 0;
  const wordSize = palavra ? fit(palavra, V ? W - 120 : W * 0.5, V ? 220 : 260, 2) : 0;
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <FundoObra asset={bg} len={len} inicio={inicio} fundo={fundo} tom={tom} blur={bg ? 14 : 0} dx={-drift * 0.25} />
      <AbsoluteFill style={{ transform: `translateX(${-drift * 0.55}px)` }}>
        <div style={{ position: 'absolute', left: cx - h * 0.55, top: floorY - h * 1.05, width: h * 1.1, height: h * 1.1, borderRadius: '50%', background: `radial-gradient(circle, ${light}cc 0%, ${light}55 32%, transparent 68%)`, opacity: glow, filter: 'blur(8px)' }} />
        <div style={{ position: 'absolute', left: cx - w * 0.6, top: floorY - h * 0.035, width: w * 1.2, height: h * 0.07, borderRadius: '50%', background: 'radial-gradient(ellipse, rgba(0,0,0,.7) 0%, rgba(0,0,0,.35) 45%, transparent 72%)', transform: `scaleX(${0.6 + 0.4 * Math.min(1, Math.max(0, enter))})` }} />
      </AbsoluteFill>
      {palavra && <div style={{ position: 'absolute', left: V ? 60 : side === 'esquerda' ? W * 0.5 : 70, right: V ? 60 : side === 'esquerda' ? 70 : W * 0.48, top: V ? H * 0.08 : H * 0.36, textAlign: V ? 'center' : side === 'esquerda' ? 'left' : 'right', transform: `translateX(${-drift * 0.8}px) scale(${word})` }}><Punch size={wordSize} color={C.yellow} split={5}>{palavra}</Punch></div>}
      <div style={{ position: 'absolute', left: cx - w / 2, top: floorY - h, width: w, height: h, transformOrigin: '50% 100%', transform: `translateX(${-drift}px) translateY(${(1 - enter) * h * 0.55}px) scale(${0.9 + 0.1 * enter}) scaleY(${breath})`, filter: rimLight(light, h) }}>
        {png ? <Img src={png.src} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%' }} /> : <div style={{ width: '100%', height: '100%', borderRadius: '45% 45% 20% 20%', background: `linear-gradient(to top, ${C.ink}, ${light})`, opacity: 0.85 }} />}
      </div>
      {personagem?.rotulo && <Etiqueta text={personagem.rotulo} size={V ? 54 : 48} style={{ left: cx - drift - w * 0.3, top: floorY - h * 0.22, transform: `scale(${pop(f, 10, 8)}) rotate(-3deg)` }} />}
    </AbsoluteFill>
  );
};

export const SCENES_PERSONAGENS_PNG: Record<string, React.FC<any>> = { personagemDestaque: PersonagemDestaque };
