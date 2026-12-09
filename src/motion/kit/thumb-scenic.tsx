import React, { useEffect, useId, useMemo, useState } from 'react';
import { cancelRender, continueRender, delayRender, staticFile } from 'remotion';
import { scenicTypeLayout, SCENIC_COLORS, SCENIC_FONTS } from '../../core/scenic-type';

/** Fail visibly rather than export fallback glyphs with different metrics. */
export function useScenicFont(font: keyof typeof SCENIC_FONTS, url?: string) {
  const spec = SCENIC_FONTS[font];
  const [ready, setReady] = useState('');
  const handle = useMemo(() => delayRender(`Fonte ${spec.family} da thumbnail`), [font, url]);
  useEffect(() => {
    const loaded = [...document.fonts].some(f => f.family.replace(/["']/g, '') === spec.family && f.weight === spec.weight && f.status === 'loaded');
    const load = loaded ? Promise.resolve() : new FontFace(spec.family, `url(${url || staticFile(`brand/${spec.file}`)})`, { weight: spec.weight }).load().then(f => { document.fonts.add(f); });
    load.then(() => { setReady(font); continueRender(handle); }).catch(cancelRender);
  }, [handle, url, font]);
  return ready === font;
}

export function ScenicWord({ text, options, width, height, tone, fontUrl }: { text: string; options?: { font?: keyof typeof SCENIC_FONTS; splitAt?: number; gap?: number; weight?: number; height?: number; bottom?: number; compactAccents?: boolean; omitAccents?: boolean; colorUntil?: number; glow?: number; shadow?: boolean }; width: number; height: number; tone: string; fontUrl?: string }) {
  const font = options?.font || 'teko';
  const ready = useScenicFont(font, fontUrl);
  const id = `scenic-${useId().replace(/:/g, '')}`;
  const fit = scenicTypeLayout(text, options, width, height);
  if (fit.error || !ready) return null;
  const color = SCENIC_COLORS[tone] || SCENIC_COLORS.azul;
  const colorUntil = options?.colorUntil ?? .35;
  const gradientTop = (fit.top - fit.baseline) / fit.scaleY;
  const gradientBottom = (fit.bottom - fit.baseline) / fit.scaleY;
  return <svg data-testid="scenic-word" data-compression={fit.compression} role="img" aria-label={fit.text} width={width} height={height} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
    <defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={gradientTop} y2={gradientBottom}>
      <stop offset="0" stopColor={color}/><stop offset={colorUntil} stopColor={color}/><stop offset={options?.colorUntil === undefined ? .85 : .96} stopColor="#FFFFFF"/><stop offset="1" stopColor="#FFFFFF"/>
    </linearGradient>
      <linearGradient id={`${id}-glow`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={gradientTop} y2={gradientBottom}><stop offset="0" stopColor={color}/><stop offset={colorUntil} stopColor={color} stopOpacity=".7"/><stop offset=".82" stopColor={color} stopOpacity="0"/></linearGradient>
      <filter id={`${id}-blur`} x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation={height * .006}/></filter>
      {fit.glyphs.filter(g => g.mark).map(g => <clipPath key={g.index} id={`${id}-accent-${g.index}`}><rect x={g.mark.bounds[0] - 1} y={g.mark.bounds[1] - 1} width={g.mark.bounds[2] - g.mark.bounds[0] + 2} height={g.mark.bounds[3] - g.mark.bounds[1] + 2}/></clipPath>)}
    <g id={`${id}-letters`} fontFamily={SCENIC_FONTS[font].family} fontWeight={fit.weight} fontSize="1000" style={{ fontKerning: 'none', fontVariantLigatures: 'none' }}>
      {fit.glyphs.map(g => <g key={g.index} transform={`translate(${g.x} ${fit.baseline})`}><g transform={`scale(${fit.scaleX} ${fit.scaleY})`}>
        <text>{g.body}</text>
        {g.mark && <g transform={`translate(${g.mark.dx} ${g.mark.dy}) scale(${g.mark.scale})`}><text fill={SCENIC_COLORS[tone] || SCENIC_COLORS.azul} clipPath={`url(#${id}-accent-${g.index})`}>{g.char}</text></g>}
      </g></g>)}
    </g></defs>
    {Boolean(options?.glow) && <use href={`#${id}-letters`} fill={`url(#${id}-glow)`} opacity={options.glow} filter={`url(#${id}-blur)`}/>}
    <use href={`#${id}-letters`} fill={`url(#${id})`} style={{ filter: options?.shadow ? `drop-shadow(0 ${height * .006}px ${height * .01}px #000c)` : undefined }}/>
  </svg>;
}
