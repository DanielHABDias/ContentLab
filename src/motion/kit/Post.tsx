import React, { useContext } from 'react';
import { AbsoluteFill, CalculateMetadataFunction, OffthreadVideo } from 'remotion';
import { Img, deveEspelhar, estiloEspelhado, Background, Assets } from './stage';
import type { Asset, Bg } from './stage';
import { ANTON, C, Halftone, resolvePublic, useAnton } from './fx';
import { Character, Figura, PersonagemCtx, figW } from './Personagem';

/**
 * Post estático 1:1 (1080×1080) para YouTube Comunidade, Instagram e Facebook (contrato `contentlab-post-v1`).
 * Um card por still. Identidade Diazverso: fundo do kit, meio-tom, texto neon de UMA cor (sem núcleo branco, sem
 * caixa atrás do título), vinheta de bordas pretas, personagem do projeto em poses, numeração e seta "arrasta". O texto fica dentro
 * da zona segura (margem de 90 px) para nenhuma plataforma cortar.
 */
export const POST_CARDS = ['capa', 'conteudo', 'lista', 'citacao', 'fecho', 'divulgacao', 'quiz-pergunta', 'quiz-opcao', 'quiz-gabarito', 'enquete-pergunta', 'enquete-opcao'] as const;
export type PostCard = (typeof POST_CARDS)[number];
export const POST_SIZE = 1080;
export const POST_MARGIN = 90;
export const POST_TONES = ['amarelo', 'vermelho', 'azul', 'branco', 'verde'] as const;
export const POST_BACKGROUNDS = ['solido', 'espiral', 'quadrinhos', 'gradiente', 'grade-neon'] as const;

export type PostProps = {
  card: PostCard;
  assets: Record<string, Asset>;
  personagem?: Character;
  /** `*palavra*` fica em destaque na cor do tom; `\n` quebra a linha. */
  titulo?: string;
  texto?: string;
  /** Itens da lista, opções (pergunta de quiz/enquete): até 5. */
  itens?: string[];
  autor?: string;
  midia?: string;
  midiaFundo?: string;
  numero?: number; total?: number;
  tom?: (typeof POST_TONES)[number];
  fundo?: (typeof POST_BACKGROUNDS)[number];
  pose?: string; humor?: string; lado?: 'esquerda' | 'direita';
  selo?: string; chamada?: string;
  letra?: string; correta?: boolean;
  /** Opção sem texto, só a imagem e a letra (pacote nativo do YouTube, onde a legenda é digitada na plataforma). */
  limpo?: boolean;
  foco?: string; zoom?: number;
  width?: number; height?: number;
};

const NEON: Record<string, { cor: string; glow: string; escuro: string }> = {
  amarelo: { cor: '#FFE94D', glow: '#FFC400', escuro: '#2a2100' },
  vermelho: { cor: '#FF3B4E', glow: '#FF0A2A', escuro: '#2a0710' },
  azul: { cor: '#8FDCFF', glow: '#1E90FF', escuro: '#06182e' },
  branco: { cor: '#FFFFFF', glow: '#C9D4FF', escuro: '#15131f' },
  verde: { cor: '#C8FF4D', glow: '#5DFF1A', escuro: '#0d2204' },
};
const M = POST_MARGIN; const S = POST_SIZE; const W = S - 2 * M;

/** Maior tamanho de fonte (Anton, ~0,46 em por letra em caixa alta) em que o texto cabe na caixa. */
export const fitBox = (text: string, w: number, h: number, max: number, min = 28, lh = 1.0, cw = 0.47) => {
  const words = text.replace(/\*/g, '').split(/\s+/).filter(Boolean);
  const longest = Math.max(1, ...words.map(word => word.length));
  for (let size = max; size > min; size -= 2) {
    if (longest * size * cw > w) continue;
    const per = Math.max(1, Math.floor(w / (size * cw))); let lines = 1; let used = 0;
    for (const word of words) { const need = word.length + (used ? 1 : 0); if (used && used + need > per) { lines++; used = word.length; } else used += need; }
    if (lines * size * lh <= h) return size;
  }
  return min;
};

const halo = (size: number, cor: string, glow: string) => [`0 0 ${size * 0.03}px ${cor}`, `0 0 ${size * 0.08}px ${glow}`, `0 0 ${size * 0.2}px ${glow}`, `0 ${size * 0.05}px ${size * 0.04}px rgba(0,0,0,.7)`].join(', ');

/** Texto em Anton, em uma ou mais linhas; `*palavra*` brilha em neon de uma cor, o resto vai em branco. */
const Titulo: React.FC<{ text: string; tom: string; box: { x: number; y: number; w: number; h: number }; max?: number; align?: 'left' | 'center' | 'right'; valign?: 'top' | 'center' | 'bottom'; caixa?: boolean; lh?: number }> = ({ text, tom, box, max = 150, align = 'left', valign = 'top', caixa = false, lh = 0.98 }) => {
  const n = NEON[tom] || NEON.amarelo;
  const flat = text.replace(/\n/g, ' ');
  const size = fitBox(flat, box.w, box.h, max, 30, lh);
  return (
    <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, display: 'flex', alignItems: valign === 'top' ? 'flex-start' : valign === 'center' ? 'center' : 'flex-end' }}>
      <div style={{ width: '100%', textAlign: align, fontFamily: ANTON, fontSize: size, lineHeight: lh, textTransform: caixa ? 'none' : 'uppercase', letterSpacing: size * 0.012, whiteSpace: 'pre-wrap', color: '#fff', textShadow: `0 ${size * 0.045}px 0 rgba(0,0,0,.85)` }}>
        {text.split(/(\*[^*]+\*)/).filter(Boolean).map((part, i) => part.startsWith('*')
          ? <span key={i} style={{ color: n.cor, textShadow: halo(size, n.cor, n.glow) }}>{part.slice(1, -1)}</span>
          : <span key={i}>{part}</span>)}
      </div>
    </div>
  );
};

/** Mídia da obra (imagem ou vídeo) numa caixa; espelha a obra pela regra do kit. */
const Midia: React.FC<{ id?: string; style?: React.CSSProperties; fit?: 'cover' | 'contain'; foco?: string; zoom?: number }> = ({ id, style, fit = 'cover', foco, zoom = 1 }) => {
  const assets = useContext(Assets);
  const asset = id ? assets[id.startsWith('media:') ? id.slice(6) : id] : null;
  if (!asset) return null;
  const css: React.CSSProperties = { width: '100%', height: '100%', objectFit: fit, objectPosition: foco, transform: zoom !== 1 ? `scale(${zoom})` : undefined, transformOrigin: foco, filter: 'contrast(1.1) saturate(1.15)', ...style };
  return asset.kind === 'video' ? <OffthreadVideo src={asset.src} muted style={deveEspelhar({}, asset) ? estiloEspelhado(css) : css} /> : <Img src={asset.src} style={css} />;
};

/** Painel HQ com a mídia: borda de tinta, sombra sólida na cor do tom e leve rotação. */
const Painel: React.FC<{ id?: string; tom: string; x: number; y: number; w: number; h: number; rot?: number; foco?: string; zoom?: number; fit?: 'cover' | 'contain'; children?: React.ReactNode }> = ({ id, tom, x, y, w, h, rot = -1.2, foco, zoom, fit, children }) => {
  const n = NEON[tom] || NEON.amarelo;
  return (
    <div style={{ position: 'absolute', left: x, top: y, width: w, height: h, transform: `rotate(${rot}deg)`, border: `8px solid ${C.ink}`, boxShadow: `14px 14px 0 ${n.glow}`, background: C.ink, overflow: 'hidden' }}>
      <Midia id={id} foco={foco} zoom={zoom} fit={fit} />
      <div style={{ position: 'absolute', inset: 0, backgroundImage: 'radial-gradient(circle, rgba(0,0,0,.28) 22%, transparent 25%)', backgroundSize: '9px 9px', mixBlendMode: 'multiply', opacity: 0.55 }} />
      {children}
    </div>
  );
};

const Seta: React.FC<{ tom: string; x: number; y: number; texto?: string; align?: 'right' | 'left' }> = ({ tom, x, y, texto = 'ARRASTA', align = 'right' }) => {
  const n = NEON[tom] || NEON.amarelo;
  return (
    <div style={{ position: 'absolute', [align]: x, top: y, display: 'flex', alignItems: 'center', gap: 14, fontFamily: ANTON, fontSize: 44, letterSpacing: 3, color: n.cor, textShadow: halo(44, n.cor, n.glow), flexDirection: 'row' } as React.CSSProperties}>
      <span>{texto}</span>
      <svg width="86" height="44" viewBox="0 0 86 44"><path d="M2 22 H64 M46 4 L68 22 L46 40" fill="none" stroke={n.cor} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" style={{ filter: `drop-shadow(0 0 8px ${n.glow})` }} /></svg>
    </div>
  );
};

const Indicador: React.FC<{ numero?: number; total?: number; tom: string }> = ({ numero, total, tom }) => {
  if (!numero || !total) return null;
  const n = NEON[tom] || NEON.amarelo;
  return <div style={{ position: 'absolute', right: M, top: M - 14, fontFamily: ANTON, fontSize: 52, letterSpacing: 2, color: n.cor, textShadow: halo(52, n.cor, n.glow) }}>{numero}<span style={{ color: '#fff', opacity: 0.55 }}>/{total}</span></div>;
};

const Selo: React.FC<{ texto?: string; tom: string; x?: number; y?: number; rot?: number }> = ({ texto, tom, x = M, y = M - 8, rot = -3 }) => {
  if (!texto) return null;
  const n = NEON[tom] || NEON.amarelo;
  return <div style={{ position: 'absolute', left: x, top: y, transform: `rotate(${rot}deg)`, background: n.cor, color: C.ink, fontFamily: ANTON, fontSize: 46, letterSpacing: 2, padding: '2px 22px', textTransform: 'uppercase', boxShadow: `7px 7px 0 ${C.ink}`, transformOrigin: 'left top' }}>{texto}</div>;
};

/** Bolinha de letra (A–D): círculo na cor do tom com a letra em tinta. */
const Letra: React.FC<{ letra: string; tom: string; size: number; x: number; y: number; correta?: boolean }> = ({ letra, tom, size, x, y, correta }) => {
  const n = NEON[correta ? 'verde' : tom] || NEON.amarelo;
  return <div style={{ position: 'absolute', left: x, top: y, width: size, height: size, borderRadius: '50%', background: n.cor, color: C.ink, border: `${size * 0.07}px solid ${C.ink}`, boxShadow: `0 0 ${size * 0.35}px ${n.glow}, ${size * 0.08}px ${size * 0.08}px 0 ${C.ink}`, fontFamily: ANTON, fontSize: size * 0.68, lineHeight: `${size * 0.86}px`, textAlign: 'center', boxSizing: 'border-box' }}>{correta ? '✓' : letra}</div>;
};

const Chamada: React.FC<{ texto?: string; tom: string; y?: number; align?: 'center' | 'left' | 'right'; size?: number }> = ({ texto, tom, y = 925, align = 'center', size = 50 }) => {
  if (!texto) return null;
  const n = NEON[tom] || NEON.amarelo;
  return <div style={{ position: 'absolute', left: M, width: W, top: y, textAlign: align, fontFamily: ANTON, fontSize: size, letterSpacing: 3, textTransform: 'uppercase', color: n.cor, textShadow: halo(size, n.cor, n.glow), whiteSpace: 'nowrap' }}>{texto}</div>;
};

const FiguraPost: React.FC<{ pose?: string; humor?: string; height: number; x: number; y: number; flip?: boolean; z?: number }> = ({ pose, humor = 'feliz', height, x, y, flip, z = 3 }) => {
  const poses = Object.keys(useContext(PersonagemCtx).poses || {});
  if (!poses.length) return null;
  return <Figura pose={pose} humor={humor} seed="post" height={height} x={x} y={y} flip={flip} style={{ zIndex: z, filter: 'drop-shadow(0 12px 18px rgba(0,0,0,.6))' }} />;
};

/** Fundo do kit, escurecido na cor do tom, com meio-tom HQ e a vinheta de bordas pretas. */
const Cenario: React.FC<{ fundo: string; tom: string; midiaFundo?: string; dim?: number }> = ({ fundo, tom, midiaFundo, dim = 0 }) => {
  const n = NEON[tom] || NEON.amarelo;
  const tint = fundo === 'solido' ? n.escuro : fundo === 'espiral' ? n.escuro : fundo === 'gradiente' ? n.glow : n.cor;
  return (
    <AbsoluteFill style={{ background: C.ink, overflow: 'hidden' }}>
      <Background kind={fundo as Bg} tint={tint} />
      {fundo === 'espiral' && <AbsoluteFill style={{ background: 'rgba(0,0,0,.38)' }} />}
      {midiaFundo && <AbsoluteFill style={{ filter: 'blur(14px) brightness(.38) saturate(.9)', transform: 'scale(1.15)' }}><Midia id={midiaFundo} /></AbsoluteFill>}
      <AbsoluteFill style={{ opacity: 0.35 }}><Halftone bg="transparent" dot={`${n.glow}`} size={16} drift={false} /></AbsoluteFill>
      {dim > 0 && <AbsoluteFill style={{ background: `rgba(0,0,0,${dim})` }} />}
    </AbsoluteFill>
  );
};
const Vinheta: React.FC = () => <AbsoluteFill style={{ pointerEvents: 'none', boxShadow: 'inset 0 0 150px 30px rgba(0,0,0,.85)', zIndex: 20 }} />;

const Card: React.FC<{ p: PostProps }> = ({ p }) => {
  const tom = p.tom || 'amarelo'; const n = NEON[tom] || NEON.amarelo;
  const { card, titulo = '', texto = '', itens = [], midia, pose, humor, chamada, letra = 'A' } = p;
  const lado = p.lado || 'direita'; const esq = lado === 'esquerda';
  const figura = (h: number, x: number, y: number, flip = false) => <FiguraPost pose={pose} humor={humor} height={h} x={x} y={y} flip={flip} />;
  const tem = Object.keys(useContext(PersonagemCtx).poses || {}).length > 0;
  const moveis = p.numero && p.total && p.numero < p.total;

  if (card === 'capa') {
    return <>
      <Titulo text={titulo} tom={tom} box={{ x: M, y: p.selo ? 165 : 120, w: W, h: (midia ? 395 : 560) - (p.selo ? 45 : 0) }} max={midia ? 190 : 230} valign={midia ? 'top' : 'center'} />
      {midia && <Painel id={midia} tom={tom} x={M + 10} y={560} w={W - 20} h={350} rot={-1.4} foco={p.foco} zoom={p.zoom} />}
      {!midia && tem && figura(520, esq ? 30 : S - figW(520) - 30, S - 460, !esq)}
      {midia && tem && figura(400, esq ? M - 60 : S - figW(400) - M + 60, S - 400 - 40, !esq)}
      <Selo texto={p.selo} tom={tom} />
      <Indicador numero={p.numero} total={p.total} tom={tom} />
      {moveis && <Seta tom={tom} x={M} y={930} align={tem && !esq ? 'left' : 'right'} />}
    </>;
  }
  if (card === 'conteudo') {
    return <>
      {p.numero && <div style={{ position: 'absolute', left: M - 8, top: 40, fontFamily: ANTON, fontSize: 300, lineHeight: 1, color: 'transparent', WebkitTextStroke: `4px ${n.cor}`, opacity: 0.35 }}>{String(p.numero).padStart(2, '0')}</div>}
      <Titulo text={titulo} tom={tom} box={{ x: M, y: 140, w: W, h: midia ? 210 : 230 }} max={130} valign="bottom" />
      {midia ? <>
        <Painel id={midia} tom={tom} x={M + 10} y={385} w={W - 20} h={310} rot={1} foco={p.foco} zoom={p.zoom} />
        <Titulo text={texto} tom={tom} caixa box={{ x: M, y: 735, w: W, h: 180 }} max={62} lh={1.12} />
      </> : <Titulo text={texto} tom={tom} caixa box={{ x: M, y: 400, w: esq ? 560 : W, h: 500 }} max={78} lh={1.14} />}
      {!midia && tem && figura(430, S - figW(430) - 20, S - 400, true)}
      <Indicador numero={p.numero} total={p.total} tom={tom} />
      {moveis && <Seta tom={tom} x={M} y={935} />}
    </>;
  }
  if (card === 'lista') {
    const rows = itens.slice(0, 5); const gap = Math.min(190, (S - 150 - 400) / Math.max(1, rows.length)); const top = 400 + Math.max(0, (S - 150 - 400 - gap * rows.length) / 2);
    return <>
      <Titulo text={titulo} tom={tom} box={{ x: M, y: 130, w: W, h: 230 }} max={120} valign="bottom" />
      {rows.map((item, i) => <React.Fragment key={i}>
        <div style={{ position: 'absolute', left: M, top: top + i * gap, width: 92, height: 92, borderRadius: '50%', border: `5px solid ${n.cor}`, color: n.cor, fontFamily: ANTON, fontSize: 60, lineHeight: '86px', textAlign: 'center', boxShadow: `0 0 22px ${n.glow}, inset 0 0 18px ${n.glow}88`, boxSizing: 'border-box' }}>{i + 1}</div>
        <Titulo text={item} tom={tom} caixa box={{ x: M + 125, y: top + i * gap - 10, w: W - 125, h: 110 }} max={64} lh={1.08} valign="center" />
      </React.Fragment>)}
      <Indicador numero={p.numero} total={p.total} tom={tom} />
      {moveis && <Seta tom={tom} x={M} y={935} />}
    </>;
  }
  if (card === 'citacao') {
    return <>
      <div style={{ position: 'absolute', left: M - 10, top: 70, fontFamily: ANTON, fontSize: 420, lineHeight: 1, color: n.cor, textShadow: halo(420, n.cor, n.glow), opacity: 0.9 }}>“</div>
      <Titulo text={texto || titulo} tom={tom} caixa box={{ x: M, y: 330, w: W, h: 440 }} max={92} lh={1.12} valign="center" />
      {p.autor && <div style={{ position: 'absolute', left: M, top: 810, fontFamily: ANTON, fontSize: 54, letterSpacing: 3, textTransform: 'uppercase', color: n.cor, textShadow: halo(54, n.cor, n.glow) }}>— {p.autor}</div>}
      <Indicador numero={p.numero} total={p.total} tom={tom} />
      {moveis && <Seta tom={tom} x={M} y={935} />}
    </>;
  }
  if (card === 'fecho') {
    return <>
      <Titulo text={titulo} tom={tom} box={{ x: M, y: 120, w: W, h: tem ? 330 : 480 }} max={170} align="center" valign="center" />
      <Chamada texto={chamada} tom={tom} y={tem ? 475 : 650} size={64} />
      {texto && <Titulo text={texto} tom={tom} caixa box={{ x: M, y: tem ? 570 : 760, w: W, h: 110 }} max={48} lh={1.1} align="center" />}
      {tem && figura(420, (S - figW(420)) / 2, S - 420 + 40)}
      <Selo texto={p.selo} tom={tom} />
      <Indicador numero={p.numero} total={p.total} tom={tom} />
    </>;
  }
  if (card === 'divulgacao') {
    return <>
      <Painel id={midia} tom={tom} x={M + 5} y={150} w={W - 10} h={Math.round((W - 26) * 9 / 16) + 16} rot={-1.6} foco={p.foco} zoom={p.zoom}>
        <div style={{ position: 'absolute', left: '50%', top: '50%', width: 130, height: 130, marginLeft: -65, marginTop: -65, borderRadius: '50%', background: n.cor, boxShadow: `0 0 50px ${n.glow}, 6px 6px 0 ${C.ink}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><svg width="60" height="60" viewBox="0 0 60 60"><path d="M16 8 L52 30 L16 52Z" fill={C.ink} /></svg></div>
      </Painel>
      <Titulo text={titulo} tom={tom} box={{ x: M, y: 700, w: tem ? 620 : W, h: 190 }} max={120} valign="center" align={tem ? 'left' : 'center'} />
      <Chamada texto={chamada || 'ASSISTE AGORA'} tom={tom} y={920} align={tem ? 'left' : 'center'} size={52} />
      {tem && figura(430, S - figW(430) - 10, S - 400, true)}
      <Selo texto={p.selo || 'NOVO VÍDEO'} tom={tom} y={M - 20} />
    </>;
  }
  if (card === 'quiz-pergunta' || card === 'enquete-pergunta') {
    const rows = p.limpo ? [] : itens.slice(0, 4); const quiz = card === 'quiz-pergunta';
    return <>
      <Selo texto={p.selo || (quiz ? 'QUIZ' : 'VOCÊ PREFERE?')} tom={tom} />
      <Titulo text={titulo} tom={tom} box={{ x: M, y: 190, w: tem ? W - 220 : W, h: rows.length ? 400 : 640 }} max={150} valign="center" />
      {rows.map((item, i) => {
        const wide = rows.length <= 2; const col = wide ? 0 : i % 2; const row = wide ? i : Math.floor(i / 2); const w = wide ? W : (W - 30) / 2;
        return <div key={i} style={{ position: 'absolute', left: M + col * (w + 30), top: 600 + row * (wide ? 140 : 125), width: w, height: wide ? 120 : 105, display: 'flex', alignItems: 'center', gap: 16, border: `4px solid ${n.cor}`, borderRadius: 16, boxShadow: `0 0 20px ${n.glow}88, inset 0 0 20px ${n.glow}44`, padding: '0 16px', boxSizing: 'border-box' }}>
          <div style={{ fontFamily: ANTON, fontSize: 64, color: n.cor, textShadow: halo(64, n.cor, n.glow), width: 52, textAlign: 'center' }}>{'ABCD'[i]}</div>
          <div style={{ fontFamily: ANTON, fontSize: fitBox(item, w - 110, wide ? 100 : 84, wide ? 66 : 54, 22, 1.05), lineHeight: 1.05, color: '#fff', textShadow: '0 3px 0 rgba(0,0,0,.8)' }}>{item}</div>
        </div>;
      })}
      <Chamada texto={p.limpo ? undefined : chamada || (quiz ? 'COMENTA A RESPOSTA' : 'COMENTA A SUA ESCOLHA')} tom={tom} y={rows.length > 2 ? 905 : 910} size={54} />
      {tem && figura(300, esq ? M - 60 : S - figW(300) - M + 50, 30, !esq)}
      <Indicador numero={p.numero} total={p.total} tom={tom} />
    </>;
  }
  if (card === 'quiz-opcao' || card === 'enquete-opcao') {
    const sem = !midia; const quiz = card === 'quiz-opcao';
    if (p.limpo && midia) return <>
      <AbsoluteFill><Midia id={midia} foco={p.foco} zoom={p.zoom} /></AbsoluteFill>
      <Letra letra={letra} tom={tom} size={190} x={M} y={M} correta={p.correta} />
    </>;
    return <>
      {sem
        ? <Titulo text={texto || titulo} tom={tom} box={{ x: M, y: 200, w: W, h: 700 }} max={190} align="center" valign="center" />
        : <><Painel id={midia} tom={tom} x={M + 15} y={175} w={W - 30} h={600} rot={quiz ? -1 : 1} foco={p.foco} zoom={p.zoom} />
          <Titulo text={texto || titulo} tom={tom} box={{ x: M, y: 800, w: W, h: 150 }} max={100} align="center" valign="center" /></>}
      <Letra letra={letra} tom={tom} size={170} x={M - 20} y={M - 30} correta={p.correta} />
      {p.selo && <Selo texto={p.selo} tom={tom} x={M + 190} y={M + 20} />}
      <Indicador numero={p.numero} total={p.total} tom={tom} />
      {chamada && <Chamada texto={chamada} tom={tom} y={955} size={34} />}
    </>;
  }
  // quiz-gabarito
  return <>
    <Selo texto={p.selo || 'GABARITO'} tom="verde" />
    <Titulo text={titulo || `RESPOSTA: ${letra}`} tom="verde" box={{ x: M, y: 150, w: W, h: 170 }} max={130} valign="center" />
    {midia && <Painel id={midia} tom="verde" x={M + 15} y={345} w={W - 30} h={330} rot={-1} foco={p.foco} zoom={p.zoom} />}
    <Letra letra={letra} tom="verde" size={150} x={M - 20} y={300} correta />
    <Titulo text={texto} tom="verde" caixa box={{ x: M, y: 710, w: tem ? 640 : W, h: 190 }} max={56} lh={1.12} />
    {tem && figura(380, S - figW(380) - 10, S - 360, true)}
    <Chamada texto={chamada} tom="verde" y={935} align={tem ? 'left' : 'center'} size={44} />
  </>;
};

export const Post: React.FC<PostProps> = raw => {
  useAnton();
  const p = resolvePublic(raw) as PostProps;
  const { assets, personagem = { poses: {} }, fundo = 'solido', midiaFundo, card } = p;
  const tom = card === 'quiz-gabarito' ? 'verde' : p.tom || 'amarelo';
  const clean = p.limpo && (card === 'quiz-opcao' || card === 'enquete-opcao') && p.midia;
  return (
    <Assets.Provider value={assets}><PersonagemCtx.Provider value={personagem}>
      <AbsoluteFill style={{ width: S, height: S, overflow: 'hidden', background: C.ink }}>
        {!clean && <Cenario fundo={fundo} tom={tom} midiaFundo={midiaFundo} dim={fundo === 'quadrinhos' ? 0.3 : 0} />}
        <Card p={{ ...p, tom: tom as PostProps['tom'] }} />
        <Vinheta />
      </AbsoluteFill>
    </PersonagemCtx.Provider></Assets.Provider>
  );
};

export const calculatePost: CalculateMetadataFunction<PostProps> = () => ({ width: S, height: S, durationInFrames: 1, fps: 30 });
