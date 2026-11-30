import React from 'react';
import { AbsoluteFill, Img, interpolate, random, useCurrentFrame } from 'remotion';
import { ANTON, C, Punch, ease, pop, shake } from './fx';
import { Background, Base, Bg, Media, clamp, color, fit, useAsset, useStage } from './stage';

/** Cenas de motion design de composição própria: o fundo, a câmera e a tipografia contam a ideia, sem painel de HQ. */

const WIPE_KINDS: Bg[] = ['estrelas', 'explosao', 'meio-tom', 'halftone', 'escuro'];
const WIPE_TONS = ['amarelo', 'vermelho', 'azul', 'amarelo', 'vermelho'];

/**
 * Título mutante: cada palavra entra gigante e FICA na tela, empilhada; a cada palavra o fundo muda de cor ou de estilo
 * com uma cortina circular que nasce na palavra nova. Gancho e viradas de tese.
 */
export const TituloMutante: React.FC<Base & { palavras: string[]; fundos?: Bg[]; tons?: string[]; cores?: string[] }> = ({ len, palavras, fundos, tons, cores = [] }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const list = palavras.slice(0, 5); const n = Math.max(1, list.length); const step = Math.max(8, Math.floor((len - 6) / n));
  const k = Math.min(n - 1, Math.floor(f / step)); const local = f - k * step;
  const kinds = (fundos?.length ? fundos : WIPE_KINDS); const tints = (tons?.length ? tons : WIPE_TONS);
  const bg = (i: number) => <Background kind={kinds[i % kinds.length]} tint={tints[i % tints.length]} />;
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
          return <div key={i} style={{ transform: `scale(${i === k ? s : 1})`, height: lineH, display: 'flex', alignItems: 'center' }}><Punch size={size} color={color(cores[i], i === n - 1 ? C.yellow : C.white)} split={5} style={{ background: C.ink, padding: '4px 26px' }}>{word}</Punch></div>;
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/**
 * Página deitada: a mídia (página web, documento, captura) fica estendida no chão do ambiente, em perspectiva; a câmera
 * desliza por ela, ergue e termina diante de uma palavra gigante ao fundo. Serve para “olha o que está escrito aqui”.
 */
export const PaginaDeitada: React.FC<Base & { midia: string; rotulo?: string; palavra?: string; inicio?: number; fundo?: Bg; tom?: string }> = ({ len, midia, rotulo, palavra, inicio, fundo = 'escuro', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const asset = useAsset(midia);
  const fly = Math.max(24, len - (palavra ? 26 : 6));
  const glide = interpolate(f, [0, fly], [0, 1], { ...clamp, easing: (t: number) => 0.25 * t + 0.75 * ease(t) });
  const pw = V ? W * 0.9 : W * 0.56; const ph = asset?.w && asset?.h ? pw * (asset.h / asset.w) : pw * 1.4;
  const tilt = interpolate(glide, [0, 1], [78, 62]);
  const lift = interpolate(f, [fly - 6, len], [0, 1], { ...clamp, easing: ease });
  const word = palavra ? pop(f, fly, 9) : 0;
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 38%, rgba(255,255,255,.14), transparent 55%), linear-gradient(to bottom, rgba(0,0,0,.65), transparent 40%)' }} />
      <AbsoluteFill style={{ perspective: 900, perspectiveOrigin: '50% 30%' }}>
        <div style={{ position: 'absolute', left: W / 2 - pw / 2, top: H * 0.42, width: pw, height: ph, transformOrigin: '50% 0%', transformStyle: 'preserve-3d', transform: `translateY(${interpolate(glide, [0, 1], [H * 0.25, -ph * 0.55])}px) translateZ(${interpolate(glide, [0, 1], [-250, 60]) - lift * 1600}px) rotateX(${tilt}deg) rotateZ(${interpolate(glide, [0, 1], [-4, 3])}deg)` }}>
          <div style={{ position: 'absolute', inset: 0, border: `${pw / 110}px solid ${C.ink}`, background: '#fff', opacity: 1 - lift * 0.7, boxShadow: `0 ${pw / 14}px ${pw / 7}px rgba(0,0,0,.75), 0 0 0 ${pw / 90}px rgba(255,255,255,.15)`, overflow: 'hidden' }}>
            {asset ? <Media asset={asset} len={len} motion="fixo" inicio={inicio} /> : <div style={{ padding: pw * 0.06, fontFamily: ANTON, fontSize: pw / 14, color: C.ink, textTransform: 'uppercase' }}>{rotulo || 'PÁGINA'}</div>}
            <AbsoluteFill style={{ background: 'linear-gradient(115deg, rgba(255,255,255,.28), transparent 35%, rgba(0,0,0,.25))' }} />
          </div>
        </div>
      </AbsoluteFill>
      {rotulo && <div style={{ position: 'absolute', left: 0, top: V ? H * 0.08 : 60, background: C.yellow, borderRight: `7px solid ${C.ink}`, borderBottom: `7px solid ${C.ink}`, padding: '8px 24px', fontFamily: ANTON, fontSize: V ? 56 : 52, color: C.ink, transform: `translateX(${(1 - Math.min(1, f / 8)) * -420}px)` }}>{rotulo}</div>}
      {palavra && f >= fly && <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', display: 'flex', transform: `scale(${word})` }}><Punch size={fit(palavra, W - 140, V ? 280 : 340, 2)} color={C.yellow} split={6}>{palavra}</Punch></AbsoluteFill>}
    </AbsoluteFill>
  );
};

/**
 * Palavra em profundidade: obra escurecida ao fundo, a palavra gigante com extrusão (camadas de sombra) girando devagar
 * no espaço e, opcionalmente, um recorte PNG à frente dela. Variação da palavra recortada, com câmera orbitando.
 */
export const PalavraProfunda: React.FC<Base & { palavra: string; midia?: string; recorte?: string; inicio?: number; fundo?: Bg; tom?: string; cor?: string }> = ({ len, palavra, midia, recorte, inicio, fundo = 'escuro', tom, cor }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const asset = useAsset(midia); const cut = useAsset(recorte);
  const size = fit(palavra, W - 120, V ? 300 : 420, 2);
  const orbit = Math.sin(f / 36) * 11; const rise = interpolate(f, [0, 12], [0.4, 1], { ...clamp, easing: ease });
  const layers = Array.from({ length: 14 }, (_, i) => i);
  const fill = color(cor, C.yellow);
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      {asset && <AbsoluteFill style={{ opacity: 0.55, filter: 'brightness(.45) saturate(.9) blur(1.5px)' }}><Media asset={asset} len={len} motion="entrar" inicio={inicio} /></AbsoluteFill>}
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 55%, transparent 30%, rgba(0,0,0,.7))' }} />
      <AbsoluteFill style={{ perspective: 1100, justifyContent: 'center', alignItems: 'center', display: 'flex' }}>
        <div style={{ position: 'relative', transformStyle: 'preserve-3d', transform: `scale(${rise}) rotateY(${orbit}deg) rotateX(${-4 + Math.cos(f / 44) * 3}deg)` }}>
          {layers.map(i => <div key={i} style={{ position: 'absolute', inset: 0, display: 'flex', justifyContent: 'center', alignItems: 'center', transform: `translateZ(${-i * 9}px)`, opacity: 1 }}><div style={{ fontFamily: ANTON, fontSize: size, lineHeight: 1, textTransform: 'uppercase', color: C.ink, whiteSpace: 'nowrap' }}>{palavra}</div></div>)}
          <div style={{ fontFamily: ANTON, fontSize: size, lineHeight: 1, textTransform: 'uppercase', color: fill, whiteSpace: 'nowrap', textShadow: `0 ${size * 0.03}px 0 rgba(0,0,0,.35)` }}>{palavra}</div>
        </div>
      </AbsoluteFill>
      {cut && <div style={{ position: 'absolute', left: '50%', bottom: -H * 0.03, height: H * (V ? 0.58 : 0.92), aspectRatio: cut.w && cut.h ? `${cut.w}/${cut.h}` : '0.62', transform: `translateX(-50%) translateY(${(1 - rise) * 90}px)`, filter: 'drop-shadow(0 20px 40px rgba(0,0,0,.8))' }}><Img src={cut.src} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /></div>}
    </AbsoluteFill>
  );
};

/**
 * Grade crescente: um item aparece sozinho, troca de símbolo, e a grade se multiplica até virar padrão de fundo.
 * Passa de um detalhe para um sistema (referência dos Reels de identidade visual).
 */
export const GradeCrescente: React.FC<Base & { icone?: string; trocas?: string[]; palavra?: string; fundo?: Bg; tom?: string }> = ({ len, trocas = ['★', '⚡', '●', '▲'], palavra, fundo = 'halftone', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const swapEnd = len * 0.38; const growEnd = len * 0.78;
  const symbol = trocas[Math.min(trocas.length - 1, Math.floor((f / swapEnd) * trocas.length))] || '★';
  const t = interpolate(f, [swapEnd, growEnd], [0, 1], { ...clamp, easing: ease });
  const cols = Math.round(interpolate(t, [0, 1], [1, V ? 5 : 9])); const rows = Math.max(1, Math.round(cols * H / W));
  const cell = Math.min(W / cols, H / rows) ;
  const tints = [C.yellow, C.red, C.blue];
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', display: 'flex' }}>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, ${cell}px)`, gridAutoRows: `${cell}px` }}>
          {Array.from({ length: cols * rows }, (_, i) => <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: ANTON, fontSize: cell * 0.55, color: tints[(i + Math.floor(f / 6)) % 3], transform: `scale(${pop(f, swapEnd + (random(`g${i}`) * 0.3) * (growEnd - swapEnd), 8)}) rotate(${(random(`r${i}`) - 0.5) * 14}deg)`, opacity: cols === 1 ? 1 : 0.9, textShadow: `4px 4px 0 ${C.ink}` }}>{symbol}</div>)}
        </div>
      </AbsoluteFill>
      {palavra && f >= growEnd && <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', display: 'flex', transform: `scale(${pop(f, growEnd, 8)})` }}><Punch size={fit(palavra, W - 140, V ? 240 : 300, 2)} color="#fff" split={6} style={{ background: C.ink, padding: '6px 30px' }}>{palavra}</Punch></AbsoluteFill>}
    </AbsoluteFill>
  );
};

export const SCENES_MOTION_DESIGN: Record<string, React.FC<any>> = { tituloMutante: TituloMutante, paginaDeitada: PaginaDeitada, palavraProfunda: PalavraProfunda, gradeCrescente: GradeCrescente };
