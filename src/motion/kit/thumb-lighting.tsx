import React from 'react';
import { AbsoluteFill } from 'remotion';

/** Light painted through the original cutout's alpha, never across the typography or background. */
export function CutoutLight({ src, focus = '50% 0%', zoom = 1, value }: { src: string; focus?: string; zoom?: number; value: { key?: number; fill?: number; rim?: number } }) {
  const { key = .65, fill = .3, rim = .5 } = value;
  const mask: React.CSSProperties = { pointerEvents: 'none',
    maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")`, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: focus, WebkitMaskPosition: focus,
    transform: zoom !== 1 ? `scale(${zoom})` : undefined, transformOrigin: focus };
  // Blend on the masked element itself: a masked parent would isolate its children
  // from the photo and turn soft light into a washed-out normal paint layer.
  return <>
    <AbsoluteFill data-testid="cutout-light" style={{ ...mask, mixBlendMode: 'soft-light', background: `radial-gradient(ellipse 28% 38% at 57% 36%, rgba(255,237,215,${key * .32}) 0%, transparent 90%)` }}/>
    <AbsoluteFill style={{ ...mask, mixBlendMode: 'screen', background: `radial-gradient(ellipse 34% 42% at 40% 40%, rgba(176,210,240,${fill * .08}) 0%, transparent 90%)` }}/>
    <AbsoluteFill style={{ ...mask, mixBlendMode: 'screen', background: `linear-gradient(108deg, rgba(53,155,255,${rim * .22}) 0%, transparent 44%, transparent 65%, rgba(255,201,147,${rim * .16}) 100%)` }}/>
  </>;
}
