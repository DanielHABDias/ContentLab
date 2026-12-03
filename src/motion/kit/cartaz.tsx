import React from 'react';
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame, useVideoConfig } from 'remotion';
import { Img } from './stage';
import { VinhetaCinema } from './fx';
import { Faixas, LetrasQueda } from './cinema';
import { Background, Base, Bg, color, fit, useAsset, useStage } from './stage';
import { rimLight } from './personagens-png';

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export type CartazProps = Base & {
  personagem?: string; grupo?: string[]; titulo?: string; cor?: string; luz?: string; tom?: string; fundo?: Bg;
  foco?: { x: number; y: number }; aproximacao?: boolean; faixas?: boolean; flash?: boolean; atrasoLetra?: number; vinheta?: number;
};

/**
 * Abertura em cartaz de cinema (`apresentacaoPersonagem` com modo "cartaz"): até 10 PNGs sobre o degradê vermelho→preto,
 * o central à frente e mais claro. Clarão de exposição que cai em ~0,4 s; a palavra cai letra a letra ATRÁS do personagem
 * central (cor chapada, sem neon); a câmera se aproxima sem parar (parallax: laterais andam menos). Perto do fim a palavra
 * escurece e desce, as faixas de cinema entram e a câmera acelera até os olhos do central.
 */
export const ApresentacaoCartaz: React.FC<CartazProps> = ({ len, personagem, grupo = [], titulo = '', cor, luz: luzCartaz, tom, fundo = 'gradiente', foco = { x: 0.5, y: 0.16 }, aproximacao = true, faixas = true, flash = true, atrasoLetra = 0.08, vinheta = 0.8 }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig(); const { W, H, V } = useStage();
  const central = useAsset(personagem);
  const lados = grupo.slice(0, 9);
  // Tempos em fração do beat (a referência tem ~6,6 s): título em 22%, saída em 68%, mergulho até o fim.
  const tTitulo = Math.round(len * 0.22); const tSaida = Math.round(len * 0.68); const tFaixa = Math.round(len * 0.7);
  const push = interpolate(f, [0, tTitulo, tSaida], [1, 1.04, 1.15], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const mergulho = aproximacao ? interpolate(f, [tSaida, len], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  const escala = push * (1 + mergulho * (2.3 / 1.15 - 1));
  // Geometria do personagem central e do ponto dos olhos (alvo do mergulho).
  const ratio = central?.w && central?.h ? central.w / central.h : 0.62;
  const ph = H * (V ? 0.62 : 0.92); const pw = ph * ratio;
  const px = W / 2 - pw / 2; const py = H * (V ? 0.86 : 1.02) - ph;
  const olho = { x: px + foco.x * pw, y: py + foco.y * ph };
  const alvo = { x: W / 2 + (olho.x - W / 2) * mergulho, y: H / 2 + (olho.y - H / 2) * mergulho };
  const plano = (d: number): React.CSSProperties => {
    const s = 1 + (escala - 1) * d;
    return { position: 'absolute', inset: 0, transformOrigin: '0 0', transform: `translate(${(W / 2 - s * alvo.x).toFixed(1)}px, ${(H / 2 - s * alvo.y).toFixed(1)}px) scale(${s.toFixed(4)})` };
  };
  // Clarão de abertura: começa estourado e cai com ease-out.
  const clarao = flash ? interpolate(f, [0, Math.round(fps * 0.4)], [1, 0], { ...clamp, easing: Easing.out(Easing.cubic) }) : 0;
  const corTitulo = color(cor, '#F0901C');
  const luz = color(luzCartaz, '#FF6A3D');
  const acabamento: React.CSSProperties | undefined = luzCartaz ? {
    backgroundImage: `linear-gradient(180deg, #e6eee5 8%, ${corTitulo} 46%, #24392d 100%)`,
    backgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
    WebkitTextStroke: `${Math.max(1, W * 0.001)}px ${corTitulo}`,
    textShadow: 'none',
  } : undefined;
  const size = fit(titulo, W * 0.95, V ? 300 : H * 0.34, 1);
  const saida = interpolate(f, [tSaida - Math.round(fps * 0.3), tSaida], [0, 1], { ...clamp, easing: Easing.in(Easing.quad) });
  const entra = (i: number) => interpolate(f, [i * 2, i * 2 + 12], [0, 1], { ...clamp, easing: Easing.out(Easing.back(1.6)) });
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: color(tom, '#120000') }}>
      <div style={plano(0.25)}><div style={{ position: 'absolute', inset: '-10%' }}><Background kind={fundo} tint={tom} /></div></div>
      {/* Palavra atrás do personagem central (anda com o plano do meio). */}
      {titulo && f >= tTitulo && saida < 1 && <div style={plano(0.6)}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: H * (V ? 0.2 : 0.1), display: 'flex', justifyContent: 'center' }}>
          <LetrasQueda texto={titulo} size={size} cor={corTitulo} estiloLetra={acabamento} at={tTitulo} atraso={Math.max(1, Math.round(atrasoLetra * fps))} saida={saida} />
        </div>
      </div>}
      {/* Laterais: menores, mais escuros, andam menos (parallax). */}
      {lados.map((ref, i) => <Lateral key={i} ref_={ref} i={i} n={lados.length} W={W} H={H} V={V} f={f} entra={entra(i + 1)} estilo={plano(0.75)} />)}
      {central && <div style={plano(1)}>
        <div style={{ position: 'absolute', left: px, top: py, width: pw, height: ph, transformOrigin: '50% 100%', transform: `translateY(${((1 - entra(0)) * H * 0.08).toFixed(1)}px) scale(${(1 + Math.sin(f / 18) * 0.004).toFixed(4)})`, filter: `brightness(${(1.08 + clarao * 0.6).toFixed(2)}) ${rimLight(luz, ph)}` }}>
          <Img src={central.src} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%' }} />
        </div>
      </div>}
      {/* Poeira de luz na frente, mais rápida que tudo. */}
      <div style={plano(1.3)}>{Array.from({ length: 14 }, (_, k) => { const s = 5 + random(`cz-s${k}`) * 18; const x = random(`cz-x${k}`) * W + Math.sin(f / 40 + k) * 20; const y = H - ((random(`cz-y${k}`) + f * 0.003) % 1.1) * H; return <div key={k} style={{ position: 'absolute', left: x, top: y, width: s, height: s, borderRadius: '50%', background: luzCartaz ? luz : '#FFB070', opacity: 0.12 + random(`cz-o${k}`) * 0.2, filter: `blur(${(s / 3).toFixed(1)}px)` }} />; })}</div>
      <VinhetaCinema forca={vinheta} baixo={0.8} />
      {faixas && <Faixas progresso={(f - tFaixa) / Math.max(1, fps * 0.25)} />}
      {clarao > 0.01 && <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 45%, #FFF1E0, #FF6A4D 60%, #E3001B)', opacity: clarao, mixBlendMode: 'screen', pointerEvents: 'none' }} />}
    </AbsoluteFill>
  );
};

const Lateral: React.FC<{ ref_: string; i: number; n: number; W: number; H: number; V: boolean; f: number; entra: number; estilo: React.CSSProperties }> = ({ ref_, i, n, W, H, V, f, entra, estilo }) => {
  const png = useAsset(ref_);
  if (!png) return null;
  // Posições alternadas: esquerda, direita, mais para fora à esquerda, mais para fora à direita.
  const lado = i % 2 ? 1 : -1; const fila = Math.floor(i / 2); const filas = Math.max(1, Math.ceil(n / 2) - 1);
  const passo = Math.min(V ? 0.14 : 0.16, ((V ? 0.42 : 0.46) - (V ? 0.26 : 0.22)) / filas);
  const h = H * (V ? 0.48 : 0.74) * (1 - fila * Math.min(0.1, 0.34 / filas)); const w = h * (png.w && png.h ? png.w / png.h : 0.62);
  const cx = W / 2 + lado * W * ((V ? 0.26 : 0.22) + fila * passo);
  const base = H * (V ? 0.84 : 1.02) - fila * H * 0.03;
  return (
    <div style={estilo}>
      <div style={{ position: 'absolute', left: cx - w / 2, top: base - h, width: w, height: h, opacity: lim(entra * 1.4, 0, 1), transform: `translateX(${((1 - entra) * lado * W * 0.06).toFixed(1)}px) scale(${(1 + Math.sin(f / 21 + i) * 0.004).toFixed(4)})`, transformOrigin: '50% 100%', filter: `brightness(${0.62 - fila * 0.12}) saturate(.9) blur(${fila * 1.2}px) drop-shadow(0 0 ${(h * 0.02).toFixed(1)}px #E3001B)` }}>
        <Img src={png.src} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%' }} />
      </div>
    </div>
  );
};
