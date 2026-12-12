import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const frameState = vi.hoisted(() => ({ frame: 0, width: 1920, height: 1080 }));
vi.mock('remotion', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    useCurrentFrame: () => frameState.frame,
    useVideoConfig: () => ({ width: frameState.width, height: frameState.height, fps: 30, durationInFrames: 180 }),
  };
});

import { Caixinha } from './overlays';
import { FontePersistente } from './passagens';

describe('caixinha fonte', () => {
  beforeEach(() => { frameState.frame = 0; });

  it('para de se mover após a entrada, até o fim do hold', () => {
    const extra = { tipo: 'caixinha', preset: 'fonte', texto: 'ULTIMATO · 2019', canto: 'superior-direito' };
    const styleAt = frame => {
      frameState.frame = frame;
      const markup = renderToStaticMarkup(<Caixinha extra={extra} local={frame} len={120} />);
      return markup.match(/data-caixinha="fonte" style="([^"]+)"/)?.[1];
    };
    const entered = styleAt(20);
    expect(styleAt(45)).toBe(entered);
    expect(styleAt(90)).toBe(entered);
  });

  it('só leva a caixa de fonte com cobrirBorda até a borda direita', () => {
    const markup = extra => renderToStaticMarkup(<Caixinha extra={extra} local={20} len={120} />);
    const defaultFont = markup({ tipo: 'caixinha', preset: 'fonte', texto: 'ULTIMATO', canto: 'inferior-direito' });
    const edgeFont = markup({ tipo: 'caixinha', preset: 'fonte', texto: 'ULTIMATO', canto: 'inferior-direito', cobrirBorda: true });
    const otherCta = markup({ tipo: 'caixinha', preset: 'like', canto: 'inferior-direito', cobrirBorda: true });
    expect(defaultFont).toMatch(/right:67\.2px/);
    expect(edgeFont).toMatch(/right:0(?:px)?/);
    expect(otherCta).toMatch(/right:67\.2px/);
    expect(edgeFont).toContain('ULTIMATO');
  });

  it('pinta a máscara opaca desde o primeiro frame, atrás do cartão animado', () => {
    frameState.frame = 0;
    const html = renderToStaticMarkup(<FontePersistente extra={{ tipo: 'caixinha', preset: 'fonte', texto: 'ULTIMATO · 2019', canto: 'inferior-direito', cobrirBorda: true }} len={120} />);
    const mask = html.match(/<div[^>]*data-fonte-mascara[^>]*>/)?.[0];
    const style = mask?.match(/style="([^"]+)"/)?.[1];
    expect(style).toContain('right:0;');
    expect(style).toContain('bottom:81px');
    expect(style).toContain('width:480px');
    expect(style).toContain('height:102.6px');
    expect(style).toContain('background:#0E0E12');
    expect(style).not.toContain('transform');
    expect(html.indexOf('data-fonte-mascara')).toBeLessThan(html.indexOf('data-caixinha="fonte"'));
  });
});
