import React, { useEffect, useState } from 'react';
import { AbsoluteFill, continueRender, delayRender, interpolate, random, staticFile, useCurrentFrame, useVideoConfig, Easing } from 'remotion';

/** Paleta do kit: tinta, papel e as três cores HQ. */
export const C = { ink: '#0B0B10', paper: '#F2E8D5', yellow: '#F5C518', red: '#E63946', blue: '#2676E8', white: '#FFFFFF' };
export const ANTON = 'Anton, Impact, sans-serif';
export const ROUND = '"Arial Rounded MT Bold", "Nunito", "DejaVu Sans", sans-serif';

/** Carrega a Anton do public/ antes do primeiro frame. */
export const useAnton = () => {
  const [handle] = useState(() => delayRender('Anton'));
  useEffect(() => {
    // No navegador (prévia da aba Documentação) a página já pode ter carregado a Anton.
    if ([...document.fonts].some(face => face.family.replace(/["']/g, '') === 'Anton' && face.status === 'loaded')) { continueRender(handle); return; }
    const font = new FontFace('Anton', `url(${staticFile('brand/Anton-Regular.ttf')})`);
    font.load().then(loaded => { document.fonts.add(loaded); continueRender(handle); }).catch(() => continueRender(handle));
  }, [handle]);
};

/** Caminhos `public:<arquivo>` (pasta pública do editor) viram URLs do bundle via staticFile. */
export const resolvePublic = (value: unknown): any => typeof value === 'string' ? (value.startsWith('public:') ? staticFile(value.slice(7)) : value) : Array.isArray(value) ? value.map(resolvePublic) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolvePublic(v)])) : value;

export const ease = Easing.bezier(0.16, 1, 0.3, 1);
/**
 * Princípios de animação (Disney) do kit: toda entrada tem velocidade, passa do ponto e assenta.
 * `pop`: escala de 0 a 1 com estouro (1,22), recuo (0,94) e acomodação, em vez de uma subida lisa.
 */
export const pop = (frame: number, at: number, length = 8) => interpolate(frame - at, [0, length * 0.5, length * 0.75, length * 0.9, length], [0, 1.22, 0.94, 1.03, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.quad) });
/** `slide`: 0 a 1 com desaceleração e um leve estouro de ~6% antes de assentar (movimento que passa do ponto e volta). */
export const slide = (frame: number, at: number, length = 10) => interpolate(frame - at, [0, length * 0.7, length], [0, 1.06, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
/**
 * `anticipate`: movimento com antecipação. Recua ~12% para o lado contrário (pegar impulso), dispara com velocidade,
 * passa ~8% do destino e volta. Use em saltos, entradas e viradas que precisam de impacto. Retorna 0 → 1 (com -0,12 e 1,08 no caminho).
 */
export const anticipate = (frame: number, at: number, length = 14) => interpolate(frame - at, [0, length * 0.22, length * 0.62, length * 0.82, length], [0, -0.12, 1.08, 0.98, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) });

/** Texto de impacto com aberração cromática (vermelho/azul deslocados): conversa com o glitch do personagem do canal. */
export const Punch: React.FC<{ children: React.ReactNode; size: number; color?: string; split?: number; style?: React.CSSProperties }> = ({ children, size, color = C.white, split = 6, style }) => (
  <div style={{ fontFamily: ANTON, fontSize: size, lineHeight: 0.95, color, textTransform: 'uppercase', letterSpacing: size * 0.01, textShadow: `${split}px 0 0 rgba(230,57,70,.85), ${-split}px 0 0 rgba(38,118,232,.85), 0 ${size * 0.06}px 0 rgba(0,0,0,.55)`, ...style }}>{children}</div>
);

/** Grão de filme animado + vinheta + linhas de scan: a textura que une todas as cenas. */
export const Film: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <svg width="100%" height="100%" style={{ position: 'absolute', opacity: 0.16, mixBlendMode: 'overlay' }}>
        <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={frame % 12} /><feColorMatrix type="saturate" values="0" /></filter>
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
      <AbsoluteFill style={{ background: 'repeating-linear-gradient(to bottom, rgba(0,0,0,.10) 0px, rgba(0,0,0,.10) 1px, transparent 2px, transparent 4px)' }} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,.55) 100%)' }} />
    </AbsoluteFill>
  );
};

/** Campo de estrelas em deriva lenta (fundo dos textos "pensados", inspirado no RunnyIA). */
export const Stars: React.FC<{ speed?: number }> = ({ speed = 1 }) => {
  const frame = useCurrentFrame(); const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      {Array.from({ length: 90 }, (_, i) => {
        const x = random(`x${i}`) * width; const y = random(`y${i}`) * height; const z = 0.3 + random(`z${i}`) * 1.4;
        const drift = ((x + frame * speed * z * 1.4) % (width + 40)) - 20;
        return <div key={i} style={{ position: 'absolute', left: drift, top: y, width: z * 2.2, height: z * 2.2, borderRadius: 9, background: '#fff', opacity: 0.25 + 0.6 * Math.abs(Math.sin(frame / 20 + i)) * (z / 1.7) }} />;
      })}
    </AbsoluteFill>
  );
};

/** Espiral hipnótica (HQ): faixas em espiral de duas cores girando em torno do centro, com leve pulsar. */
export const Espiral: React.FC<{ color?: string; bg?: string; arms?: number; twist?: number; speed?: number }> = ({ color = C.ink, bg = C.yellow, arms = 12, twist = 0.0032, speed = 1.6 }) => {
  const frame = useCurrentFrame(); const { width, height } = useVideoConfig();
  // A square as wide as the frame's diagonal: rotating it never exposes a corner, in 16:9 or 9:16.
  const side = Math.ceil(Math.hypot(width, height)) + 4;
  const R = 1500; const steps = 48; const band = Math.PI / arms;
  const pulse = 1 + 0.035 * Math.sin(frame / 9);
  // Each stripe is bounded by two Archimedean curves (angle grows linearly with radius).
  const curve = (start: number, reverse = false) => {
    const pts = Array.from({ length: steps + 1 }, (_, j) => { const r = (j / steps) * R; const a = start + r * twist; return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`; });
    return reverse ? pts.reverse() : pts;
  };
  return (
    <AbsoluteFill style={{ background: bg, overflow: 'hidden' }}>
      <svg viewBox="-1000 -1000 2000 2000" width={side} height={side} style={{ position: 'absolute', left: '50%', top: '50%', transform: `translate(-50%, -50%) rotate(${frame * speed}deg) scale(${pulse})` }}>
        {Array.from({ length: arms }, (_, i) => { const a = (i / arms) * Math.PI * 2; return <polygon key={i} fill={color} points={[...curve(a), ...curve(a + band, true)].join(' ')} />; })}
      </svg>
      <AbsoluteFill style={{ background: `radial-gradient(circle at center, ${bg} 0%, ${bg} ${8 * pulse}%, transparent ${20 * pulse}%)` }} />
    </AbsoluteFill>
  );
};

/** Fundo de meio-tom (pontos) com cor base: a "página" HQ. */
export const Halftone: React.FC<{ bg?: string; dot?: string; size?: number; drift?: boolean }> = ({ bg = C.paper, dot = 'rgba(11,11,16,.13)', size = 22, drift = true }) => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{ background: bg, backgroundImage: `radial-gradient(${dot} 28%, transparent 30%)`, backgroundSize: `${size}px ${size}px`, backgroundPosition: drift ? `${frame * 0.6}px ${frame * 0.3}px` : '0 0' }} />;
};

/** Tremor de câmera que decai depois de um impacto. */
export const shake = (frame: number, hits: number[], power = 18) => {
  const amount = hits.reduce((sum, hit) => sum + (frame >= hit ? Math.exp(-(frame - hit) / 4) : 0), 0) * power;
  return `translate(${(random(`sx${frame}`) - 0.5) * amount}px, ${(random(`sy${frame}`) - 0.5) * amount}px)`;
};

/** Clarão branco curto nas trocas fortes. */
export const Flash: React.FC<{ at: number; length?: number; color?: string }> = ({ at, length = 4, color = '#fff' }) => {
  const frame = useCurrentFrame();
  const o = interpolate(frame - at, [0, 1, length], [0, 0.9, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return <AbsoluteFill style={{ background: color, opacity: o, pointerEvents: 'none' }} />;
};

/** Painel HQ: borda de tinta, sombra sólida deslocada e leve rotação. */
export const Panel: React.FC<{ x: number; y: number; w: number; h: number; rotate?: number; bg?: string; children?: React.ReactNode; style?: React.CSSProperties }> = ({ x, y, w, h, rotate = 0, bg = C.paper, children, style }) => (
  <div style={{ position: 'absolute', left: x, top: y, width: w, height: h, background: bg, border: `8px solid ${C.ink}`, boxShadow: `14px 14px 0 ${C.ink}`, transform: `rotate(${rotate}deg)`, overflow: 'hidden', ...style }}>{children}</div>
);

/** Mídia vista numa TV: `forte` (cenas de filme) escurece, dessatura e borra a imagem, e as camadas de {@link TelaTV} deixam as linhas, a máscara e o ruído bem visíveis. */
export const tvFilter = (nivel: 'normal' | 'forte') => nivel === 'forte' ? 'contrast(1.22) saturate(.78) brightness(.9) blur(.7px)' : undefined;

/**
 * Efeito de TV de tubo por cima da mídia. `normal` = linhas leves e vinheta (padrão do kit).
 * `forte` = linhas marcadas, máscara RGB, aberração cromática nas bordas, banda de varredura rolando,
 * oscilação de brilho e ruído novo a cada quadro: serve para trechos de filme, série e gravações antigas.
 */
export const TelaTV: React.FC<{ nivel?: 'normal' | 'forte' }> = ({ nivel = 'normal' }) => {
  const f = useCurrentFrame();
  if (nivel === 'normal') return <AbsoluteFill style={{ background: 'repeating-linear-gradient(to bottom, rgba(0,0,0,.18) 0 2px, transparent 2px 5px)', boxShadow: 'inset 0 0 120px rgba(0,0,0,.8)' }} />;
  const flicker = 0.05 + 0.05 * random(`tv-flicker-${f}`);
  const band = ((f * 6) % 1400) - 200;
  const seed = Math.floor(random(`tv-noise-${f}`) * 997);
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <AbsoluteFill style={{ background: 'repeating-linear-gradient(to bottom, rgba(0,0,0,.42) 0 2px, transparent 2px 4px)' }} />
      <AbsoluteFill style={{ background: 'repeating-linear-gradient(to right, rgba(255,0,0,.09) 0 1px, rgba(0,255,0,.09) 1px 2px, rgba(0,80,255,.09) 2px 3px)', mixBlendMode: 'screen' }} />
      <AbsoluteFill style={{ boxShadow: 'inset 12px 0 26px rgba(255,0,60,.28), inset -12px 0 26px rgba(0,200,255,.28), inset 0 0 190px rgba(0,0,0,.92)' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: band, height: 140, background: 'linear-gradient(to bottom, transparent, rgba(255,255,255,.1), transparent)' }} />
      <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, opacity: 0.2, mixBlendMode: 'overlay' }}>
        <filter id={`tv-ruido-${seed}`}><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={seed} /><feColorMatrix type="saturate" values="0" /></filter>
        <rect width="100%" height="100%" filter={`url(#tv-ruido-${seed})`} />
      </svg>
      <AbsoluteFill style={{ background: `rgba(255,255,255,${flicker})`, mixBlendMode: 'soft-light' }} />
    </AbsoluteFill>
  );
};
