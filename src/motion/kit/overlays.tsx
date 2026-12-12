import React, { useContext } from 'react';
import { Easing, interpolate, random, useCurrentFrame, useVideoConfig } from 'remotion';
import { Img } from './stage';
import { ANTON, C, anticipate } from './fx';
import { ExtraOnda, OndaExtra } from './onda-sonora';

const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
import { boil } from './Personagem';
import { Assets } from './scenes';
import { FalaFlutuante, FalaSpec } from './cinema';

/**
 * Elementos por cima de qualquer cena (`extras` do beat), com tempos em segundos relativos ao beat:
 * - caixinha: CTA pequeno num canto, sem parar o vídeo (inscrição, Instagram, like, sininho, comenta, produto, curso, opinião, spoiler, fonte, livre);
 * - ondaSonora: barras quadradas que reagem à narração, num canto ou na base;
 * - recorte: PNG de algo que está sendo falado (objeto, personagem recortado) que estala na tela em stop motion;
 * - falaFlutuante: uma palavra por vez ao lado da cabeça de quem fala (tempos das palavras relativos ao beat).
 */
export type Extra =
  | { tipo: 'caixinha'; preset?: keyof typeof PRESETS; texto?: string; canto?: 'superior-esquerdo' | 'superior-direito' | 'inferior-esquerdo' | 'inferior-direito'; at?: number; duracao?: number; cobrirBorda?: boolean }
  | { tipo: 'recorte'; midia: string; lado?: 'esquerda' | 'direita' | 'centro'; tamanho?: number; at?: number; duracao?: number; giro?: number; saida?: 'corte' | 'voar' }
  | ({ tipo: 'falaFlutuante'; duracao?: number } & FalaSpec)
  | ExtraOnda;

/**
 * Presets das caixinhas de CTA de meio de vídeo: pequenas, num canto, surgem sem parar o vídeo. `box`/`color` são o fundo
 * e o texto; `icon` o ícone (tile à esquerda); `sub` a linha pequena de cima; `acao` o gesto (clique no botão, sino que balança,
 * like que estoura, seguir); `depois` o texto do botão depois do clique.
 */
export const PRESETS = {
  inscricao: { text: 'INSCREVA-SE', sub: 'NÃO PERCA O PRÓXIMO', box: '#E62F3F', color: '#FFFFFF', icon: 'youtube', acao: 'clique', depois: 'INSCRITO ✓' },
  inscricaoClara: { text: 'INSCREVA-SE', sub: 'NÃO PERCA O PRÓXIMO', box: '#FFFFFF', color: '#0B0B10', icon: 'youtube', acao: 'clique', depois: 'INSCRITO ✓' },
  instagram: { text: '@diasverso', sub: 'SIGA NO INSTAGRAM', box: 'instagram', color: '#FFFFFF', icon: 'instagram', acao: 'clique', depois: 'SEGUINDO ✓' },
  like: { text: 'DEIXA O LIKE', sub: 'AJUDA O CANAL', box: '#236CE5', color: '#FFFFFF', icon: 'like', acao: 'like', depois: '' },
  sininho: { text: 'ATIVA O SININHO', sub: 'AVISO DE VÍDEO NOVO', box: '#F4C542', color: '#0B0B10', icon: 'sino', acao: 'sino', depois: '' },
  comenta: { text: 'COMENTA AÍ', sub: 'QUERO SABER O QUE ACHA', box: '#3DDC84', color: '#0B0B10', icon: 'balao', acao: 'pulo', depois: '' },
  produto: { text: 'LINK NA DESCRIÇÃO', sub: 'PRODUTO RECOMENDADO', box: '#FF8A1F', color: '#0B0B10', icon: 'sacola', acao: 'pulo', depois: '' },
  curso: { text: 'CURSO NA DESCRIÇÃO', sub: 'QUER IR ALÉM?', box: '#7B5CFF', color: '#FFFFFF', icon: 'curso', acao: 'pulo', depois: '' },
  opiniao: { text: 'MINHA OPINIÃO, TÁ?', sub: '', box: '#FFFFFF', color: '#0B0B10', icon: 'balao', acao: 'pulo', depois: '' },
  spoiler: { text: 'ALERTA DE SPOILER', sub: '', box: '#F4C542', color: '#0B0B10', icon: 'alerta', acao: 'sino', depois: '' },
  fonte: { text: 'FONTE', sub: '', box: '#F2E8D5', color: '#0B0B10', icon: 'livro', acao: 'pulo', depois: '' },
  livre: { text: '', sub: '', box: '#FFFFFF', color: '#0B0B10', icon: 'none', acao: 'pulo', depois: '' },
} as const;
const INSTAGRAM = 'linear-gradient(45deg, #FEDA75 0%, #FA7E1E 25%, #D62976 50%, #962FBF 75%, #4F5BD5 100%)';

const Glyph: React.FC<{ name: string; size: number; rot?: number; k?: number }> = ({ name, size, rot = 0, k = 1 }) => {
  const s = { stroke: C.ink, strokeWidth: 9, strokeLinejoin: 'round' as const };
  const body = (() => {
    switch (name) {
      case 'youtube': return <><rect x={10} y={42} width={180} height={124} rx={34} fill="#FF0033" {...s} /><polygon points="82,74 82,134 136,104" fill="#fff" {...s} strokeWidth={6} /></>;
      case 'instagram': return <><rect x={18} y={18} width={164} height={164} rx={48} fill="none" stroke="#fff" strokeWidth={16} /><circle cx={100} cy={100} r={38} fill="none" stroke="#fff" strokeWidth={16} /><circle cx={146} cy={54} r={11} fill="#fff" /></>;
      case 'like': return <path d="M40 92 L72 92 L72 170 L40 170 Z M80 168 L150 168 C164 168 172 156 170 144 L178 104 C180 92 172 82 160 82 L118 82 L124 50 C128 30 106 22 98 40 L80 86 Z" fill="#fff" {...s} />;
      case 'sino': return <><path d="M100 30 C66 30 54 60 54 92 L54 126 L36 150 L164 150 L146 126 L146 92 C146 60 134 30 100 30 Z" fill="#fff" {...s} /><circle cx={100} cy={164} r={14} fill="#fff" {...s} /></>;
      case 'balao': return <path d="M30 40 L170 40 C180 40 186 46 186 56 L186 130 C186 140 180 146 170 146 L90 146 L56 176 L60 146 L30 146 C20 146 14 140 14 130 L14 56 C14 46 20 40 30 40 Z" fill="#fff" {...s} />;
      case 'alerta': return <><polygon points="100,22 186,172 14,172" fill="#fff" {...s} /><text x={100} y={156} textAnchor="middle" fontFamily={ANTON} fontSize={100} fill={C.ink}>!</text></>;
      case 'livro': return <path d="M20 46 C60 30 90 40 100 54 C110 40 140 30 180 46 L180 166 C140 150 110 160 100 172 C90 160 60 150 20 166 Z M100 54 L100 172" fill="#fff" {...s} />;
      case 'sacola': return <><path d="M36 70 L164 70 L176 182 L24 182 Z" fill="#fff" {...s} /><path d="M70 82 L70 56 C70 22 130 22 130 56 L130 82" fill="none" {...s} /></>;
      case 'curso': return <><polygon points="100,34 190,78 100,122 10,78" fill="#fff" {...s} /><path d="M46 96 L46 140 C70 166 130 166 154 140 L154 96" fill="#fff" {...s} /><path d="M178 84 L178 146" stroke={C.ink} strokeWidth={9} /></>;
      default: return null;
    }
  })();
  return body ? <svg viewBox="0 0 200 200" width={size} height={size} style={{ flexShrink: 0, transform: `rotate(${rot.toFixed(2)}deg) scale(${k.toFixed(3)})`, transformOrigin: name === 'sino' ? '50% 12%' : '50% 50%', overflow: 'visible' }}>{body}</svg> : null;
};

/**
 * Caixinha de CTA (meio de vídeo): pequena, num canto, sem parar o vídeo. A fonte entra do canto e fica parada; os outros
 * presets mantêm a entrada, flutuação, gesto e saída próprios.
 */
export const Caixinha: React.FC<{ extra: Extract<Extra, { tipo: 'caixinha' }>; local: number; len: number }> = ({ extra, local, len }) => {
  const { width: W, height: H } = useVideoConfig(); const V = H > W;
  const preset = PRESETS[extra.preset || 'inscricao'] || PRESETS.livre;
  const text = extra.texto || preset.text;
  const corner = extra.canto || (V ? 'superior-direito' : 'inferior-esquerdo');
  const right = corner.endsWith('direito'); const topSide = corner.startsWith('superior');
  const h = H * (V ? 0.056 : 0.088); const font = h * 0.46; const subFont = h * 0.2; const dir = right ? 1 : -1;
  const fonte = extra.preset === 'fonte';
  const m = fonte && extra.cobrirBorda && right ? 0 : W * (V ? 0.05 : 0.035);
  // Entrada (0–14 quadros) e saída (últimos 12): posição com antecipação; esticar/amassar acompanha a velocidade.
  const entra = anticipate(local, 0, 14); const saida = local - (len - 12);
  const sai = !fonte && saida > 0 ? interpolate(saida, [0, 4, 12], [0, -0.08, 1.2], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) }) : 0;
  const x = (1 - lim(entra, -0.2, 1.1)) * dir * (W * 0.45) + sai * dir * W * 0.45;
  const entradaScale = interpolate(local, [0, 5, 9, 14], [1.3, 0.9, 1.05, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const sx = (fonte ? entradaScale : entradaScale * (saida > 4 ? 1 + Math.min(0.3, (saida - 4) * 0.05) : saida > 0 ? 0.94 : 1));
  const sy = fonte ? entradaScale : 2 - sx;
  const flutua = fonte ? 0 : Math.sin(local / 11) * h * 0.04;
  // Gesto no meio da permanência.
  const g = Math.round(len * 0.45); const dg = local - g;
  const clicou = preset.acao === 'clique' && dg >= 0;
  const aperta = preset.acao === 'clique' ? interpolate(dg, [-2, 0, 3, 7], [1, 0.82, 1.08, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 1;
  const sino = preset.acao === 'sino' && dg >= 0 ? Math.sin(dg * 0.95) * 24 * Math.exp(-dg / 16) : 0;
  const like = preset.acao === 'like' ? interpolate(dg, [0, 4, 9, 14], [1, 1.45, 0.92, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 1;
  const pulo = !fonte && preset.acao === 'pulo' ? interpolate(dg, [0, 3, 8, 13], [0, h * 0.06, -h * 0.28, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 0;
  const cursor = preset.acao === 'clique' ? interpolate(dg, [-14, -2, 0, 10], [1, 0, 0, 0.6], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) }) : 1;
  const cursorO = preset.acao === 'clique' ? interpolate(dg, [-14, -10, 12, 16], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 0;
  const box = preset.box === 'instagram' ? INSTAGRAM : clicou ? '#3B3D47' : preset.box;
  const cor = clicou ? '#FFFFFF' : preset.color;
  const rotulo = clicou && preset.depois ? preset.depois : text;
  const style: React.CSSProperties = { position: 'absolute', [right ? 'right' : 'left']: m, [topSide ? 'top' : 'bottom']: V ? (topSide ? H * 0.08 : H * 0.3) : H * 0.06, transform: `translate(${x.toFixed(1)}px, ${(flutua + pulo).toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)}) rotate(${(right ? -1.5 : 1.5) + sino * 0.08}deg)`, transformOrigin: `${right ? 'right' : 'left'} center`, zIndex: 960 };
  return (
    <div data-caixinha={extra.preset || 'inscricao'} style={style}>
      <div style={{ display: 'flex', alignItems: 'center', gap: h * 0.16, height: h, boxSizing: 'border-box', background: box, color: cor, border: `${Math.max(3, h * 0.065).toFixed(1)}px solid ${C.ink}`, borderRadius: h * 0.16, boxShadow: `${(h * 0.09).toFixed(1)}px ${(h * 0.09).toFixed(1)}px 0 ${C.ink}`, padding: `0 ${(h * 0.24).toFixed(1)}px 0 ${(h * 0.1).toFixed(1)}px`, fontFamily: ANTON, textTransform: preset.icon === 'instagram' && !clicou ? 'none' : 'uppercase', whiteSpace: 'nowrap', transform: `scale(${aperta.toFixed(3)})` }}>
        {preset.icon !== 'none' && <Glyph name={preset.icon} size={h * 0.74} rot={sino} k={like} />}
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', lineHeight: 1 }}>
          {preset.sub && <span style={{ fontSize: subFont, letterSpacing: subFont * 0.08, opacity: 0.85, textTransform: 'uppercase' }}>{preset.sub}</span>}
          <span style={{ fontSize: font, marginTop: preset.sub ? h * 0.03 : 0 }}>{rotulo}</span>
        </div>
      </div>
      {preset.acao === 'sino' && dg >= 0 && dg < 30 && [0, 1].map(i => <div key={i} style={{ position: 'absolute', left: h * 0.08 - i * h * 0.08, top: -h * 0.05 - i * h * 0.08, width: h * (0.9 + i * 0.16), height: h * (0.9 + i * 0.16), borderRadius: '50%', border: `${Math.max(2, h * 0.04).toFixed(1)}px solid ${C.ink}`, borderColor: `${C.ink} transparent transparent transparent`, opacity: Math.max(0, 1 - dg / 30), transform: `rotate(${-30 + i * 10}deg)` }} />)}
      {preset.acao === 'like' && dg >= 0 && dg < 16 && Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2; const r = h * (0.4 + dg * 0.05); return <div key={i} style={{ position: 'absolute', left: h * 0.45 + Math.cos(a) * r, top: h * 0.45 + Math.sin(a) * r, width: h * 0.1, height: h * 0.1, background: i % 2 ? C.yellow : '#fff', border: `2px solid ${C.ink}`, opacity: 1 - dg / 16 }} />; })}
      {cursorO > 0 && <svg viewBox="0 0 40 60" width={h * 0.5} height={h * 0.75} style={{ position: 'absolute', [right ? 'right' : 'left']: h * 0.2, top: h * (0.45 + cursor * 1.2), transform: `translateX(${(cursor * h * (right ? -0.8 : 0.8)).toFixed(1)}px) scale(${dg >= 0 && dg < 4 ? 0.85 : 1})`, opacity: cursorO }}><polygon points="4,4 4,48 16,38 24,56 32,52 24,34 38,34" fill="#fff" stroke={C.ink} strokeWidth={4} /></svg>}
    </div>
  );
};

/** Recorte PNG: estala na tela (sem animação contínua), treme como stop motion e some de uma vez. */
const Recorte: React.FC<{ extra: Extract<Extra, { tipo: 'recorte' }>; local: number; len: number; index: number }> = ({ extra, local, len, index }) => {
  const { width: W, height: H } = useVideoConfig(); const V = H > W;
  const assets = useContext(Assets);
  const id = extra.midia.replace(/^media:/, ''); const asset = assets[id];
  if (!asset || local >= len) return null;
  const b = boil(local, `rec${index}`, 3, 1.2);
  const h = (extra.tamanho || (V ? 0.3 : 0.45)) * H;
  const lado = extra.lado || (index % 2 ? 'esquerda' : 'direita');
  const x = lado === 'centro' ? W / 2 : lado === 'esquerda' ? W * (V ? 0.3 : 0.2) : W * (V ? 0.7 : 0.8);
  const y = V ? H * 0.42 : H * 0.5;
  const pop = local < 1 ? 1.3 : local < 2 ? 0.92 : 1;
  const giro = (extra.giro ?? (random(`g${index}`) - 0.5) * 14) + b.r;
  // `saida: voar` (adesivo de meme): nos últimos quadros o recorte afunda um pouco (antecipação) e sai voando para cima girando.
  const voo = extra.saida === 'voar' ? interpolate(local - (len - 12), [0, 4, 12], [0, -0.06, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.in(Easing.cubic) }) : 0;
  return <Img src={asset.src} data-recorte-saida={extra.saida || 'corte'} style={{ position: 'absolute', left: x + b.x, top: y + b.y - voo * H * 0.9, height: h, width: 'auto', transform: `translate(-50%, -50%) scale(${pop * (1 - Math.max(0, voo) * 0.25)}) rotate(${giro + voo * 25}deg)`, filter: 'drop-shadow(10px 10px 0 rgba(11,11,16,.9)) drop-shadow(0 0 2px #000)' }} />;
};

/** Desenha os extras de um beat. `frame` é o quadro dentro do beat. */
export const Extras: React.FC<{ extras: Extra[]; fps: number; beatLen: number }> = ({ extras, fps, beatLen }) => {
  const frame = useCurrentFrame();
  return (
    <>
      {extras.map((extra, i) => {
        if (extra.tipo === 'falaFlutuante') return <FalaFlutuante key={i} spec={extra} />;
        const start = Math.round((extra.at || 0) * fps);
        const len = Math.max(4, Math.round((extra.duracao || (extra.tipo === 'caixinha' ? 3.5 : beatLen / fps)) * fps));
        const local = frame - start;
        if (local < 0 || local >= len) return null;
        if (extra.tipo === 'ondaSonora') return <OndaExtra key={i} extra={extra} local={local} len={len} />;
        return extra.tipo === 'caixinha' ? <Caixinha key={i} extra={extra} local={local} len={len} /> : <Recorte key={i} extra={extra} local={local} len={len} index={i} />;
      })}
    </>
  );
};
