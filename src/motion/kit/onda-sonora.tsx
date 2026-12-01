import React, { createContext, useContext } from 'react';
import { AbsoluteFill, interpolate, random, useCurrentFrame, useVideoConfig } from 'remotion';
import { Img } from './stage';
import { useWindowedAudioData, visualizeAudio } from '@remotion/media-utils';
import { C, LuzCinema, TextoBrilho, anticipate, ease, pop } from './fx';
import { PersonagemPose, useHasPersonagem } from './Personagem';
import { rimLight } from './personagens-png';
import { Background, Base, Bg, clamp, color, fit, useAsset, useStage } from './stage';

/**
 * Onda sonora quadrada que reage à narração. A composição publica a narração montada (`src`), as palavras da transcrição
 * e as pausas em {@link NarracaoCtx}; cada beat publica o quadro em que começa em {@link InicioBeat}. Com áudio, os níveis
 * vêm do espectro real (`useWindowedAudioData` + `visualizeAudio`, janela de 8 s, no tempo da narração). Sem áudio, mas com
 * palavras, a onda pulsa nas palavras faladas; sem nada (prévia da Documentação), um envelope sintético de fala anima.
 */
export type Narracao = { src?: string | null; words?: Array<{ start: number; end: number }>; pausas?: Array<{ em: number; duracao: number }> };
export const NarracaoCtx = createContext<Narracao>({});
export const InicioBeat = createContext(0);
export type EstiloOnda = 'barras' | 'espelhada' | 'blocos' | 'degraus';
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Segundo do vídeo → segundo da narração (null durante as pausas com o áudio original da obra). */
export const videoParaNarracao = (t: number, pausas: Narracao['pausas'] = []) => {
  const ps = [...(pausas || [])].filter(p => p.duracao > 0).sort((a, b) => a.em - b.em);
  let deslocado = 0;
  for (const p of ps) { const ini = p.em + deslocado; if (t < ini) break; if (t < ini + p.duracao) return null; deslocado += p.duracao; }
  return t - deslocado;
};

/** Envelope de fala sintético (prévias sem áudio): sílabas de ~0,18 s, frases de ~2,4 s com respiro, espectro que cai nos agudos. */
export const nivelSintetico = (t: number, n: number) => {
  const frase = (t % 2.6) / 2.6; const respiro = frase > 0.86 ? 0.08 : 1;
  const silaba = 0.45 + 0.55 * Math.abs(Math.sin(t * Math.PI / 0.18 + Math.sin(t * 1.7) * 2));
  return Array.from({ length: n }, (_, i) => { const queda = 1 - (i / n) * 0.75; const ruido = 0.75 + 0.5 * random(`onda-${i}-${Math.floor(t * 15)}`); return lim(silaba * respiro * queda * ruido, 0, 1); });
};

/** Níveis a partir das palavras: sobe na palavra, cai no silêncio (mesmo perfil do sintético, só onde há fala). */
export const nivelPalavras = (t: number, n: number, words: NonNullable<Narracao['words']>) => {
  const falando = words.some(w => t >= w.start - 0.03 && t <= w.end + 0.05);
  return falando ? nivelSintetico(t, n) : Array.from({ length: n }, () => 0.04);
};

/** Converte o espectro (amplitudes do FFT, graves primeiro) em níveis 0–1 com escala logarítmica, como um equalizador. */
const espectroParaNivel = (amps: number[], n: number) => {
  const usados = amps.slice(0, Math.max(n, Math.floor(amps.length * 0.6)));
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i / n) ** 1.6 * usados.length); const b = Math.max(a + 1, Math.floor(((i + 1) / n) ** 1.6 * usados.length));
    const v = Math.max(...usados.slice(a, b)); const db = 20 * Math.log10(Math.max(1e-4, v));
    return lim((db + 62) / 52, 0, 1);
  });
};

const ComAudio: React.FC<{ src: string; n: number; t: number | null; children: (niveis: number[]) => React.ReactNode }> = ({ src, n, t, children }) => {
  const { fps } = useVideoConfig();
  const frame = Math.max(0, Math.round((t ?? 0) * fps));
  const { audioData, dataOffsetInSeconds } = useWindowedAudioData({ src, frame, fps, windowInSeconds: 8 });
  if (t === null || !audioData) return <>{children(Array.from({ length: n }, () => 0.03))}</>;
  const amps = visualizeAudio({ fps, frame, audioData, numberOfSamples: 128, dataOffsetInSeconds, optimizeFor: 'speed' });
  return <>{children(espectroParaNivel(amps, n))}</>;
};

/** Render-prop: entrega `n` níveis (0–1) da narração no quadro atual (áudio real, palavras ou sintético). */
export const NivelVoz: React.FC<{ n: number; children: (niveis: number[]) => React.ReactNode }> = ({ n, children }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  const nar = useContext(NarracaoCtx); const inicio = useContext(InicioBeat);
  const tVideo = (inicio + f) / fps; const t = videoParaNarracao(tVideo, nar.pausas);
  if (nar.src) return <ComAudio src={nar.src} n={n} t={t}>{children}</ComAudio>;
  if (nar.words?.length) return <>{children(t === null ? Array.from({ length: n }, () => 0.03) : nivelPalavras(t, n, nar.words))}</>;
  return <>{children(nivelSintetico(tVideo, n))}</>;
};

/**
 * Desenho da onda (sem caixa atrás): barras retas de cantos secos, cor chapada com contorno de tinta e sombra seca.
 * `barras` sobem da base; `espelhada` cresce para cima e para baixo de uma linha; `blocos` é um equalizador de quadrados
 * (acesos na cor, apagados só no contorno, com o pico que cai devagar); `degraus` é uma linha em escada, em neon.
 */
export const DesenhoOnda: React.FC<{ niveis: number[]; w: number; h: number; estilo?: EstiloOnda; cor?: string; contorno?: boolean}> = ({ niveis, w, h, estilo = 'barras', cor = C.yellow, contorno = true }) => {
  const n = niveis.length; const gap = w / n * 0.28; const bw = w / n - gap; const borda = contorno ? Math.max(2, bw * 0.12) : 0;
  const sombra = contorno ? `${(bw * 0.14).toFixed(1)}px ${(bw * 0.14).toFixed(1)}px 0 ${C.ink}` : 'none';
  if (estilo === 'degraus') {
    const pts = niveis.flatMap((v, i) => { const y = h - Math.max(0.04, v) * h; return [`${(i * w / n).toFixed(1)},${y.toFixed(1)}`, `${((i + 1) * w / n).toFixed(1)},${y.toFixed(1)}`]; });
    return (
      <svg data-onda="degraus" width={w} height={h} style={{ overflow: 'visible' }}>
        <polyline points={`0,${h} ${pts.join(' ')} ${w},${h}`} fill={`${cor}33`} stroke="none" />
        <polyline points={pts.join(' ')} fill="none" stroke={C.ink} strokeWidth={Math.max(6, h * 0.05)} strokeLinejoin="miter" />
        <polyline points={pts.join(' ')} fill="none" stroke={cor} strokeWidth={Math.max(3, h * 0.025)} strokeLinejoin="miter" style={{ filter: `drop-shadow(0 0 ${(h * 0.05).toFixed(1)}px ${cor})` }} />
      </svg>
    );
  }
  if (estilo === 'blocos') {
    const linhas = Math.max(4, Math.round(h / (bw + gap))); const lado = h / linhas - gap * 0.6;
    return (
      <div data-onda="blocos" style={{ position: 'relative', width: w, height: h }}>
        {niveis.map((v, i) => { const acesos = Math.round(v * linhas); return Array.from({ length: linhas }, (_, k) => {
          const aceso = k < acesos; const ehPico = !aceso && k === acesos && v > 0.08;
          const quente = k / linhas > 0.78 ? C.red : k / linhas > 0.55 ? C.white : cor;
          return <div key={`${i}-${k}`} style={{ position: 'absolute', left: i * (bw + gap), bottom: k * (lado + gap * 0.6), width: bw, height: lado, boxSizing: 'border-box', background: aceso ? quente : ehPico ? `${C.white}cc` : 'transparent', border: `${borda.toFixed(1)}px solid ${aceso || ehPico ? C.ink : `${cor}55`}`, boxShadow: aceso ? sombra : 'none' }} />;
        }); })}
      </div>
    );
  }
  const espelho = estilo === 'espelhada';
  return (
    <div data-onda={estilo} style={{ position: 'relative', width: w, height: h }}>
      {niveis.map((v, i) => { const alto = Math.max(borda * 2 + 2, v * h * (espelho ? 1 : 1)); return (
        <div key={i} style={{ position: 'absolute', left: i * (bw + gap), width: bw, height: alto, ...(espelho ? { top: (h - alto) / 2 } : { bottom: 0 }), boxSizing: 'border-box', background: cor, border: `${borda.toFixed(1)}px solid ${C.ink}`, boxShadow: sombra }} />
      ); })}
    </div>
  );
};

export type ExtraOnda = { tipo: 'ondaSonora'; posicao?: 'base' | 'topo' | 'canto-inferior-esquerdo' | 'canto-inferior-direito'; estilo?: EstiloOnda; cor?: string; tamanho?: number; barras?: number; at?: number; duracao?: number };

/** Extra `ondaSonora`: onda discreta por cima de qualquer cena, num canto ou na base, que entra e sai com antecipação. */
export const OndaExtra: React.FC<{ extra: ExtraOnda; local: number; len: number }> = ({ extra, local, len }) => {
  const { W, H, V } = useStage();
  const pos = extra.posicao || 'canto-inferior-esquerdo'; const canto = pos.startsWith('canto');
  const n = lim(Math.round(extra.barras || (canto ? 12 : 32)), 4, 64);
  const w = canto ? W * (V ? 0.36 : 0.18) * (extra.tamanho || 1) : W * (V ? 0.84 : 0.62) * (extra.tamanho || 1);
  const h = canto ? H * (V ? 0.05 : 0.08) * (extra.tamanho || 1) : H * (V ? 0.06 : 0.1) * (extra.tamanho || 1);
  const m = W * 0.045;
  const x = pos === 'canto-inferior-direito' ? W - m - w : pos === 'canto-inferior-esquerdo' ? m : (W - w) / 2;
  const y = pos === 'topo' ? H * (V ? 0.14 : 0.06) : H - h - (V ? H * 0.3 : canto ? H * 0.06 : H * 0.05);
  const entra = anticipate(local, 0, 12); const sai = interpolate(local, [len - 8, len], [0, 1], clamp);
  const cor = color(extra.cor, C.yellow);
  return (
    <div data-onda-extra={pos} style={{ position: 'absolute', left: x, top: y, width: w, height: h, transformOrigin: '50% 100%', transform: `scaleY(${lim(entra, 0, 1.1) * (1 - sai)})`, opacity: 1 - sai, pointerEvents: 'none', zIndex: 950 }}>
      <NivelVoz n={n}>{niveis => <DesenhoOnda niveis={niveis} w={w} h={h} estilo={extra.estilo || 'barras'} cor={cor} />}</NivelVoz>
    </div>
  );
};

/**
 * Cena `vozNarrador`: a voz em destaque. O personagem do projeto (ou um PNG `midia`) fica à frente com contraluz; atrás dele,
 * uma onda quadrada gigante reage à narração (espelhada pelo meio da tela por padrão), em 2.5D: a onda distante anda menos que
 * o personagem, a câmera empurra devagar e respira com a voz (o volume médio dá um leve soco de escala). Texto neon opcional
 * em cima. Para trechos de fala sem imagem forte, abertura com a voz do narrador, opinião e chamadas diretas ao público.
 */
export const VozNarrador: React.FC<Base & { estilo?: EstiloOnda; cor?: string; texto?: string; midia?: string; humor?: string; pose?: string; fundo?: Bg; tom?: string; barras?: number }> = ({ len, estilo = 'espelhada', cor, texto, midia, humor = 'determinado', pose, fundo = 'gradiente', tom = '#1a0b3a', barras }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const has = useHasPersonagem(); const png = useAsset(midia);
  const luz = color(cor, C.yellow);
  const n = lim(Math.round(barras || (V ? 18 : 36)), 6, 64);
  const entra = anticipate(f, 0, 18); const push = 1 + interpolate(f, [0, len], [0, 0.08], { ...clamp, easing: ease });
  const ondaW = W * (V ? 0.96 : 0.92); const ondaH = H * (estilo === 'espelhada' ? (V ? 0.42 : 0.7) : (V ? 0.3 : 0.5));
  const ph = H * (V ? 0.52 : 0.76); const chao = H * (V ? 0.86 : 1.02);
  const textoK = texto ? pop(f, 10, 12) : 0;
  return (
    <NivelVoz n={Math.ceil(n / 2)}>{metade => {
      // Simétrica: graves no meio (atrás do personagem), agudos nas bordas.
      const niveis = Array.from({ length: n }, (_, i) => metade[Math.min(metade.length - 1, Math.floor(Math.abs(i - (n - 1) / 2)))]);
      const media = niveis.reduce((a, b) => a + b, 0) / n; const bate = 1 + media * 0.025;
      return (
        <AbsoluteFill style={{ overflow: 'hidden', background: C.ink }}>
          <AbsoluteFill style={{ transform: `scale(${(1.1 * (1 + (push - 1) * 0.3)).toFixed(4)})` }}><Background kind={fundo} tint={tom} /></AbsoluteFill>
          <AbsoluteFill style={{ background: `radial-gradient(ellipse 55% 60% at 50% 55%, ${luz}${Math.round(30 + media * 60).toString(16).padStart(2, '0')}, transparent 70%)` }} />
          {/* Onda ao fundo (plano distante): anda menos que o personagem. */}
          <AbsoluteFill style={{ transform: `scale(${(push * bate).toFixed(4)})`, transformOrigin: '50% 55%' }}>
            <div style={{ position: 'absolute', left: (W - ondaW) / 2, top: estilo === 'espelhada' ? H * 0.55 - ondaH / 2 : chao - ondaH - H * (V ? 0.12 : 0.1), opacity: lim(entra * 1.4, 0, 1), transform: `scaleY(${lim(entra, 0, 1.08).toFixed(3)})`, transformOrigin: '50% 50%' }}>
              <DesenhoOnda niveis={niveis} w={ondaW} h={ondaH} estilo={estilo} cor={luz} />
            </div>
          </AbsoluteFill>
          {/* Personagem à frente (plano próximo). */}
          <AbsoluteFill style={{ transform: `scale(${(1 + (push - 1) * 1.6).toFixed(4)}) translateY(${((1 - lim(entra, 0, 1)) * H * 0.3).toFixed(1)}px)`, transformOrigin: '50% 100%' }}>
            {png
              ? <div style={{ position: 'absolute', left: W / 2 - (ph * (png.w && png.h ? png.w / png.h : 0.6)) / 2, top: chao - ph, width: ph * (png.w && png.h ? png.w / png.h : 0.6), height: ph, filter: rimLight(luz, ph) }}><Img src={png.src} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%' }} /></div>
              : has ? <div style={{ position: 'absolute', inset: 0, filter: `drop-shadow(0 0 ${(ph * 0.02).toFixed(1)}px ${luz}) drop-shadow(0 ${(ph * 0.03).toFixed(1)}px ${(ph * 0.04).toFixed(1)}px rgba(0,0,0,.6))` }}><PersonagemPose pose={pose} humor={humor} height={ph} cx={W / 2} bottom={chao} seed="voz" /></div>
              : null}
          </AbsoluteFill>
          {texto && <div style={{ position: 'absolute', left: W * 0.06, right: W * 0.06, top: H * (V ? 0.1 : 0.07), textAlign: 'center', transform: `scale(${textoK.toFixed(3)})` }}><TextoBrilho size={fit(texto, W * 0.86, V ? 150 : 150, 2)} luz={luz} brilho={0.9 + media * 0.5}>{texto}</TextoBrilho></div>}
          <LuzCinema de="cima" luz={luz} forca={0.65} halftone />
        </AbsoluteFill>
      );
    }}</NivelVoz>
  );
};

export const SCENES_ONDA: Record<string, React.FC<any>> = { vozNarrador: VozNarrador };
