import React from 'react';
import { AbsoluteFill, interpolate, random, useCurrentFrame } from 'remotion';
import { Img } from './stage';
import { C, TextoBrilho, VinhetaCinema, anticipate, ease, pop, slide } from './fx';
import { Background, Base, Bg, Media, clamp, color, fit, useAsset, useStage } from './stage';
import { rimLight } from './personagens-png';

/**
 * Elenco cinematográfico: 1 a 4 PNGs livres num único plano contínuo (sem corte seco), em 2.5D, com câmera virtual.
 * Um `roteiro` de passos divide o tempo do beat: cada passo escolhe o foco (um índice ou 'todos'), o texto brilhante e onde
 * ele fica, e o movimento de câmera. Quem não está em foco escurece, desfoca e recua. Um passo pode voltar a um personagem já mostrado.
 */
type Lado = 'esquerda' | 'direita' | 'centro';
type Posicao = 'atras' | 'lado' | 'cima' | 'baixo' | 'cabeca';
type Movimento = 'zoom' | 'zoom-texto' | 'panoramica' | 'dolly' | 'inclina' | 'fixa';
export type PersonagemCinema = { midia: string; nome?: string; rotulo?: string; luz?: string };
export type PassoCinema = { foco?: number | 'todos'; texto?: string; subtexto?: string; posicao?: Posicao; camera?: Movimento; intensidade?: number; flash?: boolean; duracao?: number; lado?: Lado };
type Passo = { foco: number; texto?: string; subtexto?: string; posicao: Posicao; camera: Movimento; intensidade: number; flash: boolean; lado: Lado; textoId: number; start: number; end: number };
type Estado = { x: number; floor: number; s: number; lit: number };
type Geo = { W: number; H: number; V: boolean; n: number; m: number; floorY: number; baseH: number; spread: number };
type TextoLayout = { cx: number; cy: number; w: number; size: number; frente: boolean; align: 'left' | 'center' | 'right' };
type Cam = { x: number; y: number; z: number; r: number; dolly: number };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const easeIn = (u: number) => interpolate(u, [0, 1], [0, 1], { ...clamp, easing: ease });
const RATIO = 0.6;
/** Até 10 PNGs (personagens ou empresas): a partir de 5 eles se escalonam em duas fileiras, a de trás menor e mais alta. */
export const MAX_ELENCO = 10;

/** Normaliza o roteiro: índices válidos, pesos de duração em quadros e herança de texto quando o foco continua no mesmo personagem. */
export const prepararRoteiro = (roteiro: PassoCinema[] | undefined, personagens: PersonagemCinema[], len: number): Passo[] => {
  const n = Math.max(1, personagens.length);
  const raw = roteiro?.length ? roteiro : [{ foco: 'todos' as const }];
  const weights = raw.map(p => Math.max(0.2, Number(p.duracao) || 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const out: Passo[] = []; let acc = 0;
  raw.forEach((p, k) => {
    const foco = p.foco === 'todos' || p.foco == null || Number.isNaN(Number(p.foco)) ? -1 : lim(Math.round(Number(p.foco)), 0, n - 1);
    const prev = out[k - 1];
    const herda = !p.texto && prev && prev.foco === foco && prev.texto;
    const texto = p.texto || (herda ? prev.texto : foco >= 0 ? personagens[foco]?.nome : undefined);
    const subtexto = p.subtexto ?? (herda ? prev.subtexto : undefined);
    const posicao = p.posicao || (herda ? prev.posicao : foco < 0 ? 'cima' : 'atras');
    const textoId = prev && prev.foco === foco && prev.texto === texto ? prev.textoId : k;
    const start = Math.round((len * acc) / total); acc += weights[k];
    out.push({ foco, texto, subtexto, posicao, camera: p.camera || (foco < 0 ? 'dolly' : 'zoom'), intensidade: lim(Number(p.intensidade ?? 1), 0, 2), flash: Boolean(p.flash), lado: p.lado || (posicao === 'lado' ? 'esquerda' : 'centro'), textoId, start, end: Math.round((len * acc) / total) });
  });
  return out;
};

const todosX = (g: Geo, i: number) => g.n === 1 ? g.W / 2 : g.W / 2 + (i / (g.n - 1) - 0.5) * g.spread;
const ladoX = (g: Geo, lado: Lado) => lado === 'esquerda' ? g.W * (g.V ? 0.36 : 0.3) : lado === 'direita' ? g.W * (g.V ? 0.64 : 0.7) : g.W / 2;

/** Onde cada personagem fica num passo: todos lado a lado (os de dentro um pouco atrás), ou um em foco e os outros recuados. */
const estados = (g: Geo, p: Passo): Estado[] => Array.from({ length: g.n }, (_, i) => {
  if (p.foco < 0) {
    const many = g.n > 4; const s = g.n === 1 ? 0.9 : g.n === 2 ? 0.82 : g.n <= 4 ? 0.7 : g.n <= 6 ? 0.6 : 0.5;
    const inner = !many && g.n >= 3 && i > 0 && i < g.n - 1; const back = many && i % 2 === 1;
    return { x: todosX(g, i), floor: g.floorY - (inner ? g.baseH * 0.05 : 0) - (back ? g.baseH * 0.17 : 0), s: (inner ? s * 0.9 : s) * (back ? 0.86 : 1), lit: 1 };
  }
  const fx = ladoX(g, p.lado);
  if (i === p.foco) return { x: fx, floor: g.floorY, s: 1, lit: 1 };
  const dir = Math.sign(todosX(g, i) - fx) || (i < p.foco ? -1 : 1);
  return { x: todosX(g, i) + dir * g.W * 0.14, floor: g.floorY - g.baseH * 0.12, s: 0.6, lit: 0 };
});

/** Caixa do texto do passo, sempre dentro das margens seguras (16:9 e 9:16). */
const textoLayout = (g: Geo, p: Passo, st: Estado[]): TextoLayout | null => {
  if (!p.texto) return null;
  const { W, H, V, m } = g;
  const ref = p.foco >= 0 ? st[p.foco] : { x: W / 2, floor: g.floorY, s: st.reduce((a, e) => Math.max(a, e.s), 0.7), lit: 1 };
  const h = g.baseH * ref.s; const top = ref.floor - h; const cw = h * RATIO; const fx = ref.x;
  let l: TextoLayout;
  if (p.posicao === 'atras') { const w = W - 2 * m; l = { cx: fx, cy: top + h * (V ? 0.18 : 0.3), w, size: fit(p.texto, w, V ? 250 : 360, 2), frente: false, align: 'center' }; }
  else if (p.posicao === 'cima') { const w = W * (V ? 0.84 : 0.7); const size = fit(p.texto, w, V ? 170 : 150, 1); l = { cx: fx, cy: Math.max(m * 0.8 + size * 0.55, top - size * 0.2), w, size, frente: true, align: 'center' }; }
  else if (p.posicao === 'cabeca') { const w = W * (V ? 0.42 : 0.34); const side = fx > W / 2 ? -1 : 1; l = { cx: fx + side * (cw * 0.5 + w * 0.5 + W * 0.01), cy: top + h * 0.12, w, size: fit(p.texto, w, V ? 120 : 140, 2), frente: true, align: side > 0 ? 'left' : 'right' }; }
  else if (p.posicao === 'lado') {
    if (V) { const w = W - 2 * m; l = { cx: W / 2, cy: H * 0.17, w, size: fit(p.texto, w, 200, 2), frente: true, align: 'center' }; }
    else { const side = fx <= W / 2 ? 1 : -1; const w = W * 0.42; l = { cx: side > 0 ? W - m - w / 2 : m + w / 2, cy: H * 0.42, w, size: fit(p.texto, w, 230, 3), frente: true, align: side > 0 ? 'left' : 'right' }; }
  } else { const w = W * (V ? 0.84 : 0.62); l = { cx: fx, cy: V ? H * 0.86 : H * 0.83, w, size: fit(p.texto, w, V ? 140 : 120, 1), frente: true, align: 'center' }; }
  const extra = p.subtexto ? l.size * 0.45 : 0;
  return { ...l, cx: lim(l.cx, m + l.w / 2, W - m - l.w / 2), cy: lim(l.cy, m + l.size * 0.55, H - m - l.size * 0.55 - extra) };
};

/** Largura aproximada do texto em Anton, para o zoom-texto não cortar as letras. */
const larguraTexto = (t: TextoLayout, texto: string) => Math.min(t.w, Math.max(...texto.split(/\n/).map(line => line.length)) * t.size * 0.5);

/** Câmera virtual de um passo em `u` (0–1 do passo): alvo, zoom, inclinação e dolly. */
const camera = (g: Geo, p: Passo, st: Estado[], u: number): Cam => {
  const k = p.intensidade; const e = easeIn(u);
  const ref = p.foco >= 0 ? st[p.foco] : null;
  const base = ref ? { x: (ref.x - g.W / 2) * 0.5, y: (ref.floor - g.baseH * ref.s * 0.7 - g.H / 2) * 0.35 } : { x: 0, y: 0 };
  const z0 = ref ? 1.1 : 1.02;
  if (p.camera === 'zoom-texto') {
    const t = textoLayout(g, p, st);
    if (!t) return { ...base, z: z0 + 0.14 * k * e, r: 0, dolly: 0 };
    const tz = lim((g.W * 0.9) / Math.max(1, larguraTexto(t, p.texto || '')), 1.1, 1 + 0.6 * k);
    const mix = interpolate(u, [0.2, 0.85], [0, 1], { ...clamp, easing: ease });
    return { x: lerp(base.x, t.cx - g.W / 2, mix), y: lerp(base.y, t.cy - g.H / 2, mix), z: lerp(z0, tz, mix), r: 0, dolly: 0 };
  }
  if (p.camera === 'panoramica') return { x: base.x + lerp(-1, 1, e) * g.W * 0.05 * k, y: base.y, z: z0 + 0.03 * k, r: 0, dolly: 0 };
  if (p.camera === 'dolly') return { ...base, z: 1 + 0.2 * k * e + (ref ? 0.06 : 0), r: 0, dolly: e * k };
  if (p.camera === 'inclina') return { ...base, z: z0 + 0.04 * e, r: lerp(-2, 2, e) * k, dolly: 0 };
  if (p.camera === 'fixa') return { ...base, z: z0 - 0.04, r: 0, dolly: 0 };
  return { ...base, z: z0 + 0.14 * k * e, r: 0, dolly: 0 };
};

/** Transform de um plano com profundidade `d`: planos distantes andam e crescem menos que os próximos (parallax). */
const plano = (c: Cam, d: number, escala = 1): React.CSSProperties => ({ transformOrigin: '50% 50%', transform: `scale(${(1 + (c.z - 1) * d) * escala}) rotate(${c.r * d}deg) translate(${-c.x * d}px, ${-c.y * d}px)` });

const Texto: React.FC<{ l: TextoLayout; texto: string; subtexto?: string; luz: string; style?: React.CSSProperties }> = ({ l, texto, subtexto, luz, style }) => (
  <div style={{ position: 'absolute', left: l.cx - l.w / 2, top: l.cy - l.size * 0.5, width: l.w, textAlign: l.align, ...style }}>
    <TextoBrilho size={l.size} luz={luz}>{texto}</TextoBrilho>
    {subtexto && <div style={{ marginTop: l.size * 0.1, fontFamily: 'Anton, Impact, sans-serif', fontSize: Math.max(34, l.size * 0.3), letterSpacing: Math.max(3, l.size * 0.04), textTransform: 'uppercase', color: luz, textShadow: `0 0 ${l.size * 0.12}px ${luz}aa, 0 4px 10px rgba(0,0,0,.6)` }}>{subtexto}</div>}
  </div>
);

const Ator: React.FC<{ personagem: PersonagemCinema; e: Estado; g: Geo; light: string; rise: number; f: number; index: number }> = ({ personagem, e, g, light, rise, f, index }) => {
  const png = useAsset(personagem.midia);
  const h = g.baseH * e.s; const ratio = png?.w && png?.h ? png.w / png.h : RATIO; const w = h * ratio;
  const lit = lim(e.lit, 0, 1);
  const breath = 1 + Math.sin(f / 16 + index * 1.7) * 0.01 * (0.4 + lit);
  const sway = Math.sin(f / 41 + index) * g.W * 0.004;
  const x = e.x + sway; const y = e.floor + (1 - rise) * h * 0.6;
  const filter = `brightness(${0.38 + 0.62 * lit}) saturate(${0.55 + 0.45 * lit}) blur(${((1 - lit) * 4).toFixed(2)}px) ${lit > 0.05 ? rimLight(light, h) : ''}`;
  return (
    <>
      <div style={{ position: 'absolute', left: x - w * 0.62, top: e.floor - h * 0.035, width: w * 1.24, height: h * 0.07, borderRadius: '50%', background: 'radial-gradient(ellipse, rgba(0,0,0,.75) 0%, rgba(0,0,0,.35) 45%, transparent 72%)', opacity: (0.35 + 0.65 * lit) * lim(rise, 0, 1), transform: `scaleX(${0.7 + 0.3 * lim(rise, 0, 1)})` }} />
      {lit > 0.05 && <div style={{ position: 'absolute', left: x - h * 0.55, top: y - h * 1.05, width: h * 1.1, height: h * 1.1, borderRadius: '50%', background: `radial-gradient(circle, ${light}aa 0%, ${light}44 34%, transparent 68%)`, opacity: lit * (0.85 + 0.15 * Math.sin(f / 11 + index)), filter: 'blur(10px)' }} />}
      <div data-ator={index} style={{ position: 'absolute', left: x - w / 2, top: y - h, width: w, height: h, transformOrigin: '50% 100%', transform: `scaleY(${breath})`, filter, opacity: lim(rise * 1.6, 0, 1) }}>
        {png ? <Img src={png.src} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%' }} /> : <div style={{ width: '100%', height: '100%', borderRadius: '45% 45% 20% 20%', background: `linear-gradient(to top, ${C.ink}, ${light})` }} />}
      </div>
    </>
  );
};

export const ElencoCinema: React.FC<Base & { personagens: PersonagemCinema[]; roteiro?: PassoCinema[]; fundo?: Bg; tom?: string; luz?: string; vinheta?: number; sombraBaixo?: number; fundoTroca?: { midia: string; at?: number; inicio?: number } }> = ({ len, personagens = [], roteiro, fundo = 'solido', tom, luz, vinheta = 0.9, sombraBaixo = 0.85, fundoTroca }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const list = (personagens || []).slice(0, MAX_ELENCO); const n = Math.max(1, list.length);
  const g: Geo = { W, H, V, n, m: W * (V ? 0.08 : 0.06), floorY: V ? H * 0.8 : H * 0.95, baseH: H * (V ? 0.5 : 0.78), spread: n > 4 ? W * (V ? 0.84 : 0.88) : V ? W * 0.6 : W * 0.66 };
  const passos = prepararRoteiro(roteiro, list, len);
  let k = 0; passos.forEach((p, i) => { if (f >= p.start) k = i; });
  const p = passos[k]; const prev = passos[Math.max(0, k - 1)];
  const stCur = estados(g, p); const stPrev = estados(g, prev);
  // Troca de passo: personagens com antecipação (recuam, disparam, passam do ponto); câmera com desaceleração e leve estouro.
  const tChar = k > 0 ? anticipate(f, p.start, 18) : 1;
  const tCam = k > 0 ? slide(f, p.start, 24) : 1;
  const st = stCur.map((e, i) => ({ x: lerp(stPrev[i].x, e.x, tChar), floor: lerp(stPrev[i].floor, e.floor, tChar), s: lerp(stPrev[i].s, e.s, tChar), lit: lerp(stPrev[i].lit, e.lit, tChar) }));
  const u = lim((f - p.start) / Math.max(1, p.end - p.start), 0, 1);
  const cPrev = camera(g, prev, stPrev, 1); const cCur = camera(g, p, stCur, u);
  const intro = interpolate(f, [0, 26], [1.16, 1], { ...clamp, easing: ease });
  const cam: Cam = { x: lerp(cPrev.x, cCur.x, tCam) + Math.sin(f / 37) * 5, y: lerp(cPrev.y, cCur.y, tCam) + Math.cos(f / 43) * 4, z: lerp(cPrev.z, cCur.z, tCam) * intro, r: lerp(cPrev.r, cCur.r, tCam), dolly: lerp(cPrev.dolly, cCur.dolly, tCam) };
  // Texto da frente nunca sai do quadro: a câmera reduz o zoom e desloca o alvo até a caixa do texto caber na margem.
  const lAlvo = textoLayout(g, p, stCur);
  if (lAlvo && lAlvo.frente && p.texto) {
    const mm = g.m * 0.5; const tw = larguraTexto(lAlvo, p.texto) / 2; const extra = p.subtexto ? lAlvo.size * 0.45 : 0;
    const top = lAlvo.cy - lAlvo.size * 0.6; const bottom = lAlvo.cy + lAlvo.size * 0.6 + extra;
    const fix = { ...cam, z: Math.min(cam.z, (H - 2 * mm) / Math.max(1, bottom - top), (W - 2 * mm) / Math.max(1, 2 * tw)) };
    const sy = (py: number) => H / 2 + fix.z * (py - H / 2 - fix.y); const sx = (px: number) => W / 2 + fix.z * (px - W / 2 - fix.x);
    if (sy(bottom) > H - mm) fix.y += (sy(bottom) - (H - mm)) / fix.z; else if (sy(top) < mm) fix.y -= (mm - sy(top)) / fix.z;
    if (sx(lAlvo.cx + tw) > W - mm) fix.x += (sx(lAlvo.cx + tw) - (W - mm)) / fix.z; else if (sx(lAlvo.cx - tw) < mm) fix.x -= (mm - sx(lAlvo.cx - tw)) / fix.z;
    // Na troca de passo a correção entra junto com a câmera (sem salto).
    const w = lim(tCam, 0, 1); cam.x = lerp(cam.x, fix.x, w); cam.y = lerp(cam.y, fix.y, w); cam.z = lerp(cam.z, fix.z, w);
  }
  const troca = useAsset(fundoTroca?.midia); const trocaAt = Math.round(len * Math.max(0, Math.min(0.95, fundoTroca?.at ?? 0.5)));
  const trocaK = troca ? interpolate(f, [trocaAt, trocaAt + 12], [0, 1], { ...clamp, easing: ease }) : 0;
  const lightOf = (i: number) => color(list[i]?.luz || luz, C.yellow);
  const focoLuz = p.foco >= 0 ? lightOf(p.foco) : color(luz, C.yellow);
  const rise = anticipate(f, 2, 20);
  // Texto: continua (e acompanha o personagem) quando o passo herda o mesmo texto; senão o antigo sai e o novo estoura.
  const lCur = textoLayout(g, p, stCur); const lPrev = textoLayout(g, prev, stPrev);
  const mesmo = k > 0 && prev.textoId === p.textoId && lPrev && lCur;
  const lNow = mesmo ? { ...lCur!, cx: lerp(lPrev!.cx, lCur!.cx, tChar), cy: lerp(lPrev!.cy, lCur!.cy, tChar), w: lerp(lPrev!.w, lCur!.w, tChar), size: lerp(lPrev!.size, lCur!.size, tChar), frente: tChar > 0.5 ? lCur!.frente : lPrev!.frente } : lCur;
  const appear = mesmo ? 1 : pop(f, p.start + (k === 0 ? 12 : 8), 14);
  const exit = k > 0 && !mesmo && lPrev ? interpolate(f - p.start, [0, 12], [0, 1], { ...clamp, easing: ease }) : 1;
  const textoAtual = lNow && p.texto ? <Texto l={lNow} texto={p.texto} subtexto={p.subtexto} luz={focoLuz} style={{ transform: `scale(${appear})`, opacity: lim(appear * 1.5, 0, 1), filter: appear < 0.98 ? `blur(${((1 - lim(appear, 0, 1)) * 10).toFixed(1)}px)` : undefined }} /> : null;
  const textoSaindo = exit < 1 && lPrev && prev.texto ? <Texto l={lPrev} texto={prev.texto} subtexto={prev.subtexto} luz={prev.foco >= 0 ? lightOf(prev.foco) : focoLuz} style={{ opacity: 1 - exit, transform: `translateY(${-exit * 50}px) scale(${1 + exit * 0.25})`, filter: `blur(${(exit * 8).toFixed(1)}px)` }} /> : null;
  const order = st.map((e, i) => i).sort((a, b) => st[a].s - st[b].s);
  const focusX = p.foco >= 0 ? st[p.foco].x : W / 2;
  const flashO = p.flash ? interpolate(f - p.start, [0, 2, 10], [0, 0.85, 0], clamp) : 0;
  const flare = p.flash ? interpolate(f - p.start, [0, 3, 22], [0, 0.55, 0], clamp) : 0;
  const rotulo = p.foco >= 0 && p.posicao !== 'baixo' ? list[p.foco]?.rotulo : undefined;
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: C.ink }}>
      {/* Plano distante: fundo, contraluz e feixes (andam pouco; no dolly, afastam enquanto o elenco aproxima). */}
      <AbsoluteFill style={plano(cam, 0.35, 1 - 0.16 * cam.dolly)}>
        <div style={{ position: 'absolute', inset: '-18%' }}><Background kind={fundo} tint={tom} /></div>
        {/* Troca de fundo: o fundo do kit se dissolve na foto/cena do lugar enquanto os recortes ficam (comparação com fotos reais). */}
        {troca && trocaK > 0 && <div data-fundo-troca style={{ position: 'absolute', inset: '-18%', opacity: trocaK, filter: 'brightness(.55) saturate(1.05) blur(2px)' }}><Media asset={troca} len={len} motion="entrar" inicio={fundoTroca?.inicio} /></div>}
        <AbsoluteFill style={{ background: `radial-gradient(ellipse at ${(focusX / W) * 100}% 52%, ${focoLuz}66 0%, ${focoLuz}22 30%, transparent 62%)` }} />
        <AbsoluteFill style={{ background: `conic-gradient(from 180deg at ${(focusX / W) * 100}% -10%, transparent 160deg, ${focoLuz}22 172deg, transparent 178deg, ${focoLuz}18 186deg, transparent 196deg)`, opacity: 0.8 + 0.2 * Math.sin(f / 19) }} />
      </AbsoluteFill>
      {/* Texto atrás do elenco (mesmo plano da câmera, desenhado antes dos personagens). */}
      <AbsoluteFill style={plano(cam, 1)}>{lNow && !lNow.frente && textoAtual}{lPrev && !lPrev.frente && textoSaindo}</AbsoluteFill>
      {/* Elenco: cada personagem no seu plano (quem recua fica mais distante e anda menos). */}
      {order.map(i => <AbsoluteFill key={i} style={plano(cam, 0.82 + 0.18 * lim(st[i].lit, 0, 1))}><Ator personagem={list[i]} e={st[i]} g={g} light={lightOf(i)} rise={rise} f={f} index={i} /></AbsoluteFill>)}
      <AbsoluteFill style={plano(cam, 1)}>
        {lNow && lNow.frente && textoAtual}{lPrev && lPrev.frente && textoSaindo}
        {rotulo && <div style={{ position: 'absolute', left: st[p.foco].x - W * 0.2, width: W * 0.4, top: st[p.foco].floor - g.baseH * st[p.foco].s * 0.2, textAlign: 'center', transform: `scale(${pop(f, p.start + 14, 10)})` }}><TextoBrilho size={V ? 54 : 46} luz={focoLuz} brilho={0.7}>{rotulo}</TextoBrilho></div>}
      </AbsoluteFill>
      {/* Plano da frente: partículas de luz, mais rápidas que tudo. */}
      <AbsoluteFill style={plano(cam, 1.35)}>
        {Array.from({ length: 18 }, (_, i) => { const x = (random(`ec-x${i}`) * 1.2 - 0.1) * W; const y = ((random(`ec-y${i}`) + f * (0.002 + random(`ec-v${i}`) * 0.004)) % 1.1) * H; const s = 6 + random(`ec-s${i}`) * 22; return <div key={i} style={{ position: 'absolute', left: x + Math.sin(f / 30 + i) * 12, top: H - y, width: s, height: s, borderRadius: '50%', background: focoLuz, opacity: 0.15 + random(`ec-o${i}`) * 0.3, filter: `blur(${(s / 3).toFixed(1)}px)` }} />; })}
      </AbsoluteFill>
      <VinhetaCinema forca={vinheta} baixo={sombraBaixo} centro={`${(focusX / W) * 100}% 45%`} />
      {flare > 0 && <AbsoluteFill style={{ background: `radial-gradient(ellipse at ${(focusX / W) * 100}% 45%, ${focoLuz}, transparent 60%)`, opacity: flare, mixBlendMode: 'screen', pointerEvents: 'none' }} />}
      {flashO > 0 && <AbsoluteFill data-flash style={{ background: '#fff', opacity: flashO, pointerEvents: 'none' }} />}
    </AbsoluteFill>
  );
};

export const SCENES_ELENCO_CINEMA: Record<string, React.FC<any>> = { elencoCinema: ElencoCinema };
