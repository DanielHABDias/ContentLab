import interBlack from '@fontsource/inter/files/inter-latin-900-normal.woff2';
import React, { useEffect, useState } from 'react';
import { AbsoluteFill, Easing, continueRender, delayRender, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { Rastro } from './movimento';

/**
 * Recursos de cinema do kit (referência SBJRUVkdHyA): câmera com pontos-chave sobre a mídia (zoom do rosto à cena
 * inteira), faixas de letterbox e a fala flutuante (uma palavra por vez ao lado da cabeça de quem fala).
 */

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Grotesca pesada, não condensada (Inter Black, OFL): a voz das palavras flutuantes, diferente da Anton dos títulos. */
export const FALA = '"DV Fala", "Inter", "Arial Black", sans-serif';
let falaPronta: Promise<void> | null = null;
export const useFonteFala = () => {
  const [handle] = useState(() => delayRender('Fonte da fala'));
  useEffect(() => {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) { continueRender(handle); return; }
    falaPronta ??= new FontFace('DV Fala', `url(${interBlack})`, { weight: '900' }).load().then(face => { document.fonts.add(face); }).catch(() => {});
    falaPronta.then(() => continueRender(handle));
  }, [handle]);
};

// ---------------------------------------------------------------- câmera

export type PontoCamera = { x: number; y: number; escala: number };
/**
 * Câmera sobre a mídia: vai de `de` para `para` (x, y = ponto focal em frações do quadro; escala ≥ 1).
 * Presets: `zoomRosto` (começa no rosto e abre para a cena toda) e `fecharRosto` (o inverso, acelerando até o rosto).
 * `marca` desenha um círculo no ponto focal que acompanha a abertura; `faixas` faz o letterbox entrar quando a escala passa de 1,6.
 */
export type CameraSpec = { preset?: 'zoomRosto' | 'fecharRosto'; rosto?: { x: number; y: number }; escala?: number; de?: PontoCamera; para?: PontoCamera; easing?: 'inOut' | 'in' | 'out'; at?: number; ate?: number; marca?: boolean; faixas?: boolean };
type Resolvida = { de: PontoCamera; para: PontoCamera; easing: 'inOut' | 'in' | 'out'; at: number; ate: number; marca: boolean; faixas: boolean };

export const resolverCamera = (spec: CameraSpec, segundos: number): Resolvida => {
  const rosto = spec.rosto || { x: 0.5, y: 0.35 };
  const zoom = lim(spec.escala ?? 2.4, 1, 6);
  const meio = { x: 0.5, y: 0.5, escala: 1 };
  const face = { x: rosto.x, y: rosto.y, escala: zoom };
  const dur = lim(segundos * 0.45, 1.2, 2);
  const base = spec.preset === 'fecharRosto'
    ? { de: meio, para: face, easing: 'in' as const, at: Math.max(0, segundos - dur - 0.15), ate: Math.max(0.2, segundos - 0.1) }
    : spec.preset === 'zoomRosto' ? { de: face, para: meio, easing: 'out' as const, at: Math.min(0.35, segundos * 0.1), ate: Math.min(segundos, Math.min(0.35, segundos * 0.1) + dur) }
      : { de: meio, para: meio, easing: 'inOut' as const, at: 0, ate: segundos };
  return {
    de: { ...base.de, ...spec.de }, para: { ...base.para, ...spec.para }, easing: spec.easing || base.easing,
    at: spec.at ?? base.at, ate: Math.max((spec.at ?? base.at) + 0.1, spec.ate ?? base.ate), marca: Boolean(spec.marca), faixas: Boolean(spec.faixas),
  };
};

const CURVAS = { inOut: Easing.inOut(Easing.cubic), in: Easing.in(Easing.cubic), out: Easing.out(Easing.cubic) };

/** Estado da câmera no segundo `t`: ponto focal limitado para nunca mostrar a borda da mídia, e um "respiro" leve para não ficar parada. */
export const estadoCamera = (c: Resolvida, t: number, segundos: number) => {
  const k = interpolate(t, [c.at, c.ate], [0, 1], { ...clamp, easing: CURVAS[c.easing] });
  const respiro = 1 + 0.025 * lim(t / Math.max(0.1, segundos), 0, 1);
  const s = Math.max(1, lerp(c.de.escala, c.para.escala, k)) * respiro;
  const meia = 0.5 / s;
  return { s, x: lim(lerp(c.de.x, c.para.x, k), meia, 1 - meia), y: lim(lerp(c.de.y, c.para.y, k), meia, 1 - meia), k };
};

/** Onde um ponto da mídia (frações) aparece no quadro com a câmera `cam`. */
export const pontoNaTela = (p: { x: number; y: number }, cam: { s: number; x: number; y: number }) => ({ x: 0.5 + cam.s * (p.x - cam.x), y: 0.5 + cam.s * (p.y - cam.y) });

/** Aplica a câmera à mídia (imagem ou vídeo) dentro da caixa: desfoque de movimento enquanto a escala muda rápido. */
export const CameraQuadro: React.FC<{ spec: CameraSpec; len: number; children: React.ReactNode }> = ({ spec, len, children }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  const segundos = len / fps; const c = resolverCamera(spec, segundos);
  const cam = estadoCamera(c, f / fps, segundos); const antes = estadoCamera(c, (f - 1) / fps, segundos);
  const blur = lim(Math.abs(cam.s - antes.s) * 22, 0, 5);
  const marca = c.marca ? lim(interpolate(f / fps, [c.at - 0.25, c.at], [0, 1], clamp), 0, 1) : 0;
  const r = 0.09;
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <AbsoluteFill style={{ transformOrigin: '0 0', transform: `translate(${((0.5 - cam.s * cam.x) * 100).toFixed(3)}%, ${((0.5 - cam.s * cam.y) * 100).toFixed(3)}%) scale(${cam.s.toFixed(4)})`, filter: blur > 0.3 ? `blur(${blur.toFixed(2)}px)` : undefined }}>
        {children}
        {marca > 0 && <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: 'absolute', left: `${(c.de.x - r) * 100}%`, top: `${(c.de.y - r * 1.4) * 100}%`, width: `${r * 200}%`, height: `${r * 280}%`, overflow: 'visible' }}>
          <ellipse cx="50" cy="50" rx="46" ry="44" fill="none" stroke="#0B0B10" strokeWidth={5 / cam.s + 1} vectorEffect="non-scaling-stroke" />
          <ellipse cx="50" cy="50" rx="46" ry="44" fill="none" stroke="#F5C518" strokeWidth={3} vectorEffect="non-scaling-stroke" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - marca} />
        </svg>}
      </AbsoluteFill>
      {c.faixas && <Faixas progresso={lim((cam.s - 1.4) / 0.4, 0, 1)} />}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- faixas

/**
 * Faixas de cinema em cima e embaixo. `cinema`: pretas, ~11% da altura cada, entram com desaceleração.
 * `ornamento`: finas (~2,5%), com padrão vermelho escuro, para trechos de filme.
 */
export const Faixas: React.FC<{ progresso: number; tipo?: 'cinema' | 'ornamento' }> = ({ progresso, tipo = 'cinema' }) => {
  const { height: H } = useVideoConfig();
  const p = Easing.out(Easing.cubic)(lim(progresso, 0, 1));
  if (p <= 0) return null;
  const h = H * (tipo === 'ornamento' ? 0.026 : 0.11) * p;
  const estilo: React.CSSProperties = tipo === 'ornamento'
    ? { background: '#2a0507', backgroundImage: 'repeating-linear-gradient(45deg, rgba(196,22,28,.85) 0 6px, transparent 6px 14px), repeating-linear-gradient(-45deg, rgba(196,22,28,.85) 0 6px, transparent 6px 14px), linear-gradient(to bottom, rgba(232,180,80,.55) 0 2px, transparent 2px calc(100% - 2px), rgba(232,180,80,.55) calc(100% - 2px))', boxShadow: '0 0 18px rgba(0,0,0,.7)' }
    : { background: '#000' };
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', zIndex: 900 }}>
      <div data-faixa="cima" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: h, ...estilo }} />
      <div data-faixa="baixo" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: h, ...estilo }} />
    </AbsoluteFill>
  );
};

/** Faixas de um beat inteiro (campo `faixas` do beat): entram em ~0,25 s e ficam. */
export const FaixasBeat: React.FC<{ tipo: 'cinema' | 'ornamento' }> = ({ tipo }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  return <Faixas tipo={tipo} progresso={f / Math.max(1, fps * 0.25)} />;
};

// ---------------------------------------------------------------- fala flutuante

export type PalavraFala = string | { texto: string; at?: number; ate?: number; linha2?: string };
export type FalaSpec = {
  ancora: { x: number; y: number }; ancoraFim?: { x: number; y: number }; lado?: 'esquerda' | 'direita' | 'auto'; afastamento?: number;
  palavras: PalavraFala[]; tamanho?: number; destaque?: number[]; entrada?: 'desfoque' | 'corte' | 'pop'; cor?: string; at?: number; passo?: number;
};
type Item = { texto: string; linha2?: string; de: number; ate: number; i: number };

/** Linha do tempo da fala (segundos dentro do beat): palavras sem tempo seguem a cada `passo` (padrão 0,6 s) a partir de `at`. */
export const tempoFala = (spec: FalaSpec): Item[] => {
  const passo = lim(spec.passo ?? 0.6, 0.15, 3);
  const lista = (spec.palavras || []).slice(0, 40).map(p => typeof p === 'string' ? { texto: p } : p);
  let cursor = spec.at ?? 0;
  const base = lista.map((p, i) => { const de = p.at ?? cursor; cursor = de + passo; return { texto: String(p.texto || ''), linha2: p.linha2, de, ate: p.ate, i }; });
  return base.map((p, i) => ({ ...p, ate: p.ate ?? (base[i + 1] ? base[i + 1].de : p.de + passo * 1.4) }));
};

/**
 * Fala flutuante: uma palavra por vez, sincronizada com a fala, ao lado da cabeça de quem fala, no lado com espaço vazio.
 * Branca, grotesca pesada, sombra suave, sem caixa nem contorno. Só a primeira entra animada (desfoque de movimento
 * horizontal, ou pop); as seguintes trocam por corte no mesmo lugar. `ancoraFim` acompanha uma cabeça que se move;
 * `posicao` (opcional) converte a âncora da mídia para o quadro quando a câmera da cena se move.
 */
export const FalaFlutuante: React.FC<{ spec: FalaSpec; posicao?: (p: { x: number; y: number }, t: number) => { x: number; y: number } }> = ({ spec, posicao }) => {
  useFonteFala();
  const f = useCurrentFrame(); const { fps, width: W, height: H } = useVideoConfig();
  const t = f / fps; const itens = tempoFala(spec);
  const atual = itens.find(p => t >= p.de && t < p.ate);
  if (!atual || !spec.ancora) return null;
  const fim = itens[itens.length - 1]?.ate ?? 1; const ini = itens[0]?.de ?? 0;
  const k = spec.ancoraFim ? lim((t - ini) / Math.max(0.1, fim - ini), 0, 1) : 0;
  const bruto = { x: lerp(spec.ancora.x, spec.ancoraFim?.x ?? spec.ancora.x, k), y: lerp(spec.ancora.y, spec.ancoraFim?.y ?? spec.ancora.y, k) };
  const a = posicao ? posicao(bruto, t) : bruto;
  const lado = spec.lado && spec.lado !== 'auto' ? spec.lado : a.x <= 0.5 ? 'direita' : 'esquerda';
  const dir = lado === 'direita' ? 1 : -1;
  const off = lim(spec.afastamento ?? 0.08, 0, 0.4);
  const margem = W * 0.05;
  const x0 = lim(a.x + dir * off, 0, 1) * W;
  const largura = Math.max(W * 0.18, dir > 0 ? W - margem - x0 : x0 - margem);
  const destaque = (spec.destaque || []).includes(atual.i) ? 1.6 : 1;
  const alvo = lim(spec.tamanho ?? 0.07, 0.03, 0.18) * H * 1.38 * destaque;
  const cabe = largura / Math.max(2, atual.texto.length * 0.74);
  const size = Math.min(alvo, cabe);
  const y = lim(a.y * H, size * 0.7 + H * 0.05, H * 0.9 - size * (atual.linha2 ? 1.3 : 0.6));
  const local = f - Math.round(atual.de * fps);
  const primeira = atual.i === 0; const entrada = spec.entrada || 'desfoque';
  // Primeira palavra: desliza ~8% vindo do lado da cabeça em 0,15 s com rastro; as outras: corte seco com assentamento mínimo.
  const dur = Math.max(2, Math.round(fps * 0.15));
  const u = primeira && entrada === 'desfoque' ? lim(local / dur, 0, 1) : 1;
  const desliza = (1 - Easing.out(Easing.cubic)(u)) * -dir * W * 0.08;
  const escala = primeira && entrada === 'pop' ? interpolate(local, [0, 3, 6, 8], [0.3, 1.15, 0.97, 1], clamp) : interpolate(local, [0, 3], [1.04, 1], clamp);
  const cor = spec.cor && /^#[0-9a-f]{6}$/i.test(spec.cor) ? spec.cor : '#FFFFFF';
  const texto = (s: number, ghost = 0): React.CSSProperties => ({ fontFamily: FALA, fontWeight: 900, fontSize: s, lineHeight: 1, letterSpacing: '-0.02em', textTransform: 'uppercase', whiteSpace: 'nowrap', color: cor, textShadow: ghost ? 'none' : '0 4px 12px rgba(0,0,0,.6), 0 1px 3px rgba(0,0,0,.45)' });
  const caixa: React.CSSProperties = { position: 'absolute', top: y, [dir > 0 ? 'left' : 'right']: dir > 0 ? x0 : W - x0, transform: `translate(${desliza.toFixed(1)}px, -50%) scale(${escala.toFixed(3)})`, transformOrigin: dir > 0 ? '0% 50%' : '100% 50%', textAlign: dir > 0 ? 'left' : 'right', pointerEvents: 'none', zIndex: 950 };
  const rastro = u < 1 ? [0.55, 0.3, 0.15].map((o, j) => <div key={j} style={{ ...caixa, opacity: o * (1 - u), transform: `translate(${(desliza - dir * W * 0.025 * (j + 1)).toFixed(1)}px, -50%) scale(${escala.toFixed(3)})`, filter: `blur(${4 + j * 3}px)` }}><div style={texto(size, 1)}>{atual.texto}</div></div>) : null;
  return (
    <>
      {rastro}
      <div data-fala={atual.i} style={{ ...caixa, filter: u < 1 ? `blur(${((1 - u) * 6).toFixed(1)}px)` : undefined }}>
        <div style={texto(size)}>{atual.texto}</div>
        {atual.linha2 && <div style={{ ...texto(size * 0.7), marginTop: size * 0.08 }}>{atual.linha2}</div>}
      </div>
    </>
  );
};

// ---------------------------------------------------------------- letras em queda

/**
 * Palavra cujas letras caem de cima uma a uma (atraso de `atraso` quadros entre elas), com rotação inicial de até ±15°
 * e assentamento com overshoot (~8%). Cor chapada, sem brilho, com sombra seca curta. `saida` (0–1) escurece e desce a palavra.
 */
export const LetrasQueda: React.FC<{ texto: string; size: number; cor: string; at: number; atraso?: number; saida?: number; fonte?: string; style?: React.CSSProperties; estiloLetra?: React.CSSProperties }> = ({ texto, size, cor, at, atraso = 2, saida = 0, fonte = 'Anton, Impact, sans-serif', style, estiloLetra }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  const dur = Math.max(5, Math.round(fps * 0.28));
  const letras = Array.from(texto);
  return (
    <div data-queda style={{ fontFamily: fonte, fontSize: size, lineHeight: 0.95, textTransform: 'uppercase', whiteSpace: 'pre', color: cor, letterSpacing: size * 0.01, transform: `translateY(${(saida * size * 0.35).toFixed(1)}px)`, filter: saida > 0 ? `brightness(${(1 - 0.7 * saida).toFixed(2)})` : undefined, opacity: 1 - saida * saida, ...style }}>
      {letras.map((ch, i) => {
        const local = f - at - i * atraso;
        const giro = (((i * 7919) % 31) / 15 - 1) * 15;
        const queda = (q: number) => interpolate(q, [0, dur * 0.6, dur * 0.8, dur], [-size * 1.7, size * 0.08, -size * 0.02, 0], { ...clamp, easing: Easing.in(Easing.quad) });
        const y = queda(local);
        const r = interpolate(local, [0, dur * 0.6, dur], [giro, -giro * 0.12, 0], { ...clamp, easing: Easing.out(Easing.quad) });
        // Rastro vertical enquanto a letra cai (motion blur proporcional à velocidade).
        return <Rastro key={i} dy={local >= 0 ? y - queda(local - 1) : 0} forca={0.35} style={{ display: 'inline-block', opacity: local < 0 ? 0 : 1, transform: `translateY(${y.toFixed(1)}px) rotate(${r.toFixed(2)}deg)`, textShadow: `0 ${(size * 0.05).toFixed(1)}px 0 rgba(0,0,0,.35)`, ...estiloLetra }}>{ch}</Rastro>;
      })}
    </div>
  );
};
