import React, { useId } from 'react';
import { AbsoluteFill } from 'remotion';
import { CINEMA_GRADE } from '../../core/thumbnail';

export type Grade = { preset?: 'nenhum' | 'cinema'; contrast?: number; saturation?: number; brightness?: number; curve?: number; warmth?: number; teal?: number; sharpen?: number; vignette?: number };

const NEUTRO = { contrast: 1, saturation: 1, brightness: 1, curve: 0, warmth: 0, teal: 0, sharpen: 0, vignette: 0 };

/** Preenche só os valores ausentes com o preset e o neutro; `null` quando a grade não muda nada. */
export const resolveGrade = (g?: Grade): typeof NEUTRO | null => {
  if (!g) return null;
  const base = g.preset === 'cinema' ? CINEMA_GRADE : NEUTRO;
  const r = { ...NEUTRO };
  for (const k of Object.keys(NEUTRO) as (keyof typeof NEUTRO)[]) r[k] = g[k] ?? base[k];
  return (Object.keys(NEUTRO) as (keyof typeof NEUTRO)[]).every(k => r[k] === NEUTRO[k]) ? null : r;
};

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const PONTOS = 9;
const tabela = (canal: 'r' | 'g' | 'b', g: typeof NEUTRO) => Array.from({ length: PONTOS }, (_, i) => {
  const t = i / (PONTOS - 1), s = t * t * (3 - 2 * t);
  let v = t + g.curve * (s - t);
  const sombra = (1 - t) ** 2, realce = t * t;
  if (canal === 'r') v += g.warmth * .06 * realce - g.teal * .04 * sombra;
  if (canal === 'g') v += g.teal * .04 * sombra;
  if (canal === 'b') v += g.teal * .08 * sombra - g.warmth * .08 * realce;
  return +clamp(v).toFixed(4);
}).join(' ');

/**
 * Correção de cor da thumbnail: filtro SVG (curva, calor, azul-petróleo, nitidez) + contraste/saturação/brilho em CSS
 * + vinheta por cima. Sem grade (ou neutra) devolve os filhos intactos.
 */
export const GradeLayer: React.FC<{ grade?: Grade; vignette?: boolean; children: React.ReactNode }> = ({ grade, vignette = true, children }) => {
  const id = 'tg' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const g = resolveGrade(grade);
  if (!g) return <>{children}</>;
  const cor = g.curve > 0 || g.teal > 0 || g.warmth > 0, nitido = g.sharpen > 0;
  const k = g.sharpen;
  const filtro = cor || nitido ? `url(#${id}) ` : '';
  return (
    <>
      {(cor || nitido) && <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true"><defs>
        <filter id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
          {nitido && <feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix={`0 ${-k} 0 ${-k} ${1 + 4 * k} ${-k} 0 ${-k} 0`} />}
          {cor && <feComponentTransfer>
            <feFuncR type="table" tableValues={tabela('r', g)} />
            <feFuncG type="table" tableValues={tabela('g', g)} />
            <feFuncB type="table" tableValues={tabela('b', g)} />
          </feComponentTransfer>}
        </filter>
      </defs></svg>}
      <AbsoluteFill data-testid="thumb-grade" style={{ filter: `${filtro}contrast(${g.contrast}) saturate(${g.saturation}) brightness(${g.brightness})` }}>{children}</AbsoluteFill>
      {vignette && g.vignette > 0 && <AbsoluteFill data-testid="thumb-vinheta" style={{ pointerEvents: 'none', background: `radial-gradient(ellipse 75% 75% at 50% 50%, transparent 45%, rgba(0,0,0,${+(g.vignette * .8).toFixed(3)}) 100%)` }} />}
    </>
  );
};
