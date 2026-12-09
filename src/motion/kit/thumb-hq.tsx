import React from 'react';
import { AbsoluteFill } from 'remotion';
import { HQ_DEFAULTS } from '../../core/thumbnail';
import { ANTON, C } from './fx';

export type HqBox = { x: number; y: number; width: number; size: number; rotate: number };
export type HqBoxes = { statement?: Partial<HqBox>; question?: Partial<HqBox>; dots?: number };


const Caixa: React.FC<{ box: HqBox; text: string; bg: string; fg: string; dots?: number; sx: number; sy: number; testid: string }> = ({ box, text, bg, fg, dots = 0, sx, sy, testid }) => (
  <div data-testid={testid} style={{ position: 'absolute', left: box.x * sx, top: box.y * sy, width: box.width * sx, boxSizing: 'border-box', transform: `rotate(${box.rotate}deg)`, transformOrigin: 'top left',
    background: bg, border: `${5 * sy}px solid ${C.ink}`, boxShadow: `${9 * sx}px ${9 * sy}px 0 ${C.ink}`, padding: `${box.size * .14 * sy}px ${box.size * .3 * sx}px`, overflow: 'hidden' }}>
    {dots > 0 && <div style={{ position: 'absolute', inset: 0, opacity: dots, backgroundImage: 'radial-gradient(circle, rgba(0,0,0,.55) 28%, transparent 32%)', backgroundSize: `${10 * sy}px ${10 * sy}px`, WebkitMaskImage: 'radial-gradient(ellipse 90% 90% at 100% 100%, #000 0%, transparent 75%)', maskImage: 'radial-gradient(ellipse 90% 90% at 100% 100%, #000 0%, transparent 75%)' } as React.CSSProperties} />}
    <div style={{ position: 'relative', fontFamily: ANTON, fontSize: box.size * sy, lineHeight: 1.02, textTransform: 'uppercase', color: fg, letterSpacing: box.size * sy * .01, overflowWrap: 'break-word' }}>{text}</div>
  </div>
);

/** Layout `hq`: a mídia em tela cheia e duas caixas de quadrinho opcionais: a amarela (afirmação, só com texto) e a vermelha (pergunta, só com pergunta). Sem as duas é o modo imagem. */
export const HqLayout: React.FC<{ width: number; height: number; texto: string; pergunta?: string; hqBoxes?: HqBoxes; media: React.ReactNode; children?: React.ReactNode }> = ({ width, height, texto, pergunta, hqBoxes, media, children }) => {
  const sx = width / 1280, sy = height / 720;
  const statement = { ...HQ_DEFAULTS.statement, ...hqBoxes?.statement }, question = { ...HQ_DEFAULTS.question, ...hqBoxes?.question };
  const afirmacao = texto.replace(/\*/g, '').split('\n').map(l => l.trim()).filter(Boolean).join(' ');
  const duvida = pergunta?.replace(/\*/g, '').trim();
  return (
    <AbsoluteFill style={{ background: C.ink, overflow: 'hidden' }}>
      {media}
      {afirmacao && <Caixa testid="hq-afirmacao" box={statement} text={afirmacao} bg={C.yellow} fg={C.ink} dots={hqBoxes?.dots ?? .35} sx={sx} sy={sy} />}
      {duvida && <Caixa testid="hq-pergunta" box={question} text={duvida} bg={C.red} fg={C.white} sx={sx} sy={sy} />}
      {children}
    </AbsoluteFill>
  );
};
