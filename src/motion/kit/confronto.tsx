import React from 'react';
import { AbsoluteFill, interpolate, random, useCurrentFrame } from 'remotion';
import { Img } from './stage';
import { C, TextoBrilho, VinhetaCinema, anticipate, ease, pop } from './fx';
import { Faixas } from './cinema';
import { Background, Base, Bg, Media, clamp, color, fit, useAsset, useStage } from './stage';
import { rimLight } from './personagens-png';
import { useRastro } from './movimento';

/**
 * Confronto (campo e contracampo de cinema): dois personagens em PNG frente a frente. Abre num plano dos dois com a luz
 * dividida (uma cor de cada lado) e as faixas de cinema; depois cada fala vira um plano sobre o ombro: quem fala fica nítido,
 * em plano médio, e quem ouve vira um ombro escuro e desfocado na borda do quadro. A troca de plano é um chicote (whip pan)
 * com antecipação e desfoque de movimento; as palavras da fala acendem uma a uma em neon junto da cabeça. Fecha no plano dos dois.
 */
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export type Oponente = { midia?: string; nome?: string; cor?: string; virar?: boolean };
export type FalaConfronto = { de: 0 | 1 | 'a' | 'b'; texto: string; duracao?: number };
type Plano = { tipo: 'dois' | 'fala'; quem: number; texto?: string; start: number; end: number };

/** Divide o beat em planos: abertura com os dois, um plano por fala (pesos por `duracao`) e o fechamento com os dois. */
export const planosConfronto = (falas: FalaConfronto[] | undefined, len: number, titulo?: string, fechamento?: string): Plano[] => {
  const lista = (falas?.length ? falas : []).slice(0, 8);
  const pesos = [0.7, ...lista.map(f => lim(Number(f.duracao) || 1, 0.3, 4)), fechamento ? 0.8 : 0.45];
  const total = pesos.reduce((a, b) => a + b, 0); let acc = 0;
  const marca = (w: number) => { const s = Math.round((len * acc) / total); acc += w; return [s, Math.round((len * acc) / total)]; };
  const out: Plano[] = [];
  let [s, e] = marca(pesos[0]); out.push({ tipo: 'dois', quem: -1, texto: titulo, start: s, end: e });
  lista.forEach((fala, i) => { [s, e] = marca(pesos[i + 1]); out.push({ tipo: 'fala', quem: fala.de === 1 || fala.de === 'b' ? 1 : 0, texto: fala.texto, start: s, end: e }); });
  [s, e] = marca(pesos[pesos.length - 1]); out.push({ tipo: 'dois', quem: -1, texto: fechamento, start: s, end: e });
  return out;
};

const Corpo: React.FC<{ op: Oponente; lado: number; h: number; x: number; chao: number; luz: string; foco: number; escuro?: boolean; f: number }> = ({ op, lado, h, x, chao, luz, foco, escuro, f }) => {
  const png = useAsset(op.midia);
  const ratio = png?.w && png?.h ? png.w / png.h : 0.6; const w = h * ratio;
  const virar = lado === 1 && op.virar !== false;
  const respira = 1 + Math.sin(f / 15 + lado * 2) * 0.01;
  const filtro = escuro ? `brightness(.1) saturate(.3) blur(${(h * 0.008).toFixed(1)}px) drop-shadow(0 0 ${(h * 0.012).toFixed(1)}px ${luz}) drop-shadow(0 0 ${(h * 0.03).toFixed(1)}px ${luz}88)` : `${rimLight(luz, h)} brightness(${(0.55 + 0.45 * foco).toFixed(2)}) blur(${((1 - foco) * 3).toFixed(1)}px)`;
  return (
    <div data-oponente={lado} data-escuro={escuro ? '1' : undefined} style={{ position: 'absolute', left: x - w / 2, top: chao - h, width: w, height: h, transformOrigin: '50% 100%', transform: `${virar ? 'scaleX(-1) ' : ''}scaleY(${respira.toFixed(4)})`, filter: filtro }}>
      {png ? <Img src={png.src} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%' }} /> : <div style={{ width: '100%', height: '100%', borderRadius: '45% 45% 18% 18%', background: `linear-gradient(to top, ${C.ink}, ${luz})` }} />}
    </div>
  );
};

export const Confronto: React.FC<Base & { a: Oponente; b: Oponente; falas?: FalaConfronto[]; titulo?: string; fechamento?: string; midia?: string; inicio?: number; fundo?: Bg; tom?: string }> = ({ len, a, b, falas, titulo, fechamento, midia, inicio, fundo = 'gradiente', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const ops = [a || {}, b || {}];
  const luzes = ops.map((o, i) => color(o.cor, i ? C.red : C.blue));
  const bg = useAsset(midia);
  const planos = planosConfronto(falas, len, titulo, fechamento);
  let k = 0; planos.forEach((p, i) => { if (f >= p.start) k = i; });
  const p = planos[k]; const u = lim((f - p.start) / Math.max(1, p.end - p.start), 0, 1);
  // Chicote entre planos: a cena anterior "sai" no sentido do corte e a nova entra com desfoque de movimento e um leve estouro.
  const dir = p.tipo === 'fala' ? (p.quem ? 1 : -1) : (planos[k - 1]?.quem === 1 ? -1 : 1);
  const chicote = k > 0 ? anticipate(f, p.start, 12) : 1;
  const desliza = (1 - lim(chicote, 0, 1.08)) * dir * W * 0.5;
  // Rastro direcional do chicote: borrão só no eixo do movimento, proporcional à velocidade do deslize.
  const deslizeEm = (q: number) => (1 - lim(k > 0 ? anticipate(q, p.start, 12) : 1, 0, 1.08)) * dir * W * 0.5;
  const rastro = useRastro(desliza - deslizeEm(f - 1), 0, 0.45, 80);
  const push = 1 + 0.07 * interpolate(u, [0, 1], [0, 1], { ...clamp, easing: ease });
  const intro = interpolate(f, [0, 24], [1.14, 1], { ...clamp, easing: ease });
  // Geometria dos planos.
  const dois = p.tipo === 'dois';
  const hDois = H * (V ? 0.5 : 0.82); const chaoDois = H * (V ? 0.8 : 0.98);
  const xDois = [W * (V ? 0.3 : 0.3), W * (V ? 0.7 : 0.7)];
  const fala = p.quem;
  const hFala = H * (V ? 0.8 : 1.3); const chaoFala = H * (V ? 1.1 : 1.4);
  const xFala = fala === 1 ? W * (V ? 0.6 : 0.64) : W * (V ? 0.4 : 0.36);
  const hOmbro = H * (V ? 1.0 : 1.55); const xOmbro = fala === 1 ? W * (V ? 0.02 : 0.06) : W * (V ? 0.98 : 0.94);
  // Texto: palavras acendem uma a uma; ao lado da cabeça no plano de fala, em cima no plano dos dois.
  const palavras = (p.texto || '').split(/\s+/).filter(Boolean);
  const visiveis = dois ? palavras.length : Math.min(palavras.length, Math.floor(interpolate(u, [0.08, 0.7], [1, palavras.length + 0.999], clamp)));
  const luzTexto = dois ? C.yellow : luzes[fala];
  const textoW = dois ? W * (V ? 0.86 : 0.8) : W * (V ? 0.8 : 0.4);
  const size = palavras.length ? fit(p.texto || '', textoW, dois ? (V ? 170 : 190) : (V ? 120 : 130), dois && !V ? 1 : dois ? 2 : 4) : 0;
  const textoX = dois ? W / 2 : V ? W / 2 : fala === 1 ? W * 0.27 : W * 0.73;
  const textoY = dois ? H * (V ? 0.22 : 0.25) : V ? H * 0.16 : H * 0.4;
  const aparece = pop(f, p.start + (k ? 8 : 12), 12);
  const faixas = interpolate(f, [4, 18], [0, 1], clamp) * (dois ? 1 : 0.75);
  const focoX = dois ? 50 : (xFala / W) * 100;
  const textoNode = palavras.length > 0 && (
        <div data-fala-confronto style={{ position: 'absolute', left: lim(textoX - textoW / 2, W * 0.04, W * 0.96 - textoW), top: textoY - size * 0.55, width: textoW, textAlign: dois || V ? 'center' : fala === 1 ? 'left' : 'right', transform: `scale(${aparece.toFixed(3)}) translateX(${(desliza * 0.4).toFixed(1)}px)`, opacity: lim(aparece * 1.5, 0, 1) * (1 - interpolate(f, [p.end - 5, p.end], [0, 1], clamp)) }}>
          <TextoBrilho size={size} luz={luzTexto} brilho={1}>{palavras.slice(0, visiveis).join(' ')}</TextoBrilho>
          {!dois && ops[fala].nome && <div style={{ marginTop: size * 0.18 }}><TextoBrilho size={Math.max(30, size * 0.36)} luz={luzTexto} brilho={0.6} piscar={false} nucleo="cor">{ops[fala].nome}</TextoBrilho></div>}
        </div>
      );
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: C.ink }}>
      <AbsoluteFill data-plano={dois ? 'dois' : `fala-${fala}`} style={{ transform: `translateX(${desliza.toFixed(1)}px) scale(${(push * intro).toFixed(4)})`, transformOrigin: `${focoX}% 40%`, filter: rastro.filtro }}>
        {rastro.defs}
        <AbsoluteFill style={{ transform: `translateX(${(dois ? 0 : (fala ? -1 : 1) * W * 0.06).toFixed(1)}px) scale(1.2)` }}>
          <Background kind={fundo} tint={tom} />
          {bg && <AbsoluteFill style={{ filter: 'blur(16px) brightness(.4) saturate(1.1)' }}><Media asset={bg} len={len} motion="entrar" inicio={inicio} /></AbsoluteFill>}
          <AbsoluteFill style={{ background: dois ? `linear-gradient(90deg, ${luzes[0]}66 0%, transparent 45%, transparent 55%, ${luzes[1]}66 100%)` : `radial-gradient(ellipse 60% 80% at ${focoX}% 45%, ${luzes[fala]}55, transparent 70%)`, mixBlendMode: 'screen' }} />
        </AbsoluteFill>
        {dois
          ? [0, 1].map(i => <Corpo key={i} op={ops[i]} lado={i} h={hDois} x={xDois[i] + (i ? 1 : -1) * W * 0.03 * (1 - u)} chao={chaoDois} luz={luzes[i]} foco={1} f={f} />)
          : <>
            <Corpo op={ops[fala]} lado={fala} h={hFala} x={xFala + Math.sin(f / 40) * 6} chao={chaoFala} luz={luzes[fala]} foco={1} f={f} />
            <Corpo op={ops[1 - fala]} lado={1 - fala} h={hOmbro} x={xOmbro} chao={H * (V ? 1.22 : 1.78)} luz={luzes[1 - fala]} foco={0} escuro f={f} />
          </>}
        {dois && textoNode}
        {dois && <div style={{ position: 'absolute', left: W / 2 - 2, top: H * 0.2, height: H * 0.7, width: 4, background: `linear-gradient(to bottom, transparent, ${C.white}aa, transparent)`, filter: 'blur(1px)', opacity: 0.5 + 0.3 * Math.sin(f / 7) }} />}
      </AbsoluteFill>
      {!dois && textoNode}
      {Array.from({ length: 12 }, (_, i) => { const x = random(`cf-x${i}`) * W; const s = 4 + random(`cf-s${i}`) * 12; const yy = ((random(`cf-y${i}`) + f * (0.002 + random(`cf-v${i}`) * 0.003)) % 1.1) * H; return <div key={i} style={{ position: 'absolute', left: x + desliza * 1.3, top: H - yy, width: s, height: s, borderRadius: '50%', background: luzes[i % 2], opacity: 0.15 + random(`cf-o${i}`) * 0.25, filter: `blur(${(s / 3).toFixed(1)}px)` }} />; })}
      <VinhetaCinema forca={0.85} baixo={0.8} centro={`${focoX}% 45%`} />
      {k > 0 && <AbsoluteFill style={{ background: luzes[Math.max(0, fala)], opacity: interpolate(f - p.start, [0, 2, 8], [0, 0.25, 0], clamp), mixBlendMode: 'screen', pointerEvents: 'none' }} />}
      <Faixas progresso={faixas} />
    </AbsoluteFill>
  );
};

export const SCENES_CONFRONTO: Record<string, React.FC<any>> = { confronto: Confronto };
