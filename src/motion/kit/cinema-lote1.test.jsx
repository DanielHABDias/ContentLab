// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
const clock = vi.hoisted(() => ({ frame: 0, width: 1920, height: 1080 }));
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => clock.frame, useVideoConfig: () => ({ width: clock.width, height: clock.height, fps: 30, durationInFrames: 300 }) }));
import { SCENES } from './scenes';
import { ENTRADAS_TITULO } from './titulo';
import { LuzCinema } from './fx';
import catalog from './catalog.json';

afterEach(() => { cleanup(); Object.assign(clock, { frame: 0, width: 1920, height: 1080 }); });

test('LuzCinema draws the key light, the halftone shadow, the vignette and flashes only near their frame', () => {
  clock.frame = 40;
  const quiet = render(<LuzCinema flashes={[5]}/>).container;
  expect(quiet.querySelector('[data-halftone-luz]').style.maskImage || quiet.querySelector('[data-halftone-luz]').getAttribute('style')).toBeTruthy();
  expect(quiet.querySelector('[data-vinheta="baixo"]')).toBeTruthy();
  expect(quiet.querySelector('[data-flash]')).toBeNull();
  cleanup(); clock.frame = 6;
  expect(render(<LuzCinema flashes={[5]}/>).container.querySelector('[data-flash]')).toBeTruthy();
  cleanup();
  expect(render(<LuzCinema halftone={false}/>).container.querySelector('[data-halftone-luz]')).toBeNull();
});

test('every titulo entrada renders its word with the cinema light', () => {
  const Titulo = SCENES.titulo;
  const marks = { estouro: null, queda: '[data-queda]', escrito: '[data-escrito]', abrir: '[data-abrir]', pular: '[data-pular]' };
  expect(ENTRADAS_TITULO.sort()).toEqual(Object.keys(marks).sort());
  ENTRADAS_TITULO.forEach(entrada => {
    clock.frame = 30;
    const { container, unmount } = render(<Titulo len={120} palavras={['UM', 'DOIS']} entrada={entrada} fundo="solido"/>);
    expect(container.querySelector('[data-luz-cinema]')).toBeTruthy();
    if (marks[entrada]) expect(container.querySelector(marks[entrada])).toBeTruthy();
    expect(container.textContent).toContain('UM');
    unmount();
  });
});

test('titulo escrito traces the outline before the fill, pular starts below the frame and lands', () => {
  const Titulo = SCENES.titulo;
  clock.frame = 4;
  const w = render(<Titulo len={120} palavras={['OI']} entrada="escrito" fundo="solido"/>).container.querySelector('[data-escrito]');
  const [outline, fill] = w.querySelectorAll('span');
  expect(outline.style.clipPath).toContain('inset');
  expect(fill.style.clipPath).not.toBe(outline.style.clipPath);
  cleanup(); clock.frame = 0;
  const jump0 = render(<Titulo len={120} palavras={['OI']} entrada="pular" fundo="solido"/>).container.querySelector('[data-pular]');
  expect(parseFloat(jump0.style.transform.match(/translateY\(([-\d.]+)px/)[1])).toBeGreaterThan(500);
  cleanup(); clock.frame = 60;
  const jump1 = render(<Titulo len={120} palavras={['OI']} entrada="pular" fundo="solido"/>).container.querySelector('[data-pular]');
  expect(parseFloat(jump1.style.transform.match(/translateY\(([-\d.]+)px/)[1])).toBeCloseTo(0, 0);
});

test('frase keeps the contoured box in every estilo', () => {
  const Frase = SCENES.frase;
  ['caixas', 'maquina', 'carimbo', 'camera'].forEach(estilo => {
    clock.frame = 80;
    const { container, unmount } = render(<Frase len={150} linhas={['uma fraqueza', 'não diminui']} estilo={estilo} fundo="solido"/>);
    const linhas = container.querySelectorAll('[data-linha]');
    expect(linhas.length).toBe(2);
    expect(linhas[0].style.boxShadow).toContain('10px 10px');
    expect(container.querySelector('[data-luz-cinema]')).toBeTruthy();
    unmount();
  });
});

test('numero is a neon counter, not a chart, and the catalog describes it', () => {
  clock.frame = 120;
  const { container } = render(<SCENES.numero len={150} valor={94} de={13} sufixo="%" rotulo="Interesse" marcos={['A', 'B']}/>);
  expect(container.querySelector('[data-numero]').textContent).toBe('94%');
  expect(container.querySelectorAll('[data-neon]').length).toBeGreaterThan(3);
  expect(container.querySelector('polyline')).toBeNull();
  expect(catalog.cenas.numero.uso).toContain('neon');
  ['escrito', 'abrir', 'pular'].forEach(v => expect(catalog.cenas.titulo.variantes[v].previa.segundos).toBeGreaterThan(0));
  ['maquina', 'carimbo', 'camera'].forEach(v => expect(catalog.cenas.frase.variantes[v].exemplo.estilo).toBe(v));
});
