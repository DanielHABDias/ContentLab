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

/**
 * Raios ondulados (referência do criador): 16 raios que afinam até o centro, com bordas fluidas que ondulam enquanto o conjunto gira,
 * e o centro mais claro (vinheta invertida). Desenhado num canvas com pixel pequeno, só para dar um leve ar de pixel art.
 */
export const Espiral: React.FC<{ color?: string; bg?: string; arms?: number; wave?: number; speed?: number; pixel?: number }> = ({ color = C.ink, bg = C.yellow, arms = 16, wave = 0.2, speed = 0.9, pixel = 4 }) => {
  const frame = useCurrentFrame(); const { width, height } = useVideoConfig();
  const ref = React.useRef<HTMLCanvasElement>(null);
  const cols = Math.ceil(width / pixel); const rows = Math.ceil(height / pixel);
  React.useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d'); if (!ctx) return;
    const rgb = ctx.createImageData(cols, rows); const data = rgb.data;
    const hex = (value: string) => { const h = /^#[0-9a-f]{6}$/i.test(value) ? value.slice(1) : '0B0B10'; return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
    const dark = hex(color); const rot = (frame * speed * Math.PI) / 180; const t = frame / 14; const reach = Math.hypot(width, height) / 2;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const dx = (x + 0.5 - cols / 2) * pixel; const dy = (y + 0.5 - rows / 2) * pixel; const r = Math.hypot(dx, dy); const k = r / reach;
      // A fronteira de cada raio oscila com o raio e o tempo: o raio se curva como um fluido.
      const bend = wave * Math.sin(k * 7 - t) * Math.min(1, k * 1.6) + 0.08 * Math.sin(k * 3.2 + t * 0.6);
      const phase = (((Math.atan2(dy, dx) - rot + bend) / ((Math.PI * 2) / arms)) % 1 + 1) % 1;
      const edge = Math.min(Math.abs(phase - 0.5), phase < 0.5 ? phase : 1 - phase);
      const stripe = phase < 0.5 ? Math.min(1, edge * 14 * (0.3 + k)) : 0;
      const light = Math.max(0, 1 - k * 1.5) * 0.55; // centro mais claro
      const amount = stripe * 0.62 * (1 - light);
      const i = (y * cols + x) * 4; data[i] = dark[0]; data[i + 1] = dark[1]; data[i + 2] = dark[2]; data[i + 3] = Math.round(255 * amount);
    }
    ctx.putImageData(rgb, 0, 0);
  }, [frame, cols, rows, color, arms, wave, speed, width, height, pixel]);
  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at center, rgba(255,255,255,.55), rgba(255,255,255,0) 55%), ${bg}`, overflow: 'hidden' }}>
      <canvas ref={ref} width={cols} height={rows} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', imageRendering: 'pixelated' }} />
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

/**
 * Vinheta de cinema: cantos escuros em volta (radial, luz no centro) mais uma sombra que sobe de baixo para cima
 * nos primeiros quadros. `forca` (0–1) escurece as bordas; `baixo` (0–1) a sombra inferior; `sobe` (quadros) a subida.
 */
export const VinhetaCinema: React.FC<{ forca?: number; baixo?: number; sobe?: number; centro?: string }> = ({ forca = 0.88, baixo = 0.85, sobe = 22, centro = '50% 45%' }) => {
  const f = useCurrentFrame();
  const rise = sobe > 0 ? interpolate(f, [0, sobe], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease }) : 1;
  const k = (v: number) => Math.max(0, Math.min(1, v)).toFixed(3);
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse at ${centro}, rgba(0,0,0,0) 36%, rgba(0,0,0,${k(forca * 0.55)}) 70%, rgba(0,0,0,${k(forca)}) 100%)` }} />
      <div data-vinheta="baixo" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${46 * rise}%`, background: `linear-gradient(to top, rgba(0,0,0,${k(baixo)}) 0%, rgba(0,0,0,${k(baixo * 0.55)}) 38%, rgba(0,0,0,0) 100%)` }} />
    </AbsoluteFill>
  );
};

/**
 * Vinheta por tipo de obra: desenho e animação (frames coloridos e chapados) pedem bordas mais suaves que filme e série,
 * para o preto ficar em volta sem apagar a cor. Devolve a força dos cantos (`forca`) e da sombra de baixo (`baixo`).
 * Um número em `vinheta` (0–1) manda nos cantos e a sombra de baixo acompanha.
 */
export const VINHETA_OBRA: Record<string, { forca: number; baixo: number }> = { desenho: { forca: 0.42, baixo: 0.4 }, filme: { forca: 0.8, baixo: 0.7 }, serie: { forca: 0.8, baixo: 0.7 } };
export const vinhetaObra = (obra?: string, vinheta?: number) => {
  if (typeof vinheta === 'number' && Number.isFinite(vinheta)) { const v = Math.max(0, Math.min(1, vinheta)); return { forca: v, baixo: v * 0.88 }; }
  return VINHETA_OBRA[obra || ''] || { forca: 0.62, baixo: 0.55 };
};

/** Hex de alfa (0–1) para sufixar uma cor #RRGGBB. */
const alpha = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');

/**
 * Luz de cinema com meio-tom (camada compartilhada das cenas planas): uma luz-chave direcional na cor `luz` vinda de um lado,
 * contraluz fino (rim) na borda iluminada, sombra em pontos de halftone (a HQ) no lado oposto e a vinheta de cinema.
 * `flashes` são quadros em que um clarão curto estala (trocas de beat). Fica por cima do conteúdo, sem capturar cliques.
 * `de`: lado da luz (esquerda, direita, cima). `forca` (0–1) escala luz e sombra. `obra` (desenho, filme, serie) escolhe a vinheta pela regra `vinhetaObra`. Os pontos de halftone ficam desligados: esta camada vai por cima do texto e nada que fica na frente (texto, personagem) leva halftone; só o fundo.
 */
export const LuzCinema: React.FC<{ luz?: string; de?: 'esquerda' | 'direita' | 'cima'; forca?: number; halftone?: boolean; vinheta?: number; baixo?: number; obra?: string; sobe?: number; flashes?: number[]; respirar?: boolean }> = ({ luz = '#FFE9C2', de = 'esquerda', forca = 1, halftone = false, vinheta: vinhetaPedida, baixo: baixoPedido, obra, sobe = 18, flashes = [], respirar = true }) => {
  const f = useCurrentFrame(); const { width: W, height: H } = useVideoConfig();
  // Sem `vinheta`/`baixo`, a força vem do tipo da obra (`obra`: desenho mais suave que filme e série; sem obra, 0,62 e 0,55).
  const padrao = vinhetaObra(obra); const vinheta = vinhetaPedida ?? padrao.forca; const baixo = baixoPedido ?? padrao.baixo;
  const light = /^#[0-9a-f]{6}$/i.test(luz) ? luz : '#FFE9C2';
  const k = Math.max(0, Math.min(1, forca)); const pulso = respirar ? 0.92 + 0.08 * Math.sin(f / 23) : 1;
  const origem = de === 'esquerda' ? '8% 22%' : de === 'direita' ? '92% 22%' : '50% -8%';
  const sombraDir = de === 'esquerda' ? 'to left' : de === 'direita' ? 'to right' : 'to top';
  const ponto = Math.max(9, Math.round(W / 120));
  const mask = `linear-gradient(${sombraDir}, #000 0%, rgba(0,0,0,.55) 38%, transparent 72%)`;
  const clarao = flashes.reduce((sum, at) => sum + interpolate(f - at, [0, 1, 6], [0, 0.4, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }), 0);
  const rim = de === 'cima' ? { left: 0, right: 0, top: 0, height: H * 0.012, background: `linear-gradient(to bottom, ${light}, transparent)` } : { top: 0, bottom: 0, [de]: 0, width: W * 0.006, background: `linear-gradient(to ${de === 'esquerda' ? 'right' : 'left'}, ${light}, transparent)` } as React.CSSProperties;
  return (
    <AbsoluteFill data-luz-cinema style={{ pointerEvents: 'none' }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 75% 85% at ${origem}, ${light}${alpha(0.34 * k * pulso)} 0%, ${light}${alpha(0.1 * k)} 42%, transparent 72%)`, mixBlendMode: 'screen' }} />
      {halftone && <AbsoluteFill data-halftone-luz style={{ backgroundImage: 'radial-gradient(rgba(0,0,0,.62) 34%, transparent 38%)', backgroundSize: `${ponto}px ${ponto}px`, backgroundPosition: `${ponto / 2}px ${ponto / 2}px`, WebkitMaskImage: mask, maskImage: mask, opacity: 0.5 * k, mixBlendMode: 'multiply' }} />}
      <div style={{ position: 'absolute', ...rim, opacity: 0.55 * k * pulso }} />
      <VinhetaCinema forca={vinheta} baixo={baixo} sobe={sobe} centro={de === 'cima' ? '50% 40%' : de === 'esquerda' ? '42% 45%' : '58% 45%'} />
      {clarao > 0 && <AbsoluteFill data-flash style={{ background: light, opacity: Math.min(0.6, clarao), mixBlendMode: 'screen' }} />}
    </AbsoluteFill>
  );
};


/** Intensidade de neon no quadro `f`: zumbido leve e, raramente, uma falha curta (determinística por `seed`). */
export const neonFlicker = (f: number, seed = '') => {
  const n = random(`neon-${seed}-${Math.floor(f / 2)}`);
  return (n > 0.965 ? 0.45 : n > 0.93 ? 0.78 : 1) * (0.95 + 0.05 * Math.sin(f * 0.9 + seed.length));
};

/**
 * Texto NEON em Anton: letras de uma cor só (núcleo branco-quente ou a própria cor da luz) com halo em várias
 * camadas de text-shadow na cor `luz` (saturada). Sem gradiente, sem varredura, sem extrusão e sem contorno.
 * `brilho` (0–1,5) é a intensidade do halo; `nucleo` escolhe a cor das letras; `piscar` liga a cintilação de neon.
 */
export const TextoBrilho: React.FC<{ children: React.ReactNode; size: number; luz?: string; brilho?: number; nucleo?: 'branco' | 'cor'; piscar?: boolean; style?: React.CSSProperties }> = ({ children, size, luz = C.yellow, brilho = 1, nucleo = 'branco', piscar = true, style }) => {
  const f = useCurrentFrame();
  const light = /^#[0-9a-f]{6}$/i.test(luz) ? luz : C.yellow;
  const k = Math.max(0, brilho) * (piscar ? neonFlicker(f, typeof children === 'string' ? children : '') : 1);
  const r = (v: number) => `${(size * v).toFixed(1)}px`;
  const halo = [`0 0 ${r(0.012)} rgba(255,255,255,${(0.9 * Math.min(1, k)).toFixed(2)})`, `0 0 ${r(0.03)} ${light}${alpha(k)}`, `0 0 ${r(0.07)} ${light}${alpha(0.9 * k)}`, `0 0 ${r(0.14)} ${light}${alpha(0.7 * k)}`, `0 0 ${r(0.26)} ${light}${alpha(0.45 * k)}`, `0 0 ${r(0.45)} ${light}${alpha(0.28 * k)}`];
  return (
    <div data-neon style={{ fontFamily: ANTON, fontSize: size, lineHeight: 0.95, textTransform: 'uppercase', letterSpacing: size * 0.012, whiteSpace: 'pre-line',
      color: nucleo === 'cor' ? light : '#FFF7E8', opacity: 0.55 + 0.45 * Math.min(1, k), textShadow: halo.join(', '), ...style }}>{children}</div>
  );
};

/** Painel HQ: borda de tinta, sombra sólida deslocada e leve rotação. */
export const Panel: React.FC<{ x: number; y: number; w: number; h: number; rotate?: number; bg?: string; children?: React.ReactNode; style?: React.CSSProperties }> = ({ x, y, w, h, rotate = 0, bg = C.paper, children, style }) => (
  <div style={{ position: 'absolute', left: x, top: y, width: w, height: h, background: bg, border: `8px solid ${C.ink}`, boxShadow: `14px 14px 0 ${C.ink}`, transform: `rotate(${rotate}deg)`, overflow: 'hidden', ...style }}>{children}</div>
);

/** Intensidade do filtro de TV: `leve` (0,35), `forte` (1) ou um número 0–1; `true` vale leve. */
export type NivelTV = boolean | 'leve' | 'normal' | 'forte' | 'sutil' | number;
export const intensidadeTV = (nivel: NivelTV | undefined) => nivel === true || nivel === 'leve' || nivel === 'normal' ? 0.35 : nivel === 'forte' ? 1 : typeof nivel === 'number' ? Math.max(0, Math.min(1, nivel)) : 0;
/** Filtro de cor da mídia na TV (só a mídia): contraste, saturação de tubo e um leve borrão proporcional ao quadro. */
export const tvFilter = (nivel: NivelTV | undefined, menor = 1080) => { const k = intensidadeTV(nivel); return k > 0 ? `contrast(${(1 + 0.28 * k).toFixed(2)}) saturate(${(1 + 0.12 * k).toFixed(2)}) brightness(${(1 - 0.08 * k).toFixed(2)}) blur(${(0.45 * k * menor / 1080).toFixed(2)}px)` : undefined; };

/**
 * TV de tubo por cima da mídia, aplicada UMA vez e proporcional à menor dimensão do quadro (igual em 16:9 e 9:16):
 * linhas de varredura suaves (gradiente senoidal, sem degrau duro que vira moiré quando a prévia reduz o vídeo), máscara
 * RGB de fósforo, borda curva escura com aberração colorida, banda de varredura que rola, ruído novo a cada quadro e
 * oscilação de brilho. `nivel`: `leve`, `forte` (cenas de filme, desenho e série) ou número 0–1.
 */
export const TelaTV: React.FC<{ nivel?: NivelTV }> = ({ nivel = 'leve' }) => {
  const f = useCurrentFrame(); const { width: W, height: H } = useVideoConfig();
  // Static, low-opacity scanlines: no travelling band, brightness filter or animated white trail.
  if (nivel === 'sutil') return <AbsoluteFill data-tela-tv="sutil" style={{ pointerEvents: 'none', background: 'radial-gradient(ellipse at center, transparent 75%, rgba(0,0,0,.12) 100%)' }}><AbsoluteFill data-tv-linhas style={{ backgroundImage: 'repeating-linear-gradient(to bottom, rgba(0,0,0,.07) 0px, transparent 2px, transparent 4px)' }} /></AbsoluteFill>;
  const k = intensidadeTV(nivel); if (k <= 0) return null;
  const u = Math.min(W, H) / 1080;
  const periodo = Math.max(3, Math.round(5 * u)); const fosforo = periodo * 1.5;
  const linhas = (0.22 + 0.34 * k).toFixed(3);
  const flicker = (0.03 + 0.05 * random(`tv-flicker-${f}`)) * k;
  const banda = ((f * 0.012) % 1.3 - 0.15) * H; const bandaH = H * 0.14;
  const seed = Math.floor(random(`tv-noise-${f}`) * 997);
  const borda = Math.min(W, H) * (0.08 + 0.1 * k);
  return (
    <AbsoluteFill data-tela-tv={k.toFixed(2)} style={{ pointerEvents: 'none', overflow: 'hidden' }}>
      <AbsoluteFill style={{ backgroundImage: `repeating-linear-gradient(to bottom, rgba(0,0,0,${linhas}) 0px, rgba(0,0,0,0) ${periodo * 0.5}px, rgba(0,0,0,${linhas}) ${periodo}px)` }} />
      <AbsoluteFill style={{ backgroundImage: `repeating-linear-gradient(to right, rgba(255,40,40,${(0.1 * k).toFixed(3)}) 0px, rgba(40,255,90,${(0.1 * k).toFixed(3)}) ${fosforo / 3}px, rgba(40,90,255,${(0.1 * k).toFixed(3)}) ${(fosforo * 2) / 3}px, rgba(255,40,40,${(0.1 * k).toFixed(3)}) ${fosforo}px)`, mixBlendMode: 'screen' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: banda, height: bandaH, background: `linear-gradient(to bottom, transparent, rgba(255,255,255,${(0.05 + 0.08 * k).toFixed(3)}), transparent)` }} />
      <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, opacity: 0.1 + 0.16 * k, mixBlendMode: 'overlay' }}>
        <filter id={`tv-ruido-${seed}`}><feTurbulence type="fractalNoise" baseFrequency={(0.9 / Math.max(0.5, u)).toFixed(3)} numOctaves="2" seed={seed} /><feColorMatrix type="saturate" values="0" /></filter>
        <rect width="100%" height="100%" filter={`url(#tv-ruido-${seed})`} />
      </svg>
      <AbsoluteFill style={{ boxShadow: `inset ${(borda * 0.1).toFixed(1)}px 0 ${(borda * 0.22).toFixed(1)}px rgba(255,0,60,${(0.3 * k).toFixed(2)}), inset ${(-borda * 0.1).toFixed(1)}px 0 ${(borda * 0.22).toFixed(1)}px rgba(0,200,255,${(0.3 * k).toFixed(2)})` }} />
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 75% 70% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,${(0.35 + 0.4 * k).toFixed(2)}) 100%)` }} />
      <AbsoluteFill style={{ background: `rgba(255,255,255,${flicker.toFixed(3)})`, mixBlendMode: 'soft-light' }} />
    </AbsoluteFill>
  );
};
