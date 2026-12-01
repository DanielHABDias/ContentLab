import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { ANTON, C, TextoBrilho, anticipate } from './fx';

/**
 * Moldura de cena inteira da obra: quando um trecho de filme, desenho ou série aparece CRU em tela cheia (sem cena do kit
 * em volta), a moldura descaracteriza o material: marca d'água do canal no topo e, embaixo, uma caixinha que abre do meio
 * para os lados com o nome da obra (e um subtítulo opcional: ano, cena, personagem). Escala pela menor dimensão do quadro,
 * igual em 16:9 e 9:16, longe da legenda. Estilos: `hq` (borda de meio-tom e caixinha amarela de HQ), `cinema` (faixas
 * finas com o nome em neon) e `cantos` (cantoneiras de tinta com halftone).
 */
export type Moldura = { obra?: string; subtitulo?: string; estilo?: 'hq' | 'cinema' | 'cantos'; marca?: boolean | string; at?: number };
export const MARCA_PADRAO = 'DIAZVERSO';
type BeatLike = { scene: string; props?: Record<string, unknown>; moldura?: boolean | Moldura };

/**
 * A moldura vale quando o beat pede (`moldura: {…}` ou `true`) ou, por padrão, quando a cena é a mídia crua da obra em tela
 * cheia: `evidencia` com `cheia`, sem câmera, sem fala flutuante e sem reação do personagem. `moldura: false` desliga.
 * Mídia dentro de cena do kit (cartaz, capa, polaroide, elenco, evidência com câmera…) não leva moldura.
 */
export const molduraDoBeat = (beat: BeatLike): Moldura | null => {
  if (beat.moldura === false) return null;
  if (beat.moldura && typeof beat.moldura === 'object') return beat.moldura;
  const p = beat.props || {};
  const crua = beat.scene === 'evidencia' && p.cheia === true && !p.camera && !p.fala && !p.humor;
  if (beat.moldura === true || crua) return { obra: typeof p.rotulo === 'string' ? p.rotulo : undefined };
  return null;
};

export const MolduraObra: React.FC<{ moldura: Moldura; len: number }> = ({ moldura, len }) => {
  const f = useCurrentFrame(); const { width: W, height: H, fps } = useVideoConfig(); const V = H > W;
  const u = Math.min(W, H) / 1080; const estilo = moldura.estilo || 'hq';
  const marca = moldura.marca === false ? null : typeof moldura.marca === 'string' ? moldura.marca : MARCA_PADRAO;
  const at = Math.round((moldura.at ?? 0.4) * fps);
  const abre = interpolate(f - at, [0, 9, 13, 16], [0, 1.04, 0.99, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const fecha = interpolate(f, [len - 10, len - 2], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.in(Easing.cubic) });
  const aberto = Math.max(0, abre * (1 - fecha));
  const sub = moldura.subtitulo ? anticipate(f, at + 10, 12) * (1 - fecha) : 0;
  const entraBorda = interpolate(f, [0, 8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const m = 44 * u; const borda = 22 * u;
  const nome = moldura.obra;
  const caixaPos: React.CSSProperties = V ? { left: m + borda, top: H * 0.115 } : { left: m + borda, bottom: H * 0.075 };
  return (
    <AbsoluteFill data-moldura={estilo} style={{ pointerEvents: 'none', zIndex: 940 }}>
      {estilo === 'hq' && <AbsoluteFill style={{ border: `${(borda * entraBorda).toFixed(1)}px solid transparent`, borderImage: `repeating-linear-gradient(45deg, ${C.ink} 0 ${(6 * u).toFixed(1)}px, #1c1c26 ${(6 * u).toFixed(1)}px ${(12 * u).toFixed(1)}px) 1`, boxShadow: `inset 0 0 0 ${(4 * u).toFixed(1)}px ${C.yellow}` }} />}
      {estilo === 'cinema' && ['top', 'bottom'].map(lado => <div key={lado} style={{ position: 'absolute', left: 0, right: 0, [lado]: 0, height: H * 0.075 * entraBorda, background: '#000' }} />)}
      {estilo === 'cantos' && [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y], i) => (
        <svg key={i} width={160 * u} height={160 * u} viewBox="0 0 100 100" style={{ position: 'absolute', [x ? 'right' : 'left']: m * 0.6, [y ? 'bottom' : 'top']: m * 0.6, transform: `scale(${x ? -1 : 1}, ${y ? -1 : 1}) scale(${entraBorda})`, overflow: 'visible' }}>
          <path d="M4 70 L4 4 L70 4" fill="none" stroke={C.ink} strokeWidth="14" strokeLinecap="square" />
          <path d="M4 70 L4 4 L70 4" fill="none" stroke={C.yellow} strokeWidth="6" strokeLinecap="square" />
        </svg>
      ))}
      {marca && (
        <div data-marca style={{ position: 'absolute', top: estilo === 'cinema' ? H * 0.012 : m + borda * 0.4, ...(V ? { left: 0, right: 0, textAlign: 'center' } : { right: m + borda, textAlign: 'right' }), opacity: 0.62 * entraBorda }}>
          <TextoBrilho size={(V ? 46 : 40) * u} luz={C.yellow} brilho={0.55} piscar={false} style={{ letterSpacing: 6 * u }}>{marca}</TextoBrilho>
        </div>
      )}
      {nome && aberto > 0 && (estilo === 'cinema'
        ? <div data-moldura-obra style={{ position: 'absolute', left: 0, right: 0, bottom: H * 0.075 * 0.18, textAlign: 'center', clipPath: `inset(0 ${(50 - 50 * Math.min(1, aberto)).toFixed(1)}% 0 ${(50 - 50 * Math.min(1, aberto)).toFixed(1)}%)` }}>
            <TextoBrilho size={42 * u} luz={C.white} brilho={0.6} piscar={false}>{nome}{moldura.subtitulo ? ` · ${moldura.subtitulo}` : ''}</TextoBrilho>
          </div>
        : <div data-moldura-obra style={{ position: 'absolute', ...caixaPos, maxWidth: W * (V ? 0.8 : 0.42) }}>
            <div style={{ transform: `scaleX(${aberto.toFixed(3)})`, transformOrigin: '50% 50%', background: estilo === 'cantos' ? 'transparent' : C.yellow, border: estilo === 'cantos' ? 'none' : `${(5 * u).toFixed(1)}px solid ${C.ink}`, boxShadow: estilo === 'cantos' ? 'none' : `${(8 * u).toFixed(1)}px ${(8 * u).toFixed(1)}px 0 ${C.ink}`, padding: `${(8 * u).toFixed(1)}px ${(22 * u).toFixed(1)}px`, whiteSpace: 'nowrap' }}>
              {estilo === 'cantos'
                ? <TextoBrilho size={50 * u} luz={C.yellow} brilho={0.8} piscar={false}>{nome}</TextoBrilho>
                : <span style={{ fontFamily: ANTON, fontSize: 48 * u, lineHeight: 1.05, color: C.ink, textTransform: 'uppercase', opacity: aberto > 0.6 ? 1 : 0 }}>{nome}</span>}
            </div>
            {moldura.subtitulo && sub > 0 && <div style={{ display: 'inline-block', marginTop: 6 * u, marginLeft: 14 * u, background: C.red, border: `${(4 * u).toFixed(1)}px solid ${C.ink}`, padding: `${(3 * u).toFixed(1)}px ${(14 * u).toFixed(1)}px`, fontFamily: ANTON, fontSize: 28 * u, color: C.white, textTransform: 'uppercase', transform: `translateY(${((1 - Math.min(1, sub)) * -20 * u).toFixed(1)}px) rotate(-1.5deg)`, opacity: Math.min(1, sub * 1.5) }}>{moldura.subtitulo}</div>}
          </div>)}
    </AbsoluteFill>
  );
};
