import React from 'react';
import { AbsoluteFill, interpolate, random, useCurrentFrame } from 'remotion';
import { Img } from './stage';
import { ANTON, C, LuzCinema, Punch, TextoBrilho, anticipate, ease, pop, shake } from './fx';
import { Background, Base, Bg, Media, clamp, color, fit, useAsset, useStage } from './stage';

/** Cenas de motion design de composição própria: o fundo, a câmera e a tipografia contam a ideia, sem painel de HQ. */

const WIPE_TONS = ['amarelo', 'vermelho', 'azul', 'amarelo', 'vermelho'];

/**
 * Título empilhado (`titulo` com modo "empilhar"): cada palavra entra gigante e FICA na tela, empilhada; a cada palavra
 * a cor do fundo muda com uma cortina circular que nasce na palavra nova. Gancho e viradas de tese.
 */
export const TituloEmpilhado: React.FC<Base & { palavras: string[]; fundo?: Bg; tons?: string[]; cores?: string[] }> = ({ len, palavras, fundo = 'meio-tom', tons, cores = [] }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const list = palavras.slice(0, 5); const n = Math.max(1, list.length); const step = Math.max(8, Math.floor((len - 6) / n));
  const k = Math.min(n - 1, Math.floor(f / step)); const local = f - k * step;
  const tints = (tons?.length ? tons : WIPE_TONS);
  const bg = (i: number) => <Background kind={fundo} tint={tints[i % tints.length]} />;
  const lineH = Math.min(H / (n + 1.2), V ? 300 : 280);
  const size = Math.min(lineH * 0.98, ...list.map(word => fit(word, W - 160, 400, 1)));
  const reveal = interpolate(local, [0, 9], [0, 1], { ...clamp, easing: ease });
  const originY = H / 2 + (k - (n - 1) / 2) * lineH;
  return (
    <AbsoluteFill style={{ transform: shake(f, list.map((_, i) => i * step), 14) }}>
      {bg(Math.max(0, k - 1))}
      {k > 0 && <AbsoluteFill style={{ clipPath: `circle(${reveal * Math.hypot(W, H)}px at ${W / 2}px ${originY}px)` }}>{bg(k)}</AbsoluteFill>}
      {k === 0 && <AbsoluteFill>{bg(0)}</AbsoluteFill>}
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        {list.map((word, i) => {
          if (i > k) return null;
          const at = f - i * step; const s = interpolate(at, [0, 3, 7], [2.1, 0.92, 1], { ...clamp });
          return <div key={i} style={{ transform: `scale(${i === k ? s : 1})`, height: lineH, display: 'flex', alignItems: 'center' }}><Punch size={size} color={color(cores[i], i === n - 1 ? C.yellow : C.white)} split={5} style={{ padding: '4px 26px' }}>{word}</Punch></div>;
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/**
 * Página deitada: a mídia (página web, documento, captura) fica sobre uma mesa escura, iluminada por uma luminária (poça de luz
 * quente com bordas em meio-tom e vinheta), vista em perspectiva. A câmera desliza pela página de cima para baixo, vai se
 * erguendo até ficar quase de frente, e com `marca` (um retângulo da página em frações) o destaque é pintado com marca-texto,
 * contornado em vermelho e a câmera aproxima. O fim pode terminar numa palavra neon sobre a página escurecida.
 */
export const PaginaDeitada: React.FC<Base & { midia: string; rotulo?: string; palavra?: string; marca?: { x: number; y: number; w: number; h: number }; inicio?: number; fundo?: Bg; tom?: string }> = ({ len, midia, rotulo, palavra, marca, inicio, fundo = 'solido', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const asset = useAsset(midia);
  const fly = Math.max(24, len - (palavra ? 28 : 6));
  const pan = interpolate(f, [4, fly], [0, 1], { ...clamp, easing: (t: number) => 0.3 * t + 0.7 * ease(t) });
  const pw = V ? W * 0.86 : W * 0.56; const ph = asset?.w && asset?.h ? pw * (asset.h / asset.w) : pw * 1.4;
  const travel = marca ? 0 : Math.max(0, ph - H * 0.7);
  const enter = anticipate(f, 0, 14);
  const alvo = marca ? { x: lim01(marca.x + marca.w / 2), y: lim01(marca.y + marca.h / 2) } : { x: 0.5, y: 0.5 };
  const aproxima = marca ? interpolate(f, [fly * 0.45, fly - 4], [0, 1], { ...clamp, easing: ease }) : 0;
  const pinta = marca ? interpolate(f, [fly * 0.7, fly + 6], [0, 1], { ...clamp, easing: ease }) : 0;
  const dim = interpolate(f, [fly - 4, fly + 8], [0, 1], { ...clamp, easing: ease });
  const word = palavra ? pop(f, fly, 10) : 0;
  const rx = 58 - pan * 30 - aproxima * 16; const rz = -5 + pan * 6 - aproxima * 2;
  const zoom = 1 + 0.18 * pan + aproxima * 0.55;
  const dx = (0.5 - alvo.x) * pw * aproxima; const dy = (0.5 - alvo.y) * ph * aproxima;
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ background: 'rgba(5,5,10,.72)' }} />
      {/* Luminária: poça de luz quente sobre a mesa; respira de leve. */}
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 52% 62% at 50% 46%, rgba(255,222,160,${(0.42 + Math.sin(f / 21) * 0.03).toFixed(3)}), rgba(255,200,120,.14) 48%, transparent 72%)`, mixBlendMode: 'screen' }} />
      <AbsoluteFill style={{ perspective: 1500, perspectiveOrigin: V ? '50% 42%' : '50% 30%', filter: `blur(${(dim * 6).toFixed(1)}px) brightness(${(1 - dim * 0.5).toFixed(2)})` }}>
        <div style={{ position: 'absolute', left: W / 2 - pw / 2, top: V ? Math.max(H * 0.12, H * 0.44 - ph * 0.5) : H * 0.16, width: pw, height: ph, transformOrigin: '50% 0%', transform: `translateY(${(1 - Math.min(1, Math.max(0, enter))) * 320 - pan * travel * zoom + dy}px) translateX(${dx}px) rotateX(${rx}deg) rotateZ(${rz}deg) scale(${zoom.toFixed(3)})` }}>
          <div style={{ position: 'absolute', inset: 0, transform: `translate(${pw * 0.03}px, ${pw * 0.05}px)`, background: 'rgba(0,0,0,.8)', filter: `blur(${(pw * 0.03).toFixed(1)}px)` }} />
          <div style={{ position: 'absolute', inset: 0, border: `${pw / 130}px solid ${C.ink}`, background: '#fff', overflow: 'hidden' }}>
            {asset ? <Media asset={asset} len={len} motion="fixo" inicio={inicio} /> : <div style={{ padding: pw * 0.06, fontFamily: ANTON, fontSize: pw / 14, color: C.ink, textTransform: 'uppercase' }}>{rotulo || 'PÁGINA'}</div>}
            <AbsoluteFill style={{ background: 'linear-gradient(115deg, rgba(255,255,255,.22), transparent 35%, rgba(0,0,0,.2))' }} />
            {marca && <>
              <div data-marca style={{ position: 'absolute', left: `${marca.x * 100}%`, top: `${marca.y * 100}%`, width: `${marca.w * 100}%`, height: `${marca.h * 100}%`, background: '#FFE600', mixBlendMode: 'multiply', opacity: 0.85, transformOrigin: 'left', transform: `scaleX(${pinta.toFixed(3)})` }} />
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: 'absolute', left: `${(marca.x - 0.02) * 100}%`, top: `${(marca.y - 0.015) * 100}%`, width: `${(marca.w + 0.04) * 100}%`, height: `${(marca.h + 0.03) * 100}%`, overflow: 'visible' }}>
                <rect x="1" y="1" width="98" height="98" rx="8" fill="none" stroke="#E63946" strokeWidth={5} vectorEffect="non-scaling-stroke" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - pinta} />
              </svg>
            </>}
          </div>
        </div>
      </AbsoluteFill>
      {rotulo && <div style={{ position: 'absolute', left: 0, top: V ? H * 0.06 : 50, background: C.yellow, borderRight: `7px solid ${C.ink}`, borderBottom: `7px solid ${C.ink}`, padding: '8px 24px', fontFamily: ANTON, fontSize: V ? 56 : 52, color: C.ink, transform: `translateX(${(1 - anticipate(f, 3, 12)) * -420}px)` }}>{rotulo}</div>}
      {palavra && f >= fly && <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', display: 'flex', transform: `scale(${word})` }}><TextoBrilho size={fit(palavra, W - 140, V ? 280 : 340, 2)} luz={C.yellow} brilho={1.1}>{palavra}</TextoBrilho></AbsoluteFill>}
      <LuzCinema de="cima" luz="#FFE0A8" forca={0.8} vinheta={0.7} baixo={0.6} flashes={palavra ? [fly] : []} />
    </AbsoluteFill>
  );
};
const lim01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Palavra em profundidade: obra escurecida ao fundo, a palavra gigante com extrusão (camadas de sombra) girando devagar
 * no espaço e, opcionalmente, um recorte PNG à frente dela (a palavra fica ENTRE a obra e o recorte). `girar: false`
 * deixa a palavra de frente, só com parallax entre os três planos.
 */
export const PalavraProfunda: React.FC<Base & { palavra: string; midia?: string; recorte?: string; inicio?: number; fundo?: Bg; tom?: string; cor?: string; girar?: boolean }> = ({ len, palavra, midia, recorte, inicio, fundo = 'solido', tom, cor, girar = true }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const asset = useAsset(midia); const cut = useAsset(recorte);
  const size = fit(palavra, W - 120, V ? 300 : 420, 2);
  const orbit = girar ? Math.sin(f / 36) * 11 : Math.sin(f / 60) * 2; const drift = girar ? 0 : Math.sin(f / 50) * W * 0.008; const rise = interpolate(f, [0, 12], [0.4, 1], { ...clamp, easing: ease });
  const layers = Array.from({ length: 14 }, (_, i) => i);
  const fill = color(cor, C.yellow);
  const rim = fill === C.yellow ? '#fff' : C.yellow;
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      {asset && <AbsoluteFill style={{ opacity: 0.55, filter: 'brightness(.45) saturate(.9) blur(1.5px)' }}><Media asset={asset} len={len} motion="entrar" inicio={inicio} /></AbsoluteFill>}
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 55%, transparent 30%, rgba(0,0,0,.7))' }} />
      <AbsoluteFill style={{ perspective: 1100, justifyContent: 'center', alignItems: 'center', display: 'flex' }}>
        <div style={{ position: 'relative', transformStyle: 'preserve-3d', transform: `scale(${rise}) rotateY(${orbit}deg) rotateX(${-4 + Math.cos(f / 44) * 3}deg)` }}>
          {layers.map(i => <div key={i} style={{ position: 'absolute', inset: 0, display: 'flex', justifyContent: 'center', alignItems: 'center', transform: `translateZ(${-i * 9}px)`, opacity: 1 }}><div style={{ fontFamily: ANTON, fontSize: size, lineHeight: 1, textTransform: 'uppercase', color: '#1b1033', whiteSpace: 'nowrap' }}>{palavra}</div></div>)}
          <div style={{ position: 'relative', transform: 'translateZ(4px)', fontFamily: ANTON, fontSize: size, lineHeight: 1, textTransform: 'uppercase', color: fill, whiteSpace: 'nowrap', WebkitTextStroke: `${Math.max(2, size * 0.012)}px ${rim}`, textShadow: `0 0 ${size * 0.12}px rgba(255,255,255,.35)` }}>{palavra}</div>
        </div>
      </AbsoluteFill>
      {cut && <div style={{ position: 'absolute', left: '50%', bottom: -H * 0.03, height: H * (V ? 0.58 : 0.92), aspectRatio: cut.w && cut.h ? `${cut.w}/${cut.h}` : '0.62', transform: `translateX(calc(-50% + ${drift * 2}px)) translateY(${(1 - rise) * 90}px)`, filter: 'drop-shadow(0 20px 40px rgba(0,0,0,.8))' }}><Img src={cut.src} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /></div>}
      <LuzCinema de={girar ? 'cima' : 'esquerda'} luz={color(cor, C.yellow)} forca={0.7} />
    </AbsoluteFill>
  );
};

export const SCENES_MOTION_DESIGN: Record<string, React.FC<any>> = { paginaDeitada: PaginaDeitada, palavraProfunda: PalavraProfunda };
