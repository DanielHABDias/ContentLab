import React from 'react';
import { AbsoluteFill, Img, interpolate, random, useCurrentFrame } from 'remotion';
import { ANTON, C, Punch, anticipate, ease, pop, shake } from './fx';
import { Background, Base, Bg, Media, clamp, color, fit, useAsset, useStage } from './stage';

/** Cenas de motion design de composição própria: o fundo, a câmera e a tipografia contam a ideia, sem painel de HQ. */

const WIPE_TONS = ['amarelo', 'vermelho', 'azul', 'amarelo', 'vermelho'];

/**
 * Título mutante: cada palavra entra gigante e FICA na tela, empilhada; a cada palavra o fundo muda de cor ou de estilo
 * com uma cortina circular que nasce na palavra nova. Gancho e viradas de tese.
 */
export const TituloMutante: React.FC<Base & { palavras: string[]; fundo?: Bg; tons?: string[]; cores?: string[] }> = ({ len, palavras, fundo = 'meio-tom', tons, cores = [] }) => {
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
 * Página deitada: a mídia (página web, documento, captura) fica estendida no chão do ambiente, em perspectiva; a câmera
 * desliza por ela, ergue e termina diante de uma palavra gigante ao fundo. Serve para “olha o que está escrito aqui”.
 */
export const PaginaDeitada: React.FC<Base & { midia: string; rotulo?: string; palavra?: string; inicio?: number; fundo?: Bg; tom?: string }> = ({ len, midia, rotulo, palavra, inicio, fundo = 'escuro', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const asset = useAsset(midia);
  const fly = Math.max(24, len - (palavra ? 28 : 6));
  // A câmera só acompanha a página de cima para baixo, com uma inclinação leve (2.5D, sem voo 3D).
  const pan = interpolate(f, [4, fly], [0, 1], { ...clamp, easing: (t: number) => 0.3 * t + 0.7 * ease(t) });
  const pw = V ? W * 0.86 : W * 0.6; const ph = asset?.w && asset?.h ? pw * (asset.h / asset.w) : pw * 1.5;
  const travel = Math.max(0, ph - H * 0.72);
  const enter = anticipate(f, 0, 14);
  const dim = interpolate(f, [fly - 4, fly + 8], [0, 1], { ...clamp, easing: ease });
  const word = palavra ? pop(f, fly, 10) : 0;
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 30%, rgba(255,255,255,.12), transparent 60%), linear-gradient(to bottom, rgba(0,0,0,.5), transparent 35%)' }} />
      <AbsoluteFill style={{ perspective: 1800, perspectiveOrigin: '50% 20%', filter: `blur(${dim * 6}px) brightness(${1 - dim * 0.5})` }}>
        <div style={{ position: 'absolute', left: W / 2 - pw / 2, top: H * 0.14, width: pw, height: ph, transformOrigin: '50% 0%', transform: `translateY(${(1 - enter) * 300 - pan * travel}px) rotateX(${14 - pan * 6}deg) rotateZ(${-1.6 + pan * 2.2}deg)` }}>
          <div style={{ position: 'absolute', inset: 0, border: `${pw / 130}px solid ${C.ink}`, background: '#fff', boxShadow: `0 ${pw / 20}px ${pw / 9}px rgba(0,0,0,.7)`, overflow: 'hidden' }}>
            {asset ? <Media asset={asset} len={len} motion="fixo" inicio={inicio} /> : <div style={{ padding: pw * 0.06, fontFamily: ANTON, fontSize: pw / 14, color: C.ink, textTransform: 'uppercase' }}>{rotulo || 'PÁGINA'}</div>}
            <AbsoluteFill style={{ background: 'linear-gradient(115deg, rgba(255,255,255,.22), transparent 35%, rgba(0,0,0,.18))' }} />
          </div>
        </div>
      </AbsoluteFill>
      {rotulo && <div style={{ position: 'absolute', left: 0, top: V ? H * 0.06 : 50, background: C.yellow, borderRight: `7px solid ${C.ink}`, borderBottom: `7px solid ${C.ink}`, padding: '8px 24px', fontFamily: ANTON, fontSize: V ? 56 : 52, color: C.ink, transform: `translateX(${(1 - anticipate(f, 3, 12)) * -420}px)` }}>{rotulo}</div>}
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
      {cut && <div style={{ position: 'absolute', left: '50%', bottom: -H * 0.03, height: H * (V ? 0.58 : 0.92), aspectRatio: cut.w && cut.h ? `${cut.w}/${cut.h}` : '0.62', transform: `translateX(-50%) translateY(${(1 - rise) * 90}px)`, filter: 'drop-shadow(0 20px 40px rgba(0,0,0,.8))' }}><Img src={cut.src} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /></div>}
    </AbsoluteFill>
  );
};

/**
 * Grade crescente: um item aparece sozinho, troca de símbolo, e a grade se multiplica até virar padrão de fundo.
 * Passa de um detalhe para um sistema (referência dos Reels de identidade visual).
 */
export const GradeCrescente: React.FC<Base & { trocas?: string[]; palavra?: string; fundo?: Bg; tom?: string }> = ({ len, trocas = ['★', '⚡', '●', '▲'], palavra, fundo = 'meio-tom', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  // O item único dura só ~0,4 s; a grade já começa a se multiplicar em ondas a partir do centro.
  const growAt = Math.min(12, len * 0.12); const wordAt = len * 0.62;
  const cols = V ? 5 : 8; const rows = Math.max(3, Math.round(cols * H / W));
  const cell = Math.min(W / cols, H / rows);
  const tints = [C.yellow, C.red, C.blue, '#fff'];
  const mid = (cols - 1) / 2; const midR = (rows - 1) / 2;
  const symbol = (i: number) => trocas[(i + Math.floor(f / 5)) % trocas.length] || '★';
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', display: 'flex' }}>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, ${cell}px)`, gridAutoRows: `${cell}px` }}>
          {Array.from({ length: cols * rows }, (_, i) => {
            const c = i % cols; const r = Math.floor(i / cols); const dist = Math.hypot(c - mid, (r - midR) * (W / H));
            const at = growAt + dist * 3.2;
            const mine = i === Math.floor(rows / 2) * cols + Math.floor(cols / 2);
            const s = mine ? Math.max(pop(f, 0, 9), 0) : pop(f, at, 10);
            return <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', transform: `scale(${s})` }}>
              <div style={{ width: cell * 0.78, height: cell * 0.78, borderRadius: '50%', background: tints[(c + r) % tints.length], border: `${cell / 18}px solid ${C.ink}`, boxShadow: `${cell / 18}px ${cell / 18}px 0 ${C.ink}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: ANTON, fontSize: cell * 0.42, color: C.ink }}>{symbol(i)}</div>
            </div>;
          })}
        </div>
      </AbsoluteFill>
      {palavra && f >= wordAt && <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', display: 'flex', background: 'radial-gradient(ellipse at center, rgba(0,0,0,.55), transparent 70%)', transform: `scale(${pop(f, wordAt, 10)})` }}><Punch size={fit(palavra, W - 140, V ? 240 : 300, 2)} color="#fff" split={6}>{palavra}</Punch></AbsoluteFill>}
    </AbsoluteFill>
  );
};

export const SCENES_MOTION_DESIGN: Record<string, React.FC<any>> = { tituloMutante: TituloMutante, paginaDeitada: PaginaDeitada, palavraProfunda: PalavraProfunda, gradeCrescente: GradeCrescente };
