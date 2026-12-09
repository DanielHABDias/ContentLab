// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => 0, useVideoConfig: () => ({ width: 1280, height: 720, fps: 30, durationInFrames: 1 }) }));
import { Thumbnail } from './Thumbnail';

Object.defineProperty(document, 'fonts', { value: new Set([{ family: 'Anton', status: 'loaded' }]), configurable: true });
afterEach(cleanup);
const assets = { a: { src: 'a.jpg', kind: 'image', w: 1600, h: 900 } };
const base = { assets, midia: 'media:a', texto: 'ELE VOLTOU' };

test('sem grade o DOM não tem filtro nem vinheta, em todos os layouts', () => {
  for (const layout of ['lado', 'centro', 'palavra', 'hq']) {
    const { container, unmount } = render(<Thumbnail {...base} layout={layout} fundo={layout === 'lado' ? 'cena' : 'preto'} />);
    expect(container.innerHTML, layout).not.toContain('url(#');
    expect(container.querySelector('svg filter'), layout).toBeNull();
    unmount();
  }
});

test('grade neutra equivale a sem grade', () => {
  const { container } = render(<Thumbnail {...base} layout="palavra" grade={{ preset: 'nenhum' }} />);
  expect(container.innerHTML).not.toContain('url(#');
});

test('com grade há filtro SVG referenciado por id único e vinheta', () => {
  const { container } = render(<Thumbnail {...base} layout="palavra" grade={{ preset: 'cinema' }} />);
  const filtro = container.querySelector('filter');
  expect(filtro).toBeTruthy();
  expect(filtro.querySelector('feConvolveMatrix')).toBeTruthy();
  expect(filtro.querySelectorAll('feComponentTransfer > *').length).toBe(3);
  expect(container.querySelector('[data-testid="thumb-grade"]').getAttribute('style')).toMatch(new RegExp(`url\\("?#${filtro.id}"?\\)`));
  expect(container.querySelector('[data-testid="thumb-vinheta"]')).toBeTruthy();
  const outra = render(<Thumbnail {...base} layout="palavra" grade={{ preset: 'cinema' }} />).container.querySelector('filter');
  expect(outra.id).not.toBe(filtro.id);
});

test('layout hq mostra as duas caixas com o texto e a grade só na mídia', () => {
  const { container } = render(<Thumbnail {...base} texto="*ELE* VOLTOU" pergunta="E AGORA?" layout="hq" grade={{ preset: 'cinema' }} />);
  expect(container.querySelector('[data-testid="hq-afirmacao"]').textContent).toBe('ELE VOLTOU');
  expect(container.querySelector('[data-testid="hq-pergunta"]').textContent).toBe('E AGORA?');
  expect(container.querySelector('[data-testid="thumb-grade"] [data-testid="hq-afirmacao"]')).toBeNull();
});

test('hq sem texto e sem pergunta é só a imagem: nenhuma caixa', () => {
  const { container } = render(<Thumbnail {...base} texto="" layout="hq" grade={{ preset: 'cinema' }} />);
  expect(container.querySelector('[data-testid="hq-afirmacao"]')).toBeNull();
  expect(container.querySelector('[data-testid="hq-pergunta"]')).toBeNull();
  expect(container.querySelector('[data-testid="thumb-grade"]')).toBeTruthy();
});

test('hq sem pergunta mostra só a caixa amarela, e hqBoxes move a caixa', () => {
  const { container } = render(<Thumbnail {...base} layout="hq" hqBoxes={{ statement: { x: 100 } }} />);
  const amarela = container.querySelector('[data-testid="hq-afirmacao"]');
  expect(amarela).toBeTruthy();
  expect(container.querySelector('[data-testid="hq-pergunta"]')).toBeNull();
  expect(amarela.style.left).toBe('100px');
  expect(amarela.style.width).toBe('560px');
});

test('textoX desloca a palavra no layout palavra', () => {
  const { container } = render(<Thumbnail {...base} layout="palavra" textoX={.7} />);
  expect(container.innerHTML).toContain('translateX(256px)');
});
