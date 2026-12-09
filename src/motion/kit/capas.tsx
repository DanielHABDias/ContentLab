import React from 'react';
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame, useVideoConfig } from 'remotion';
import { Img } from './stage';
import { ANTON, C, LuzCinema, Punch, VinhetaCinema, anticipate, shake } from './fx';
import { CameraQuadro, CameraSpec, resolverCamera } from './cinema';
import { Background, Base, Bg, Media, color, fit, useAsset, useStage } from './stage';

/**
 * Cenas de moldura (referência SBJRUVkdHyA): o personagem ou a cena da obra dentro de uma capa/painel de HQ ou de uma
 * polaroide, e o mural de polaroides visto de cima. A mídia continua sendo a base; a moldura só dá o contexto.
 */

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const isPng = (src?: string) => Boolean(src && /\.png($|\?)|demo-personagem|recorte/i.test(src));

/** Clipe de papel visto de cima (cinza fosco, com sombra curta). */
const Clipe: React.FC<{ w: number; style?: React.CSSProperties }> = ({ w, style }) => (
  <svg viewBox="0 0 40 100" width={w} height={w * 2.5} style={{ position: 'absolute', overflow: 'visible', filter: `drop-shadow(${w * 0.08}px ${w * 0.12}px ${w * 0.08}px rgba(0,0,0,.45))`, ...style }}>
    <path d="M12 92 L12 18 C12 8 28 8 28 18 L28 78 C28 86 18 86 18 78 L18 26" fill="none" stroke="#8d929c" strokeWidth="5" strokeLinecap="round" />
    <path d="M12 92 L12 18 C12 8 28 8 28 18 L28 78" fill="none" stroke="#d5d9e0" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

type Moldura = 'capa' | 'painel' | 'polaroide';

/**
 * Capa de quadrinho: a mídia (foto, cena ou PNG recortado) vira a arte de uma capa de HQ com logotipo, número e selo,
 * de um painel com legenda ou de uma polaroide com fita. A capa cai com antecipação e assenta com overshoot; um reflexo
 * varre o papel; a câmera nunca para. Com `camera`, `rosto` é um ponto da capa (frações) e o preset zoomRosto começa
 * no rosto e abre até a capa inteira. PNG com `vazar` estoura a moldura por cima, com a cabeça na frente do logotipo.
 */
export const CapaQuadrinho: React.FC<Base & { midia: string; moldura?: Moldura; logo?: string; numero?: string; selo?: string; cor?: string; inclinacao?: number; camera?: CameraSpec; textoLateral?: string; vazar?: boolean; inicio?: number; fundo?: Bg; tom?: string }> = ({ len, midia, moldura = 'capa', logo, numero, selo, cor, inclinacao = -4, camera, textoLateral, vazar, inicio, fundo = 'gradiente', tom }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig(); const { W, H, V } = useStage();
  const asset = useAsset(midia);
  const png = vazar ?? (asset?.kind === 'image' && (asset.alfa ?? isPng(asset.src)));
  const tinta = color(cor, '#E3001B');
  // Geometria: capa 2:3 (polaroide quase quadrada), deslocada para dar espaço ao texto lateral.
  const ratio = moldura === 'polaroide' ? 0.84 : moldura === 'painel' ? 0.78 : 0.66;
  const ch = V ? Math.min(H * 0.56, (W * 0.8) / ratio) : H * 0.82; const cw = ch * ratio;
  const cx = V ? W / 2 : textoLateral ? W * 0.33 : W / 2; const cy = V ? H * 0.42 : H * 0.5;
  const giro = lim(inclinacao, -8, 8);
  const entra = anticipate(f, 2, 18);
  const rot = giro + (1 - entra) * 9;
  const y = (1 - entra) * H * 0.12;
  const sombra = lerp(0.2, 1, lim(entra, 0, 1));
  const reflexo = interpolate(f, [len * 0.25, len * 0.55], [-0.4, 1.4], clamp);
  const borda = moldura === 'polaroide' ? cw * 0.06 : moldura === 'painel' ? Math.max(6, cw * 0.022) : cw * 0.03;
  const base = moldura === 'polaroide' ? cw * 0.22 : borda;
  const arte = { left: borda, top: moldura === 'capa' ? ch * 0.17 : borda, width: cw - borda * 2, height: ch - (moldura === 'capa' ? ch * 0.17 : borda) - base };
  const logoSize = logo ? fit(logo, cw * 0.9, moldura === 'capa' ? ch * 0.13 : moldura === 'polaroide' ? base * 0.55 : ch * 0.07, 1) : 0;
  // Câmera: o rosto é dado em frações da capa; o padrão é uma aproximação lenta e contínua.
  const spec: CameraSpec = camera ? { ...camera, rosto: camera.rosto ? { x: (cx - cw / 2 + camera.rosto.x * cw) / W, y: (cy - ch / 2 + camera.rosto.y * ch) / H } : undefined } : { de: { x: cx / W, y: 0.5, escala: 1 }, para: { x: cx / W, y: 0.5, escala: 1.06 }, easing: 'inOut', at: 0, ate: len / fps };
  // O texto lateral só entra quando a câmera já abriu (senão ele nasce fora do quadro).
  const tTexto = camera ? Math.max(14, Math.round(resolverCamera(spec, len / fps).ate * fps) - 4) : 14;
  const capa = (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      {asset && !png && <AbsoluteFill style={{ opacity: 0.45, filter: 'blur(28px) brightness(.45)' }}><Media asset={asset} len={len} motion="panoramica" inicio={inicio} /></AbsoluteFill>}
      <div data-capa={moldura} style={{ position: 'absolute', left: cx - cw / 2, top: cy - ch / 2, width: cw, height: ch, transform: `translateY(${y.toFixed(1)}px) rotate(${rot.toFixed(2)}deg)`, transformOrigin: '50% 90%' }}>
        {/* Sombra projetada (descola a capa do fundo; cresce quando ela assenta). */}
        <div style={{ position: 'absolute', inset: 0, transform: `translate(${cw * 0.03}px, ${ch * 0.035}px)`, background: 'rgba(0,0,0,.55)', filter: `blur(${(ch * 0.03 * (1.6 - sombra)).toFixed(1)}px)`, opacity: sombra }} />
        <div style={{ position: 'absolute', inset: 0, background: moldura === 'painel' ? '#fff' : moldura === 'polaroide' ? '#f7f5ef' : '#f4efe4', border: moldura === 'painel' ? `${borda}px solid ${C.ink}` : undefined, overflow: 'hidden' }}>
          <div style={{ position: 'absolute', ...arte, overflow: 'hidden', background: png ? tinta : C.ink }}>
            {png ? <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(0,0,0,.22) 28%, transparent 31%)', backgroundSize: `${cw * 0.035}px ${cw * 0.035}px` }} /> : <Media asset={asset} len={len} inicio={inicio} />}
            {png && <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 30%, rgba(255,255,255,.35), transparent 60%)` }} />}
          </div>
          {moldura === 'capa' && logo && <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: ch * 0.17, display: 'flex', alignItems: 'center', justifyContent: 'center', background: tinta }}>
            <span style={{ fontFamily: ANTON, fontSize: logoSize, lineHeight: 1, color: C.yellow, textTransform: 'uppercase', letterSpacing: logoSize * 0.02, textShadow: `${logoSize * 0.05}px ${logoSize * 0.05}px 0 ${C.ink}` }}>{logo}</span>
          </div>}
          {moldura === 'capa' && numero && <div style={{ position: 'absolute', right: borda, top: ch * 0.17 + borda * 0.5, background: '#fff', border: `${Math.max(3, cw * 0.008)}px solid ${C.ink}`, padding: `${ch * 0.006}px ${cw * 0.02}px`, fontFamily: ANTON, fontSize: ch * 0.035, color: C.ink }}>{numero}</div>}
          {moldura === 'painel' && logo && <div style={{ position: 'absolute', left: 0, top: 0, background: C.yellow, borderRight: `${borda}px solid ${C.ink}`, borderBottom: `${borda}px solid ${C.ink}`, padding: `${ch * 0.01}px ${cw * 0.04}px`, fontFamily: ANTON, fontSize: logoSize, color: C.ink, textTransform: 'uppercase' }}>{logo}</div>}
          {moldura === 'polaroide' && logo && <div style={{ position: 'absolute', left: borda, right: borda, bottom: 0, height: base, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: ANTON, fontSize: logoSize, color: C.ink, textTransform: 'uppercase', transform: 'rotate(-2deg)' }}>{logo}</div>}
          {/* Reflexo que varre o papel brilhante. */}
          <AbsoluteFill style={{ background: `linear-gradient(115deg, transparent ${(reflexo * 100 - 18).toFixed(0)}%, rgba(255,255,255,.28) ${(reflexo * 100).toFixed(0)}%, transparent ${(reflexo * 100 + 14).toFixed(0)}%)`, mixBlendMode: 'screen' }} />
        </div>
        {png && asset && <Img src={asset.src} style={{ position: 'absolute', left: arte.left - cw * 0.05, width: arte.width + cw * 0.1, bottom: base, height: ch * 1.04, objectFit: 'contain', objectPosition: '50% 100%', filter: `drop-shadow(0 ${ch * 0.012}px ${ch * 0.02}px rgba(0,0,0,.6))` }} />}
        {moldura === 'polaroide' && <div style={{ position: 'absolute', left: cw * 0.36, top: -ch * 0.04, width: cw * 0.28, height: ch * 0.08, background: 'rgba(240,232,200,.75)', transform: 'rotate(-4deg)', boxShadow: '0 2px 6px rgba(0,0,0,.25)' }} />}
        {moldura === 'capa' && selo && <div style={{ position: 'absolute', left: -cw * 0.08, bottom: ch * 0.08, width: cw * 0.34, height: cw * 0.34, transform: `rotate(-14deg) scale(${lim(interpolate(f, [16, 22, 26], [0, 1.2, 1], clamp), 0, 1.2)})`, display: 'flex', alignItems: 'center', justifyContent: 'center', clipPath: 'polygon(50% 0%, 61% 18%, 82% 10%, 79% 32%, 100% 40%, 84% 55%, 96% 75%, 73% 76%, 68% 98%, 50% 85%, 32% 98%, 27% 76%, 4% 75%, 16% 55%, 0% 40%, 21% 32%, 18% 10%, 39% 18%)', background: C.yellow }}>
          <span style={{ fontFamily: ANTON, fontSize: fit(selo, cw * 0.2, cw * 0.07, 3), color: C.ink, textAlign: 'center', lineHeight: 1, textTransform: 'uppercase', maxWidth: cw * 0.22 }}>{selo}</span>
        </div>}
      </div>
      {textoLateral && <div style={{ position: 'absolute', ...(V ? { left: W * 0.08, right: W * 0.08, top: H * 0.75, textAlign: 'center' } : { left: W * 0.6, right: W * 0.05, top: H * 0.5, transform: 'translateY(-50%)' }), opacity: lim((f - tTexto) / 4, 0, 1) }}>
        <div style={{ fontFamily: ANTON, fontSize: fit(textoLateral, V ? W * 0.84 : W * 0.35, V ? 120 : 150, 3), lineHeight: 1, color: '#fff', textTransform: 'uppercase', textShadow: '0 6px 18px rgba(0,0,0,.65)', transform: `translateX(${((1 - anticipate(f, tTexto, 14)) * W * 0.05).toFixed(1)}px)` }}>{textoLateral}</div>
      </div>}
      <VinhetaCinema forca={0.7} baixo={0.6} />
    </AbsoluteFill>
  );
  return <CameraQuadro spec={spec} len={len}>{capa}</CameraQuadro>;
};

type Foto = { midia: string; rotulo?: string; giro?: number };
const LAYOUT_H: Record<number, Array<[number, number]>> = { 1: [[0.5, 0.5]], 2: [[0.33, 0.48], [0.67, 0.52]], 3: [[0.2, 0.46], [0.5, 0.52], [0.8, 0.45]], 4: [[0.25, 0.3], [0.72, 0.28], [0.3, 0.72], [0.7, 0.7]], 5: [[0.18, 0.3], [0.5, 0.27], [0.82, 0.32], [0.32, 0.73], [0.68, 0.72]], 6: [[0.17, 0.29], [0.5, 0.25], [0.83, 0.31], [0.2, 0.73], [0.5, 0.75], [0.8, 0.71]] };
const LAYOUT_V: Record<number, Array<[number, number]>> = { 1: [[0.5, 0.42]], 2: [[0.34, 0.33], [0.66, 0.52]], 3: [[0.3, 0.25], [0.7, 0.4], [0.35, 0.57]], 4: [[0.3, 0.23], [0.7, 0.3], [0.3, 0.5], [0.7, 0.57]], 5: [[0.3, 0.2], [0.72, 0.26], [0.28, 0.42], [0.7, 0.5], [0.4, 0.64]], 6: [[0.28, 0.18], [0.72, 0.22], [0.3, 0.38], [0.7, 0.44], [0.28, 0.6], [0.7, 0.65]] };

/**
 * Mesa de polaroides vista de cima: 1 a 6 fotos em cartões coloridos com clipes, cada um inclinado, caindo um a um na
 * mesa branca (a sombra encolhe quando o cartão assenta). Faixas de luz de janela atravessam a mesa e a câmera deriva e
 * gira devagar. Com `mergulho`, no último terço a câmera acelera até a foto `destaque`, desvira e a foto enche o quadro
 * (o próximo beat pode abrir a mesma mídia em tela cheia e parece a mesma cena).
 */
export const MesaPolaroid: React.FC<Base & { fotos: Foto[]; cor?: string; superficie?: 'branca' | 'madeira'; luzJanela?: boolean; destaque?: number; mergulho?: boolean; titulo?: string }> = ({ len, fotos = [], cor, superficie = 'branca', luzJanela = true, destaque, mergulho = true, titulo }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const lista = fotos.slice(0, 6); const n = Math.max(1, lista.length);
  const cartao = color(cor, '#F7D23E');
  // Com título, reserva uma faixa livre (em cima no 16:9, embaixo no 9:16) e encolhe um pouco os cartões para não encostarem nele.
  const faixa = titulo ? (V ? 0.1 : 0.14) : 0;
  const cw = (V ? W * 0.3 : W * (n <= 3 ? 0.22 : 0.18) * (titulo ? 0.88 : 1)); const chh = cw * 1.22;
  const foto = { w: cw * 0.86, h: cw * 0.86 };
  const giros = lista.map((p, i) => p.giro ?? (random(`mp-g${i}`) > 0.5 ? 1 : -1) * (8 + random(`mp-m${i}`) * 12));
  // Posições em fração da mesa, comprimidas para fora da faixa do título e presas para que nenhum cartão inclinado saia do quadro
  // (margem extra para a deriva e o zoom da câmera).
  const base = (V ? LAYOUT_V : LAYOUT_H)[n] || LAYOUT_H[6];
  const topo = V ? 0 : faixa; const fundo = V ? faixa : 0;
  const pos = base.map(([bx, by], i): [number, number] => {
    const r = Math.abs(giros[i] || 0) * Math.PI / 180;
    const ex = (cw * Math.cos(r) + chh * Math.sin(r)) / 2 * 1.12 + W * 0.03; const ey = (cw * Math.sin(r) + chh * Math.cos(r)) / 2 * 1.12 + H * 0.025;
    const x = lim(bx * W, ex, W - ex); const y = lim((topo + by * (1 - faixa)) * H, topo * H + ey, (1 - fundo) * H - ey);
    return [x / W, y / H];
  });
  const alvo = lim(Math.round(destaque ?? n - 1), 0, n - 1);
  const passo = Math.max(4, Math.min(10, (len * 0.4) / n));
  // Câmera: deriva e gira ~3°; no mergulho vai até o centro da foto destaque e desfaz a inclinação dela.
  const m = mergulho ? interpolate(f, [len * 0.66, len], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  const [ax, ay] = pos[alvo] || [0.5, 0.5];
  const fotoCentro = { x: ax * W, y: ay * H - chh / 2 + cw * 0.07 + foto.h / 2 };
  const sFim = Math.max(W / foto.w, H / foto.h) * 1.02;
  const deriva = { x: W / 2 + Math.sin(f / 90) * W * 0.02, y: H / 2 + Math.cos(f / 110) * H * 0.015, r: interpolate(f, [0, len], [-1.5, 1.5]), s: interpolate(f, [0, len], [1.04, 1.1]) };
  const cam = { x: lerp(deriva.x, fotoCentro.x, m), y: lerp(deriva.y, fotoCentro.y, m), r: lerp(deriva.r, -giros[alvo] || 0, m), s: deriva.s * Math.pow(sFim / deriva.s, m) };
  const mesa = superficie === 'madeira' ? 'linear-gradient(90deg, #6b4a2f, #7a5636 30%, #5e4029 60%, #6f4d31)' : 'radial-gradient(ellipse at 40% 35%, #ffffff, #ecebe6 70%, #dcdad3)';
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: '#d9d6cf' }}>
      <div style={{ position: 'absolute', inset: 0, transformOrigin: '0 0', transform: `translate(${W / 2}px, ${H / 2}px) rotate(${cam.r.toFixed(3)}deg) scale(${cam.s.toFixed(4)}) translate(${(-cam.x).toFixed(1)}px, ${(-cam.y).toFixed(1)}px)` }}>
        <div style={{ position: 'absolute', left: -W * 0.3, top: -H * 0.3, width: W * 1.6, height: H * 1.6, background: mesa }} />
        {lista.map((p, i) => <Cartao key={i} foto={p} i={i} f={f} at={4 + i * passo} x={pos[i][0] * W} y={pos[i][1] * H} cw={cw} ch={chh} fw={foto.w} fh={foto.h} giro={giros[i]} cor={cartao} len={len} />)}
        {/* Luz de janela: faixas claras e escuras na diagonal, andando devagar sobre a mesa e as fotos. */}
        {luzJanela && <div style={{ position: 'absolute', left: -W * 0.3, top: -H * 0.3, width: W * 1.6, height: H * 1.6, backgroundImage: `repeating-linear-gradient(28deg, rgba(255,246,220,.0) 0px, rgba(255,246,220,.0) ${W * 0.06}px, rgba(0,0,0,.10) ${W * 0.07}px, rgba(0,0,0,.10) ${W * 0.13}px, rgba(255,246,220,.0) ${W * 0.14}px)`, backgroundPosition: `${f * 0.6}px 0`, mixBlendMode: 'multiply', filter: 'blur(14px)' }} />}
      </div>
      {titulo && <div style={{ position: 'absolute', left: W * 0.05, right: W * 0.05, top: V ? H * (1 - faixa) : 0, height: H * faixa, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', opacity: lim((f - 6) / 4, 0, 1) * lim(1 - m * 3.5, 0, 1) }}>
        <span style={{ fontFamily: ANTON, fontSize: fit(titulo, W * 0.8, Math.min(V ? 120 : 110, H * faixa * 0.8), 1), color: C.ink, textTransform: 'uppercase', textShadow: '0 3px 0 rgba(255,255,255,.6)' }}>{titulo}</span>
      </div>}
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 45%, transparent 55%, rgba(0,0,0,.35))', pointerEvents: 'none', opacity: 1 - m }} />
    </AbsoluteFill>
  );
};

const Cartao: React.FC<{ foto: Foto; i: number; f: number; at: number; x: number; y: number; cw: number; ch: number; fw: number; fh: number; giro: number; cor: string; len: number }> = ({ foto, i, f, at, x, y, cw, ch, fw, fh, giro, cor, len }) => {
  const asset = useAsset(foto.midia);
  const k = f - at;
  if (k < 0) return null;
  // Cai na mesa: começa maior e mais alto (sombra larga e borrada), assenta com um pequeno recuo.
  const s = interpolate(k, [0, 6, 9, 12], [1.35, 0.97, 1.01, 1], { ...clamp, easing: Easing.out(Easing.quad) });
  const alto = interpolate(k, [0, 7], [1, 0], { ...clamp, easing: Easing.in(Easing.quad) });
  const g = giro + interpolate(k, [0, 8], [giro * 0.4, 0], clamp);
  return (
    <div data-cartao={i} style={{ position: 'absolute', left: x - cw / 2, top: y - ch / 2, width: cw, height: ch, transform: `rotate(${g.toFixed(2)}deg) scale(${s.toFixed(3)})`, opacity: lim(k / 2, 0, 1) }}>
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)', transform: `translate(${(cw * (0.02 + alto * 0.08)).toFixed(1)}px, ${(cw * (0.03 + alto * 0.1)).toFixed(1)}px)`, filter: `blur(${(cw * (0.02 + alto * 0.06)).toFixed(1)}px)` }} />
      <div style={{ position: 'absolute', inset: 0, background: cor, boxShadow: 'inset 0 0 0 1px rgba(0,0,0,.08)' }}>
        <div style={{ position: 'absolute', left: (cw - fw) / 2, top: cw * 0.07, width: fw, height: fh, overflow: 'hidden', background: C.ink }}>
          {asset && <Media asset={asset} len={len} motion="fixo" />}
          <AbsoluteFill style={{ background: 'linear-gradient(135deg, rgba(255,255,255,.18), transparent 40%)' }} />
        </div>
        {foto.rotulo && <div style={{ position: 'absolute', left: 6, right: 6, top: cw * 0.07 + fh, bottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: ANTON, fontSize: fit(foto.rotulo, cw * 0.86, cw * 0.12, 1), color: C.ink, textTransform: 'uppercase' }}>{foto.rotulo}</div>}
      </div>
      <Clipe w={cw * 0.1} style={{ left: cw * 0.44, top: -cw * 0.12 }} />
    </div>
  );
};

type Painel = { midia: string; legenda?: string; onomatopeia?: string; giro?: number; formato?: 'paisagem' | 'retrato' | 'quadrado' };
const FORMATOS: Record<string, [number, number]> = { paisagem: [1.3, 0.86], retrato: [0.86, 1.22], quadrado: [1, 1] };

/**
 * Mesa de quadrinhos vista de cima, irmã da `mesaPolaroid`: 1 a 6 painéis de HQ (borda de tinta, fundo branco, legenda amarela,
 * onomatopeia vermelha) caem um a um sobre uma página de papel com meio-tom. Cada painel chega grande e borrado, bate na mesa
 * (a sombra encolhe, a mesa treme de leve e a onomatopeia estoura) e assenta inclinado. A câmera deriva e gira devagar; com
 * `mergulho`, no último terço ela acelera até o painel `destaque`, desvira e ele enche o quadro.
 */
export const MesaQuadrinhos: React.FC<Base & { paineis: Painel[]; superficie?: 'papel' | 'escura'; destaque?: number; mergulho?: boolean; titulo?: string; luzJanela?: boolean }> = ({ len, paineis = [], superficie = 'papel', destaque, mergulho = true, titulo, luzJanela = true }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const lista = paineis.slice(0, 6); const n = Math.max(1, lista.length);
  const cw = V ? W * 0.4 : W * (n <= 3 ? 0.23 : 0.19);
  const pos = (V ? LAYOUT_V : LAYOUT_H)[n] || LAYOUT_H[6];
  const dims = lista.map(p => { const [a, b] = FORMATOS[p.formato || 'paisagem'] || FORMATOS.paisagem; return { w: cw * a, h: cw * b }; });
  const giros = lista.map((p, i) => p.giro ?? (random(`mq-g${i}`) > 0.5 ? 1 : -1) * (3 + random(`mq-m${i}`) * 8));
  const alvo = lim(Math.round(destaque ?? n - 1), 0, n - 1);
  const passo = Math.max(4, Math.min(10, (len * 0.4) / n));
  const inicios = lista.map((_, i) => 4 + i * passo);
  const m = mergulho ? interpolate(f, [len * 0.66, len], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  const [ax, ay] = pos[alvo] || [0.5, 0.5]; const dAlvo = dims[alvo] || dims[0] || { w: cw, h: cw };
  const centro = { x: ax * W, y: ay * H };
  const sFim = Math.max(W / dAlvo.w, H / dAlvo.h) * 1.04;
  const deriva = { x: W / 2 + Math.sin(f / 90) * W * 0.02, y: H / 2 + Math.cos(f / 110) * H * 0.015, r: interpolate(f, [0, len], [-1.5, 1.5]), s: interpolate(f, [0, len], [1.04, 1.1]) };
  const cam = { x: lerp(deriva.x, centro.x, m), y: lerp(deriva.y, centro.y, m), r: lerp(deriva.r, -giros[alvo] || 0, m), s: deriva.s * Math.pow(sFim / deriva.s, m) };
  const papel = superficie === 'escura' ? 'radial-gradient(ellipse at 40% 35%, #2a2f4a, #171a2c 70%, #0f1120)' : 'radial-gradient(ellipse at 40% 35%, #fbf4e2, #efe5cc 70%, #e0d4b6)';
  const ponto = superficie === 'escura' ? 'rgba(255,255,255,.07)' : 'rgba(11,11,16,.12)';
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: '#d9d0ba', transform: m > 0 ? undefined : shake(f, inicios.map(t => Math.round(t + 8)), 7) }}>
      <div style={{ position: 'absolute', inset: 0, transformOrigin: '0 0', transform: `translate(${W / 2}px, ${H / 2}px) rotate(${cam.r.toFixed(3)}deg) scale(${cam.s.toFixed(4)}) translate(${(-cam.x).toFixed(1)}px, ${(-cam.y).toFixed(1)}px)` }}>
        <div style={{ position: 'absolute', left: -W * 0.3, top: -H * 0.3, width: W * 1.6, height: H * 1.6, background: papel }} />
        <div style={{ position: 'absolute', left: -W * 0.3, top: -H * 0.3, width: W * 1.6, height: H * 1.6, backgroundImage: `radial-gradient(${ponto} 28%, transparent 31%)`, backgroundSize: `${Math.round(W / 70)}px ${Math.round(W / 70)}px` }} />
        {lista.map((p, i) => <PainelCaindo key={i} painel={p} i={i} f={f} at={inicios[i]} x={pos[i][0] * W} y={pos[i][1] * H} pw={dims[i].w} ph={dims[i].h} giro={giros[i]} len={len} />)}
        {luzJanela && <div style={{ position: 'absolute', left: -W * 0.3, top: -H * 0.3, width: W * 1.6, height: H * 1.6, backgroundImage: `repeating-linear-gradient(28deg, rgba(255,246,220,0) 0px, rgba(255,246,220,0) ${W * 0.06}px, rgba(0,0,0,.10) ${W * 0.07}px, rgba(0,0,0,.10) ${W * 0.13}px, rgba(255,246,220,0) ${W * 0.14}px)`, backgroundPosition: `${f * 0.6}px 0`, mixBlendMode: 'multiply', filter: 'blur(14px)' }} />}
      </div>
      {titulo && <div style={{ position: 'absolute', left: W * 0.05, right: W * 0.05, top: V ? H * (1 - faixa) : 0, height: H * faixa, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', opacity: lim((f - 6) / 4, 0, 1) * lim(1 - m * 3.5, 0, 1) }}>
        <span style={{ fontFamily: ANTON, fontSize: fit(titulo, W * 0.8, V ? 120 : 110, 2), color: superficie === 'escura' ? '#fff' : C.ink, textTransform: 'uppercase', textShadow: superficie === 'escura' ? '0 4px 14px rgba(0,0,0,.7)' : '0 3px 0 rgba(255,255,255,.6)' }}>{titulo}</span>
      </div>}
      <div style={{ opacity: 1 - m }}><LuzCinema de="cima" luz="#FFE9C2" forca={0.6} vinheta={0.5} baixo={0.35} sobe={0} flashes={inicios.map(t => Math.round(t + 8))} /></div>
    </AbsoluteFill>
  );
};

const PainelCaindo: React.FC<{ painel: Painel; i: number; f: number; at: number; x: number; y: number; pw: number; ph: number; giro: number; len: number }> = ({ painel, i, f, at, x, y, pw, ph, giro, len }) => {
  const asset = useAsset(painel.midia);
  const k = f - at;
  if (k < 0) return null;
  // Cai na mesa com antecipação do tamanho: grande e alto no começo, bate em 8 quadros, recua e assenta.
  const s = interpolate(k, [0, 8, 11, 14], [1.4, 0.96, 1.02, 1], { ...clamp, easing: Easing.out(Easing.quad) });
  const alto = interpolate(k, [0, 8], [1, 0], { ...clamp, easing: Easing.in(Easing.quad) });
  const g = giro + interpolate(k, [0, 9], [giro * 0.5, 0], clamp);
  const borda = Math.max(5, pw * 0.028);
  const ono = painel.onomatopeia ? lim(interpolate(k, [8, 11, 14], [0, 1.25, 1], clamp), 0, 1.25) : 0;
  return (
    <div data-painel={i} style={{ position: 'absolute', left: x - pw / 2, top: y - ph / 2, width: pw, height: ph, transform: `rotate(${g.toFixed(2)}deg) scale(${s.toFixed(3)})`, opacity: lim(k / 2, 0, 1) }}>
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.5)', transform: `translate(${(pw * (0.025 + alto * 0.08)).toFixed(1)}px, ${(pw * (0.035 + alto * 0.1)).toFixed(1)}px)`, filter: `blur(${(pw * (0.02 + alto * 0.06)).toFixed(1)}px)` }} />
      <div style={{ position: 'absolute', inset: 0, background: '#fff', border: `${borda}px solid ${C.ink}`, boxShadow: `${borda * 1.1}px ${borda * 1.1}px 0 ${C.ink}`, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, background: C.ink }}>{asset && <Media asset={asset} len={len} motion="fixo" />}</div>
        <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(0,0,0,.5) 30%, transparent 34%)', backgroundSize: `${Math.max(6, pw * 0.028)}px ${Math.max(6, pw * 0.028)}px`, WebkitMaskImage: 'linear-gradient(to top, #000, transparent 45%)', maskImage: 'linear-gradient(to top, #000, transparent 45%)', opacity: 0.45 }} />
        <AbsoluteFill style={{ background: 'linear-gradient(135deg, rgba(255,255,255,.2), transparent 40%)' }} />
        {painel.legenda && <div style={{ position: 'absolute', left: 0, top: 0, maxWidth: '86%', background: C.yellow, borderRight: `${borda * 0.7}px solid ${C.ink}`, borderBottom: `${borda * 0.7}px solid ${C.ink}`, padding: `${pw * 0.012}px ${pw * 0.04}px`, fontFamily: ANTON, fontSize: fit(painel.legenda, pw * 0.8, pw * 0.1, 1), lineHeight: 1.1, color: C.ink, textTransform: 'uppercase' }}>{painel.legenda}</div>}
      </div>
      {painel.onomatopeia && ono > 0 && <div style={{ position: 'absolute', right: -pw * 0.06, bottom: -pw * 0.05, transform: `rotate(10deg) scale(${ono.toFixed(3)})` }}><Punch size={pw * 0.22} color={C.red} split={Math.max(2, pw * 0.01)}>{painel.onomatopeia}</Punch></div>}
    </div>
  );
};

export const SCENES_CAPAS: Record<string, React.FC<any>> = { capaQuadrinho: CapaQuadrinho, mesaPolaroid: MesaPolaroid, mesaQuadrinhos: MesaQuadrinhos };
