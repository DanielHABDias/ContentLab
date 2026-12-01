import React from 'react';
import { AbsoluteFill, interpolate, random, useCurrentFrame } from 'remotion';
import { C, LuzCinema, TextoBrilho, anticipate, ease, pop, slide } from './fx';
import { Background, Base, Bg, Img, Media, clamp, color, fit, useAsset, useStage } from './stage';

/**
 * Ranking (contagem regressiva de top N): os itens ficam numa fila de painéis de HQ em 2.5D e a câmera viaja de um para o
 * outro, do último colocado até o primeiro. Abre num plano geral com o título em neon; em cada posição o painel em foco cresce
 * à frente, o número da posição acende GIGANTE atrás dele (contorno de tinta e meio-tom), o nome e o valor estouram embaixo e
 * os outros recuam no escuro. O nº 1 chega com antecipação, clarão, raios de luz e tremor. Itens: mídia da obra ou PNG.
 */
export type ItemRanking = { midia?: string; nome: string; valor?: string; cor?: string };
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Passos do ranking: abertura (geral) e uma parada por item, do último para o primeiro; o nº 1 ganha mais tempo. */
export const passosRanking = (n: number, len: number, titulo?: string) => {
  const pesos = [titulo ? 0.9 : 0.5, ...Array.from({ length: n }, (_, k) => (k === n - 1 ? 1.6 : 1))];
  const total = pesos.reduce((a, b) => a + b, 0); let acc = 0;
  return pesos.map((w, k) => { const start = Math.round((len * acc) / total); acc += w; return { foco: k === 0 ? -1 : n - k, start, end: Math.round((len * acc) / total) }; });
};

const Cartao: React.FC<{ item: ItemRanking; w: number; h: number; luz: string; len: number; seed: number }> = ({ item, w, h, luz, len, seed }) => {
  const asset = useAsset(item.midia);
  const png = asset && asset.kind === 'image' && /png/i.test(asset.src);
  return (
    <div style={{ position: 'relative', width: w, height: h, background: png ? `radial-gradient(circle at 50% 35%, ${luz}, ${C.ink} 75%)` : C.ink, border: `${Math.max(6, w * 0.022).toFixed(1)}px solid ${C.ink}`, outline: `${Math.max(3, w * 0.008).toFixed(1)}px solid ${luz}`, boxShadow: `${(w * 0.04).toFixed(1)}px ${(w * 0.04).toFixed(1)}px 0 ${C.ink}, 0 ${(h * 0.08).toFixed(1)}px ${(h * 0.12).toFixed(1)}px rgba(0,0,0,.6)`, overflow: 'hidden', transform: `rotate(${((random(`rk${seed}`) - 0.5) * 4).toFixed(2)}deg)` }}>
      {asset ? (png ? <Img src={asset.src} style={{ position: 'absolute', inset: '6% 6% 0', width: '88%', height: '94%', objectFit: 'contain', objectPosition: '50% 100%' }} /> : <Media asset={asset} len={len} motion="fixo" />) : <AbsoluteFill style={{ backgroundImage: `radial-gradient(${luz}55 30%, transparent 34%)`, backgroundSize: `${(w / 12).toFixed(0)}px ${(w / 12).toFixed(0)}px` }} />}
      <AbsoluteFill style={{ background: 'linear-gradient(135deg, rgba(255,255,255,.16), transparent 40%, rgba(0,0,0,.35))' }} />
    </div>
  );
};

export const Ranking: React.FC<Base & { itens: ItemRanking[]; titulo?: string; fundo?: Bg; tom?: string; luz?: string }> = ({ len, itens = [], titulo, fundo = 'gradiente', tom = '#2a0a3a', luz }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const lista = itens.slice(0, 10); const n = Math.max(1, lista.length);
  const passos = passosRanking(n, len, titulo);
  let k = 0; passos.forEach((p, i) => { if (f >= p.start) k = i; });
  const p = passos[k]; const prev = passos[Math.max(0, k - 1)];
  const u = lim((f - p.start) / Math.max(1, p.end - p.start), 0, 1);
  const cw = V ? W * 0.56 : W * 0.22; const ch = cw * 1.25; const gapX = cw * (V ? 1.3 : 1.6);
  // Mundo: o item i (0 = nº 1) fica em x = (n − 1 − i) · gap; a câmera anda do último colocado (esquerda) até o primeiro (direita).
  const xDo = (i: number) => (n - 1 - i) * gapX;
  const camX = (foco: number) => (foco < 0 ? xDo(0) / 2 + xDo(n - 1) / 2 : xDo(foco));
  const zDo = (foco: number) => (foco < 0 ? Math.min(1, (W * 0.9) / Math.max(1, xDo(0) + cw)) : 1);
  const t = k > 0 ? slide(f, p.start, 20) : 1; const tA = k > 0 ? anticipate(f, p.start, 22) : 1;
  const cx = lerp(camX(prev.foco), camX(p.foco), lim(tA, -0.1, 1.08));
  const primeiro = p.foco === 0;
  const zBase = lerp(zDo(prev.foco), zDo(p.foco), lim(t, 0, 1.06));
  const push = 1 + interpolate(u, [0, 1], [0, primeiro ? 0.12 : 0.05], { ...clamp, easing: ease });
  const soco = primeiro ? interpolate(f - p.start, [8, 12, 20], [0, 0.06, 0], clamp) : 0;
  const z = zBase * push + soco;
  const tremor = primeiro && f - p.start > 8 && f - p.start < 22 ? (random(`rk-s${f}`) - 0.5) * 18 : 0;
  const luzDe = (i: number) => color(lista[i]?.cor || luz, i === 0 ? C.yellow : [C.blue, C.red, '#3ddc84', '#7B5CFF'][i % 4]);
  const focoLuz = p.foco >= 0 ? luzDe(p.foco) : color(luz, C.yellow);
  const chao = H * (V ? 0.48 : 0.47);
  const mundo = (d: number): React.CSSProperties => ({ transformOrigin: `50% ${(chao / H) * 100}%`, transform: `translateX(${tremor}px) scale(${(1 + (z - 1) * d).toFixed(4)}) translateX(${(-(cx * d)).toFixed(1)}px)` });
  const raios = primeiro ? interpolate(f - p.start, [6, 20], [0, 1], clamp) : 0;
  const tamNum = H * (V ? 0.2 : 0.62);
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: C.ink }}>
      <AbsoluteFill style={{ transform: `translateX(${(-cx * 0.08).toFixed(1)}px) scale(1.2)` }}><Background kind={fundo} tint={tom} /></AbsoluteFill>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 50% 60% at 50% ${(chao / H) * 100 - 10}%, ${focoLuz}55, transparent 70%)` }} />
      {raios > 0 && <AbsoluteFill style={{ background: `conic-gradient(from 0deg at 50% ${(chao / H) * 100 - 15}%, ${Array.from({ length: 16 }, (_, i) => `${i % 2 ? 'transparent' : `${focoLuz}33`} ${i * 22.5}deg ${(i + 1) * 22.5}deg`).join(', ')})`, opacity: raios, transform: `rotate(${(f * 0.4).toFixed(1)}deg) scale(2)`, mixBlendMode: 'screen' }} />}
      {/* Painéis (plano da ação). */}
      <AbsoluteFill style={mundo(1)}>
        {/* Número gigante da posição: só o do foco acende, logo atrás do painel dele e à frente dos vizinhos. */}
        {lista.map((_, i) => { const on = p.foco === i; const k2 = on ? pop(f, p.start + 6, 14) : 0; return (
          <div key={`n${i}`} style={{ position: 'absolute', ...(V ? { left: W / 2 + xDo(i) - cw / 2, width: cw, top: chao - ch * 0.5 - tamNum * 0.92 } : { left: W / 2 + xDo(i) - cw * 1.22, width: cw, top: chao - tamNum * 0.5 }), textAlign: 'center', opacity: on ? 1 : 0.1, transform: `scale(${on ? 0.6 + 0.4 * k2 : 0.8})`, zIndex: on ? 2 : 0 }}>
            <TextoBrilho size={tamNum} luz={luzDe(i)} brilho={on ? 1.2 : 0.2} piscar={on}>{`${i + 1}`}</TextoBrilho>
          </div>
        ); })}
        {lista.map((item, i) => { const on = p.foco === i || p.foco < 0; const foco = p.foco === i; const e = foco ? lim(tA, 0, 1.1) : 0; const s = foco ? 1 + 0.12 * e : p.foco < 0 ? 0.92 : 0.78; return (
          <div key={i} data-ranking-item={i + 1} style={{ position: 'absolute', left: W / 2 + xDo(i) - cw / 2, top: chao - ch * 0.5, transform: `translateY(${(foco ? -ch * 0.06 * e : p.foco < 0 ? 0 : ch * 0.06).toFixed(1)}px) scale(${s.toFixed(3)})`, filter: on ? undefined : 'brightness(.35) blur(3px)', zIndex: foco ? 3 : 1 }}>
            <Cartao item={item} w={cw} h={ch} luz={luzDe(i)} len={len} seed={i} />
          </div>
        ); })}
      </AbsoluteFill>
      {p.foco >= 0 && (() => { const item = lista[p.foco]; const k3 = pop(f, p.start + 10, 12); return (
        <div style={{ position: 'absolute', left: W * 0.06, right: W * 0.06, top: chao + ch * 0.5 * 1.18 + H * 0.02, textAlign: 'center', transform: `scale(${k3.toFixed(3)})` }}>
          <TextoBrilho size={fit(item.nome, W * 0.8, V ? 120 : 110, 1)} luz={focoLuz} brilho={1}>{item.nome}</TextoBrilho>
          {item.valor && <div style={{ marginTop: 8 }}><TextoBrilho size={V ? 60 : 54} luz={focoLuz} brilho={0.6} piscar={false} nucleo="cor">{item.valor}</TextoBrilho></div>}
        </div>
      ); })()}
      {titulo && p.foco < 0 && <div style={{ position: 'absolute', left: W * 0.05, right: W * 0.05, top: H * (V ? 0.12 : 0.08), textAlign: 'center', transform: `scale(${pop(f, 6, 14).toFixed(3)})`, opacity: 1 - interpolate(f, [p.end - 8, p.end], [0, 1], clamp) }}><TextoBrilho size={fit(titulo, W * 0.86, V ? 150 : 170, 2)} luz={color(luz, C.yellow)} brilho={1.1}>{titulo}</TextoBrilho></div>}
      <LuzCinema de="cima" luz={focoLuz} forca={0.7} flashes={passos.slice(1).map(q => q.start)} />
      {primeiro && <AbsoluteFill style={{ background: '#fff', opacity: interpolate(f - p.start, [8, 10, 18], [0, 0.7, 0], clamp), pointerEvents: 'none' }} />}
    </AbsoluteFill>
  );
};

export const SCENES_RANKING: Record<string, React.FC<any>> = { ranking: Ranking };
