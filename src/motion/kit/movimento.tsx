import React, { useContext, useId } from 'react';
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame, useVideoConfig } from 'remotion';
import { InicioBeat, NarracaoCtx } from './onda-sonora';
import { narrationToVideo } from './pausas.js';

/**
 * Princípios de animação profissional compartilhados pelo kit: rastro de movimento (motion blur direcional),
 * curva de empurrão com overshoot, tempos de texto pela transcrição (split text), revelação por máscara,
 * glitch nas cores do personagem e textura analógica (poeira, risco, oscilação de projetor).
 */

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** id estável e válido para url(#...). */
export const useIdSvg = (prefix: string) => `${prefix}-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

/** Paleta do glitch: tinta, contorno vermelho e azul deslocados e o amarelo dos olhos (as cores do personagem de exemplo). */
export const PALETA_GLITCH = { tinta: '#0B0B10', vermelho: '#E8213A', azul: '#1E90E6', olhos: '#F7D736' };

// ---------------------------------------------------------------- curvas

/** Empurrão: acelera (ease-in), corre e passa ~3% do ponto antes de assentar (overshoot leve). */
export const curvaEmpurrao = Easing.bezier(0.7, 0, 0.18, 1.1);
/** Revelação: sai rápido e desacelera longo (ease-out expressivo), sem passar do ponto. */
export const curvaRevela = Easing.bezier(0.16, 1, 0.3, 1);
/** Velocidade (por quadro) de uma posição que depende do quadro. */
export const velocidade = (posicao: (f: number) => number, f: number) => posicao(f) - posicao(f - 1);

// ---------------------------------------------------------------- rastro (motion blur)

/**
 * Rastro de movimento: borrão DIRECIONAL proporcional à velocidade (px por quadro), como o obturador de uma câmera.
 * `dx`/`dy` = deslocamento neste quadro; `forca` escala o rastro (0,5 = meio obturador). Parado, não aplica nada.
 * Usado no empurrão entre beats, nas quedas de letras, nos saltos e nos golpes. O filtro é SVG (feGaussianBlur com
 * desvio só no eixo do movimento): custa só nos quadros em movimento.
 */
export const Rastro: React.FC<{ dx?: number; dy?: number; forca?: number; max?: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ dx = 0, dy = 0, forca = 0.5, max = 60, style, children }) => {
  const r = useRastro(dx, dy, forca, max);
  return (
    <div data-rastro={r.ativo ? r.rotulo : undefined} style={{ ...style, filter: r.filtro ? `${r.filtro}${style?.filter ? ` ${style.filter}` : ''}` : style?.filter }}>
      {r.defs}
      {children}
    </div>
  );
};

/** Versão em hook do {@link Rastro}, para quem já tem o elemento: devolve o `filter` CSS e o `<svg>` com o filtro (pôr no JSX). */
export const useRastro = (dx: number, dy: number, forca = 0.5, max = 60) => {
  const id = useIdSvg('rastro');
  const sx = lim(Math.abs(dx) * forca, 0, max); const sy = lim(Math.abs(dy) * forca, 0, max);
  const ativo = sx > 0.4 || sy > 0.4;
  return {
    ativo, rotulo: `${sx.toFixed(1)},${sy.toFixed(1)}`, filtro: ativo ? `url(#${id})` : undefined,
    defs: ativo ? <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden><filter id={id} x="-25%" y="-25%" width="150%" height="150%" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation={`${sx.toFixed(2)} ${sy.toFixed(2)}`} /></filter></svg> : null,
  };
};

// ---------------------------------------------------------------- split text pela transcrição

const dobrar = (text: string) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Quadro (relativo ao beat) em que cada item de texto deve entrar, no ritmo da voz: `tempos` explícitos (segundos no beat)
 * vencem; senão procura a primeira palavra de cada item nas palavras da transcrição (Whisper) dentro do beat.
 * Devolve null sem dados (a cena usa o próprio ritmo). O primeiro item entra no início do beat; os demais nunca andam para trás.
 */
export const temposDaFala = (itens: string[], len: number, fps: number, inicio: number, words: Array<{ start: number; end: number; text?: string }> = [], pausas: Array<{ em: number; duracao: number }> = [], tempos?: number[]) => {
  if (!itens.length) return null;
  if (tempos?.length) return itens.map((_, i) => lim(Math.round((tempos[Math.min(i, tempos.length - 1)] + (i >= tempos.length ? (i - tempos.length + 1) * 0.4 : 0)) * fps), 0, len - 1));
  const t0 = inicio / fps; const t1 = t0 + len / fps;
  const dentro = words.filter(w => w.text).map(w => ({ ...w, start: narrationToVideo(w.start, pausas) })).filter(w => w.start >= t0 - 0.15 && w.start < t1).map(w => ({ k: dobrar(w.text!), at: w.start - t0 }));
  if (dentro.length < 2) return null;
  let cursor = 0; let achou = 0;
  const out = itens.map((item, i) => {
    const alvo = dobrar(String(item).split(/\s+/)[0] || '');
    const j = alvo ? dentro.findIndex((w, k) => k >= cursor && (w.k === alvo || (alvo.length >= 4 && w.k.startsWith(alvo.slice(0, 4))))) : -1;
    if (j < 0) return null;
    cursor = j + 1; achou += 1; return i === 0 ? 0 : Math.round(dentro[j].at * fps);
  });
  if (achou < Math.ceil(itens.length / 2)) return null;
  // Itens sem par ficam no meio dos vizinhos; a ordem é garantida com um respiro mínimo de 4 quadros.
  const prontos: number[] = []; const passo = len / itens.length;
  out.forEach((v, i) => { const base = v ?? (i === 0 ? 0 : Math.round(i * passo)); prontos.push(Math.min(len - 1, Math.max(base, i ? prontos[i - 1] + 4 : 0))); });
  return prontos;
};

/** Versão em hook: lê a transcrição publicada pela composição (NarracaoCtx) e o início do beat (InicioBeat). */
export const useTemposFala = (itens: string[], len: number, tempos?: number[]) => {
  const nar = useContext(NarracaoCtx); const inicio = useContext(InicioBeat); const { fps } = useVideoConfig();
  return temposDaFala(itens, len, fps, inicio, nar.words as Array<{ start: number; end: number; text?: string }>, nar.pausas, tempos);
};

/** Índice do item atual e o quadro local dele, a partir dos inícios (`starts`). */
export const itemAtual = (starts: number[], f: number, len: number) => {
  let i = 0; starts.forEach((s, k) => { if (f >= s) i = k; });
  return { i, local: f - starts[i], dur: Math.max(1, (starts[i + 1] ?? len) - starts[i]) };
};

// ---------------------------------------------------------------- mask reveal

/**
 * Mask reveal: uma linha de luz se estende do centro e a palavra SOBE de trás dela (a linha é a borda da máscara: o que
 * está abaixo dela não aparece). Sobe com ease-out longo e rastro vertical; a linha some depois que a palavra assenta.
 * `children` é o texto já estilizado; `local` = quadros desde a entrada; `cor` = cor da linha.
 */
export const MascaraSobe: React.FC<{ local: number; size: number; cor: string; linha?: boolean; atraso?: number; children: React.ReactNode }> = ({ local, size, cor, linha = true, atraso = 4, children }) => {
  const sobe = (q: number) => interpolate(q - atraso, [0, 14], [1.08, 0], { ...clamp, easing: curvaRevela });
  const y = sobe(local); const dy = (y - sobe(local - 1)) * size;
  const traço = interpolate(local, [0, 6, 22, 30], [0, 1, 1, 0], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  return (
    <div data-mascara style={{ position: 'relative', display: 'inline-block' }}>
      <div style={{ clipPath: 'inset(-80% -30% 0% -30%)' }}>
        <Rastro dy={dy} forca={0.45} style={{ transform: `translateY(${(y * 100).toFixed(2)}%)` }}>{children}</Rastro>
      </div>
      {linha && traço > 0 && <div data-mascara-linha style={{ position: 'absolute', left: '-6%', right: '-6%', bottom: -Math.max(3, size * 0.03), height: Math.max(3, size * 0.03), background: cor, transform: `scaleX(${traço.toFixed(3)})`, boxShadow: `0 0 ${(size * 0.12).toFixed(1)}px ${cor}`, opacity: Math.min(1, traço * 1.4) }} />}
    </div>
  );
};

// ---------------------------------------------------------------- glitch do personagem

/**
 * Glitch nas cores do personagem sobre uma camada inteira: canais vermelho e azul deslocados para lados opostos (como o contorno
 * do personagem), faixas horizontais que escorregam (deslocamento por ruído em bandas) e blocos de cor do personagem por cima.
 * `k` (0–1) é a intensidade neste quadro; `seed` muda o desenho a cada quadro.
 */
export const GlitchPersonagem: React.FC<{ k: number; seed: string; children: React.ReactNode }> = ({ k, seed, children }) => {
  const f = useCurrentFrame(); const { width: W, height: H } = useVideoConfig(); const id = useIdSvg('glitch');
  if (k <= 0.01) return <>{children}</>;
  const u = Math.min(W, H) / 1080;
  const split = (8 + 26 * k) * u; const desliza = (30 + 140 * k) * u;
  const s = Math.floor(random(`${seed}-${f}`) * 999);
  const blocos = Array.from({ length: Math.round(3 + 7 * k) }, (_, i) => ({
    y: random(`gy-${seed}-${f}-${i}`) * H, h: (6 + random(`gh-${seed}-${f}-${i}`) * 60) * u, x: random(`gx-${seed}-${f}-${i}`) * W * 0.8,
    w: W * (0.1 + random(`gw-${seed}-${f}-${i}`) * 0.5), cor: [PALETA_GLITCH.vermelho, PALETA_GLITCH.azul, PALETA_GLITCH.olhos, PALETA_GLITCH.tinta][Math.floor(random(`gc-${seed}-${f}-${i}`) * 4)],
  }));
  return (
    <AbsoluteFill data-glitch={k.toFixed(2)}>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
        <filter id={id} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency={`0.0004 ${(0.012 + 0.03 * random(`gb-${s}`)).toFixed(4)}`} numOctaves="1" seed={s} result="ruido" />
          <feComponentTransfer in="ruido" result="faixas"><feFuncR type="discrete" tableValues="0 0.5 0.5 1 0.5 0 0.5" /><feFuncG type="discrete" tableValues="0.5" /></feComponentTransfer>
          <feDisplacementMap in="SourceGraphic" in2="faixas" scale={desliza.toFixed(1)} xChannelSelector="R" yChannelSelector="G" result="deslocado" />
          <feColorMatrix in="deslocado" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
          <feOffset in="r" dx={split.toFixed(1)} result="r2" />
          <feColorMatrix in="deslocado" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
          <feColorMatrix in="deslocado" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b" />
          <feOffset in="b" dx={(-split).toFixed(1)} result="b2" />
          <feBlend in="r2" in2="g" mode="screen" result="rg" />
          <feBlend in="rg" in2="b2" mode="screen" />
        </filter>
      </svg>
      <AbsoluteFill style={{ filter: `url(#${id})` }}>{children}</AbsoluteFill>
      {blocos.map((b, i) => <div key={i} style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, background: b.cor, opacity: 0.35 + 0.5 * k, mixBlendMode: b.cor === PALETA_GLITCH.tinta ? 'normal' : 'screen' }} />)}
      <AbsoluteFill style={{ backgroundImage: `repeating-linear-gradient(to bottom, rgba(11,11,16,${(0.25 * k).toFixed(2)}) 0px, rgba(11,11,16,0) ${(3 * u).toFixed(1)}px, rgba(11,11,16,${(0.25 * k).toFixed(2)}) ${(6 * u).toFixed(1)}px)` }} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- degraus de pixel

/** Lado do bloco, em fração do lado menor do quadro, em cada degrau (do mosaico fino ao quase-bloco-único). */
export const DEGRAUS_PIXEL = [0.012, 0.03, 0.065, 0.13, 0.26, 0.5] as const;
/** Degrau (0 = nítido, 1..n = bloco maior) para o progresso `p` (0–1): a imagem fica em cada degrau por vários quadros, sem rampa contínua. */
export const degrauPixel = (p: number) => (p <= 0 ? 0 : Math.min(DEGRAUS_PIXEL.length, Math.floor(Math.min(1, p) * DEGRAUS_PIXEL.length) + 1));

/**
 * Mosaico em degraus sobre uma camada inteira: o filtro SVG (flood 2x2 + tile + composite + dilate) amostra um pixel por bloco
 * e o estende ao bloco todo; a região do filtro passa um bloco da borda para o último bloco (parcial) também ter amostra. `degrau` 0 deixa a camada intacta; cada degrau maior dobra, grosso modo, o lado do bloco.
 */
export const PixelarCamada: React.FC<{ degrau: number; children: React.ReactNode }> = ({ degrau, children }) => {
  const { width: W, height: H } = useVideoConfig(); const id = useIdSvg('pixel');
  if (degrau <= 0) return <>{children}</>;
  const lado = Math.max(2, Math.round(DEGRAUS_PIXEL[Math.min(DEGRAUS_PIXEL.length, degrau) - 1] * Math.min(W, H) / 2) * 2);
  const c = lado / 2;
  return (
    <AbsoluteFill data-pixel={degrau} data-pixel-lado={lado}>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
        <filter id={id} filterUnits="userSpaceOnUse" x={-lado} y={-lado} width={W + 2 * lado} height={H + 2 * lado} colorInterpolationFilters="sRGB">
          <feFlood x={c - 1 - lado} y={c - 1 - lado} width={2} height={2} floodColor="#000" result="ponto" />
          <feComposite in="ponto" width={lado} height={lado} result="celula" />
          <feTile in="celula" result="grade" />
          <feComposite in="SourceGraphic" in2="grade" operator="in" result="amostra" />
          <feMorphology in="amostra" operator="dilate" radius={c} />
        </filter>
      </svg>
      <AbsoluteFill style={{ filter: `url(#${id})` }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- textura analógica

let tilePapel: string | null | undefined;
/** Fibra de papel: um ladrilho de ruído gerado uma vez (canvas) e repetido, sem filtro por quadro. */
const usePapel = () => {
  if (tilePapel !== undefined) return tilePapel;
  try {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
    const ctx = canvas.getContext('2d'); if (!ctx) { tilePapel = null; return null; }
    const img = ctx.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const p = i / 4; const x = p % 256; const y = Math.floor(p / 256);
      const fibra = 0.5 + 0.5 * Math.sin(x * 0.21 + Math.sin(y * 0.05) * 3) * Math.sin(y * 0.9 + x * 0.013);
      const v = Math.round(128 + (random(`pp${p}`) - 0.5) * 70 + (fibra - 0.5) * 26);
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0); tilePapel = canvas.toDataURL('image/png');
  } catch { tilePapel = null; }
  return tilePapel;
};

export type Textura = 'filme' | 'papel' | 'nenhuma';
/**
 * Tira a cara de digital (camada única, de baixo custo, por cima do vídeo inteiro): poeira e fiapos que aparecem por um
 * quadro, um risco vertical de película de vez em quando e uma leve oscilação de exposição. `papel` soma a fibra de
 * papel (ladrilho fixo em overlay). A oscilação de projetor (gate weave) é {@link balancoProjetor}, aplicada pela composição.
 */
export const TexturaAnalogica: React.FC<{ tipo?: Textura }> = ({ tipo = 'filme' }) => {
  const f = useCurrentFrame(); const { width: W, height: H } = useVideoConfig();
  const papel = usePapel();
  if (tipo === 'nenhuma') return null;
  const u = Math.min(W, H) / 1080;
  const poeira = Array.from({ length: 5 }, (_, i) => random(`poeira-${f}-${i}`) > 0.55 ? { x: random(`px-${f}-${i}`) * W, y: random(`py-${f}-${i}`) * H, r: (1.5 + random(`pr-${f}-${i}`) * 3.5) * u, claro: random(`pc-${f}-${i}`) > 0.6 } : null).filter(Boolean) as Array<{ x: number; y: number; r: number; claro: boolean }>;
  const fiapo = random(`fiapo-${f}`) > 0.93;
  const risco = random(`risco-${Math.floor(f / 9)}`) > 0.7;
  const riscoX = random(`riscox-${Math.floor(f / 9)}`) * W + Math.sin(f * 0.7) * 3 * u;
  const exposicao = (random(`exp-${f}`) - 0.5) * 0.035;
  return (
    <AbsoluteFill data-textura={tipo} style={{ pointerEvents: 'none' }}>
      {tipo === 'papel' && papel && <AbsoluteFill data-papel style={{ backgroundImage: `url(${papel})`, backgroundSize: `${Math.round(256 * u)}px`, mixBlendMode: 'overlay', opacity: 0.22 }} />}
      {poeira.map((p, i) => <div key={i} style={{ position: 'absolute', left: p.x, top: p.y, width: p.r * 2, height: p.r * (1.2 + (i % 2)), borderRadius: '50%', background: p.claro ? 'rgba(255,250,235,.55)' : 'rgba(10,8,6,.6)', transform: `rotate(${i * 47}deg)` }} />)}
      {fiapo && <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }} aria-hidden><path d={`M${random(`fx-${f}`) * W} ${random(`fy-${f}`) * H} q ${30 * u} ${-20 * u} ${55 * u} ${8 * u} t ${40 * u} ${-12 * u}`} stroke="rgba(15,12,8,.55)" strokeWidth={1.6 * u} fill="none" /></svg>}
      {risco && <div data-risco style={{ position: 'absolute', left: riscoX, top: 0, bottom: 0, width: Math.max(1, 1.4 * u), background: 'linear-gradient(to bottom, rgba(255,255,240,0), rgba(255,255,240,.28) 20%, rgba(255,255,240,.12) 70%, rgba(255,255,240,0))' }} />}
      <AbsoluteFill style={{ background: exposicao > 0 ? `rgba(255,244,220,${exposicao.toFixed(3)})` : `rgba(0,0,0,${(-exposicao).toFixed(3)})` }} />
    </AbsoluteFill>
  );
};

/** Oscilação de projetor (gate weave): deriva suave de menos de 1 px, para a imagem não ficar "colada" no digital. */
export const balancoProjetor = (f: number, W: number) => {
  const u = W / 1920;
  const x = (Math.sin(f * 0.21) * 0.45 + Math.sin(f * 0.057 + 1.3) * 0.35) * u; const y = (Math.sin(f * 0.17 + 0.6) * 0.5 + Math.sin(f * 0.043) * 0.3) * u;
  return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
};
