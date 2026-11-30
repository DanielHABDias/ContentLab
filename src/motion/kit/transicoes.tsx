import React, { useId } from 'react';
import { AbsoluteFill, interpolate, random, useCurrentFrame } from 'remotion';
import { C, ease } from './fx';
import { Background, Base, Media, clamp, color, useAsset, useStage } from './stage';

/**
 * Transições orgânicas entre DUAS mídias (`cena` → `proxima`): líquido, onda e fumaça, todas de formas redondas.
 * A máscara é SVG (clipPath ou ruído de turbulência), sem cortina reta nem quadrados.
 */
type Plano = { midia?: string; inicio?: number };
type Props = Base & { cena: Plano; proxima: Plano; cor?: string; tom?: string };

/** Mídia de um lado da transição; sem mídia, um fundo de meio-tom colorido (nunca tela preta). */
const PlanoMidia: React.FC<{ plano?: Plano; len: number; tint: string; motion: 'entrar' | 'sair' }> = ({ plano, len, tint, motion }) => {
  const asset = useAsset(plano?.midia);
  return asset ? <Media asset={asset} len={len} motion={motion} inicio={plano?.inicio} /> : <Background kind="meio-tom" tint={tint} />;
};

/** id estável e válido para url(#...). */
const useSvgId = (prefix: string) => `${prefix}-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

/** Contorno fechado de blob: raio modulado por senos que ondulam no tempo. */
const blobPath = (cx: number, cy: number, r: number, f: number, seed: string, wobble = 1) => {
  const a1 = random(`${seed}a`) * 6; const a2 = random(`${seed}b`) * 6;
  const pts = Array.from({ length: 96 }, (_, i) => {
    const th = (i / 96) * Math.PI * 2;
    const rr = r * (1 + wobble * (0.11 * Math.sin(3 * th + f / 6 + a1) + 0.06 * Math.sin(5 * th - f / 4 + a2) + 0.03 * Math.sin(9 * th + f / 3)));
    return `${(cx + Math.cos(th) * rr).toFixed(1)},${(cy + Math.sin(th) * rr).toFixed(1)}`;
  });
  return `M${pts.join(' L')} Z`;
};

/**
 * Transição líquida: uma bolha de líquido nasce num ponto, ondula e se espalha até cobrir a tela; uma borda de cor (`cor`)
 * escorre um pouco à frente e, por dentro, aparece a próxima mídia. Gotas satélites antecipam a expansão.
 */
export const TransicaoLiquida: React.FC<Props & { origem?: 'centro' | 'esquerda' | 'direita' | 'baixo' }> = ({ len, cena, proxima, cor, tom, origem = 'centro' }) => {
  const f = useCurrentFrame(); const { W, H } = useStage(); const id = useSvgId('liq');
  const fill = color(cor, C.yellow);
  const [ox, oy] = origem === 'esquerda' ? [W * 0.12, H * 0.6] : origem === 'direita' ? [W * 0.88, H * 0.4] : origem === 'baixo' ? [W * 0.5, H * 0.95] : [W / 2, H / 2];
  const far = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => Math.hypot(x - ox, y - oy)));
  const p = interpolate(f, [len * 0.08, len * 0.82], [0, 1], { ...clamp, easing: ease });
  const r = p * far * 1.12; const wob = 1 - p * 0.6;
  const rim = r + Math.max(18, Math.min(W, H) * 0.05) * (1 - p * 0.5);
  const drops = Array.from({ length: 7 }, (_, i) => {
    const th = random(`dg${i}`) * Math.PI * 2; const d = rim * (1.1 + random(`dd${i}`) * 0.35); const s = Math.min(W, H) * (0.02 + random(`ds${i}`) * 0.035) * Math.min(1, p * 4) * (1 - p);
    return { x: ox + Math.cos(th) * d, y: oy + Math.sin(th) * d, s };
  });
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <PlanoMidia plano={cena} len={len} tint={tom || 'azul'} motion="entrar" />
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0 }}>
        <defs><clipPath id={id} clipPathUnits="userSpaceOnUse"><path d={blobPath(ox, oy, Math.max(0, r), f, 'liq-in', wob)} /></clipPath></defs>
        {p > 0 && <path d={blobPath(ox, oy, rim, f + 7, 'liq-rim', wob)} fill={fill} />}
        {drops.map((d, i) => d.s > 0.5 && <circle key={i} cx={d.x} cy={d.y} r={d.s} fill={fill} />)}
        {p > 0 && <path d={blobPath(ox, oy, rim * 0.985, f + 7, 'liq-rim', wob)} fill="none" stroke="rgba(255,255,255,.55)" strokeWidth={Math.max(3, W / 400)} />}
      </svg>
      {p > 0 && <AbsoluteFill style={{ clipPath: `url(#${id})` }}><PlanoMidia plano={proxima} len={len} tint={tom || 'vermelho'} motion="sair" /></AbsoluteFill>}
    </AbsoluteFill>
  );
};

/** x da borda da onda na altura y: duas senoides em movimento sobre a frente que avança. */
const ondaX = (front: number, y: number, f: number, A: number, H: number) => front + A * Math.sin((y / H) * Math.PI * 3 + f / 4) + A * 0.45 * Math.sin((y / H) * Math.PI * 7 - f / 3);

/**
 * Transição em onda: uma borda senoidal varre a tela da esquerda para a direita (ou de baixo para cima no vertical),
 * com uma faixa de espuma branca e bolhas na crista; atrás dela fica a próxima mídia.
 */
export const TransicaoOnda: React.FC<Props> = ({ len, cena, proxima, cor, tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage(); const id = useSvgId('onda');
  // No vertical a onda sobe: desenhamos na horizontal num sistema girado (L = comprimento da varredura, S = lado).
  const L = V ? H : W; const S = V ? W : H;
  const A = S * 0.05;
  const p = interpolate(f, [len * 0.06, len * 0.88], [0, 1], { ...clamp, easing: (t: number) => 0.3 * t + 0.7 * ease(t) });
  const front = interpolate(p, [0, 1], [-A * 3, L + A * 3]);
  const steps = 48; const ys = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * S);
  const pt = (x: number, y: number) => (V ? `${y.toFixed(1)},${(H - x).toFixed(1)}` : `${x.toFixed(1)},${y.toFixed(1)}`);
  const edge = (shift: number, phase: number) => ys.map(y => pt(ondaX(front + shift, y, f + phase, A, S), y));
  const behind = `M${pt(-10, 0)} L${edge(0, 0).join(' L')} L${pt(-10, S)} Z`;
  const foam = `M${edge(A * 0.9, 5).join(' L')} L${edge(-A * 0.2, 0).reverse().join(' L')} Z`;
  const bubbles = Array.from({ length: 26 }, (_, i) => {
    const y = random(`by${i}`) * S; const off = A * (0.6 + random(`bo${i}`) * 1.6) + Math.sin(f / 5 + i) * A * 0.2;
    const r = S * (0.006 + random(`br${i}`) * 0.014) * (0.6 + 0.4 * Math.sin(f / 7 + i * 2));
    const [x, yy] = pt(ondaX(front, y, f, A, S) + off, y).split(',').map(Number);
    return { x, y: yy, r };
  });
  const water = color(cor, C.blue);
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <PlanoMidia plano={cena} len={len} tint={tom || 'amarelo'} motion="entrar" />
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0 }}>
        <defs><clipPath id={id} clipPathUnits="userSpaceOnUse"><path d={behind} /></clipPath></defs>
        <path d={`M${pt(-10, 0)} L${edge(A * 0.5, 3).join(' L')} L${pt(-10, S)} Z`} fill={water} opacity={0.75} />
      </svg>
      <AbsoluteFill style={{ clipPath: `url(#${id})` }}><PlanoMidia plano={proxima} len={len} tint={tom || 'azul'} motion="sair" /></AbsoluteFill>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0 }}>
        <path d={foam} fill="#fff" opacity={0.85} />
        {bubbles.map((b, i) => <circle key={i} cx={b.x} cy={b.y} r={Math.max(1, b.r)} fill="#fff" opacity={0.75} />)}
      </svg>
    </AbsoluteFill>
  );
};

/**
 * Transição de fumaça: nuvens de turbulência (feTurbulence) entram rolando, encobrem a cena e, ao se desfazer
 * em bordas arredondadas, revelam a próxima mídia. A fumaça é colorida (`cor`, padrão grafite arroxeado), nunca preta chapada.
 */
export const TransicaoFumaca: React.FC<Props> = ({ len, cena, proxima, cor, tom }) => {
  const f = useCurrentFrame(); const { W, H } = useStage(); const id = useSvgId('fumo');
  const mid = len * 0.5;
  // Densidade: sobe até cobrir no meio e depois se desfaz (offset do limiar alfa do ruído).
  const dens = interpolate(f, [0, mid - 3, mid + 3, len * 0.95], [-2.2, 2.6, 2.6, -2.4], { ...clamp, easing: ease });
  const smoke = color(cor, '#3a3046');
  const rgb = [1, 3, 5].map(i => parseInt(smoke.slice(i, i + 2), 16) / 255);
  const darken = interpolate(f, [0, mid], [0, 0.35], clamp) * (f < mid ? 1 : 0);
  const showNext = f >= mid;
  const layer = (k: number, freq: number, speed: number, alphaGain: number) => (
    <g transform={`translate(${-f * speed * (k ? -1 : 1)} ${Math.sin(f / 30 + k) * 20}) scale(${1 + f * 0.0015})`}>
      <rect x={-W * 0.4} y={-H * 0.4} width={W * 1.8} height={H * 1.8} filter={`url(#${id}-${k})`} />
      <defs>
        <filter id={`${id}-${k}`} x={-W * 0.4} y={-H * 0.4} width={W * 1.8} height={H * 1.8} filterUnits="userSpaceOnUse">
          <feTurbulence type="fractalNoise" baseFrequency={freq} numOctaves={4} seed={k * 7 + 3} />
          <feColorMatrix type="matrix" values={`0 0 0 0 ${rgb[0]} 0 0 0 0 ${rgb[1]} 0 0 0 0 ${rgb[2]} ${alphaGain} 0 0 0 ${dens - alphaGain * 0.5}`} />
          <feGaussianBlur stdDeviation={6} />
        </filter>
      </defs>
    </g>
  );
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <AbsoluteFill style={{ opacity: showNext ? 0 : 1, filter: `brightness(${1 - darken})` }}><PlanoMidia plano={cena} len={len} tint={tom || 'azul'} motion="entrar" /></AbsoluteFill>
      {showNext && <AbsoluteFill><PlanoMidia plano={proxima} len={len} tint={tom || 'vermelho'} motion="sair" /></AbsoluteFill>}
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0 }}>
        {layer(0, 0.0045, 1.4, 3.2)}
        {layer(1, 0.009, 2.2, 2.6)}
      </svg>
    </AbsoluteFill>
  );
};

export const SCENES_TRANSICOES: Record<string, React.FC<any>> = { transicaoLiquida: TransicaoLiquida, transicaoOnda: TransicaoOnda, transicaoFumaca: TransicaoFumaca };
