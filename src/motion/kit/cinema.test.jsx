// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
const clock = vi.hoisted(() => ({ frame: 0, width: 1920, height: 1080 }));
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => clock.frame, useVideoConfig: () => ({ width: clock.width, height: clock.height, fps: 30, durationInFrames: 300 }) }));
import { Assets } from './stage';
import { SCENES } from './scenes';
import { FalaFlutuante, estadoCamera, resolverCamera, tempoFala } from './cinema';
import { Extras } from './overlays';
import { motionBeatSchema, MOTION_SCENES } from '../../core/contracts.js';
import catalog from './catalog.json';

afterEach(() => { cleanup(); Object.assign(clock, { frame: 0, width: 1920, height: 1080 }); });
const assets = { a: { src: 'a.jpg', kind: 'image', w: 1600, h: 900 }, v: { src: 'v.mp4', kind: 'video', w: 1920, h: 1080 }, p: { src: 'p.png', kind: 'image', w: 600, h: 1000 }, q: { src: 'q.png', kind: 'image', w: 600, h: 1000 } };
const withAssets = node => render(<Assets.Provider value={assets}>{node}</Assets.Provider>);

test('falaFlutuante shows one word at a time, beside the head, on the empty side', () => {
  const spec = { ancora: { x: 0.3, y: 0.4 }, palavras: ['NOSSA', 'BATALHA', { texto: 'LENDÁRIA', at: 2 }], at: 0.5 };
  expect(tempoFala(spec).map(p => [p.texto, p.de])).toEqual([['NOSSA', 0.5], ['BATALHA', 1.1], ['LENDÁRIA', 2]]);
  clock.frame = 5;
  expect(render(<FalaFlutuante spec={spec}/>).container.textContent).toBe('');
  cleanup(); clock.frame = 40;
  const { container } = render(<FalaFlutuante spec={spec}/>);
  const word = container.querySelector('[data-fala]');
  expect(word.textContent).toBe('BATALHA');
  // Head on the left third: the word goes to its right, left-aligned and without a box.
  expect(word.style.left).toBe(`${(0.3 + 0.08) * 1920}px`);
  expect(word.style.background).toBe('');
});

test('only the first word slides in with a motion trail; later words cut in place', () => {
  const spec = { ancora: { x: 0.7, y: 0.4 }, palavras: ['UMA', 'DUAS'] };
  clock.frame = 1;
  const first = render(<FalaFlutuante spec={spec}/>).container;
  expect(first.querySelectorAll('div[style*="blur"]').length).toBeGreaterThan(1);
  expect(first.querySelector('[data-fala]').style.right).toBeTruthy();
  cleanup(); clock.frame = 19;
  const second = render(<FalaFlutuante spec={spec}/>).container;
  expect(second.querySelector('[data-fala]').textContent).toBe('DUAS');
  expect(second.querySelectorAll('div[style*="blur"]').length).toBe(0);
});

test('zoomRosto starts on the face and opens to the whole frame, never showing the media edge', () => {
  const cam = resolverCamera({ preset: 'zoomRosto', rosto: { x: 0.1, y: 0.2 } }, 5);
  const start = estadoCamera(cam, 0, 5); const end = estadoCamera(cam, 5, 5);
  expect(start.s).toBeCloseTo(2.4, 1);
  expect(start.x).toBeCloseTo(0.5 / start.s, 3);
  expect(end.s).toBeLessThan(1.05);
  expect(end.x).toBeCloseTo(0.5, 2);
  const close = resolverCamera({ preset: 'fecharRosto', rosto: { x: 0.5, y: 0.3 } }, 4);
  expect(estadoCamera(close, 0, 4).s).toBeCloseTo(1, 1);
  expect(estadoCamera(close, 4, 4).s).toBeGreaterThan(2.3);
});

test('evidencia with camera works for video and anchors the floating words to the media point', () => {
  clock.frame = 60;
  const { container } = withAssets(<SCENES.evidencia len={150} midia="media:v" cheia camera={{ preset: 'zoomRosto', rosto: { x: 0.3, y: 0.4 } }} fala={{ ancora: { x: 0.3, y: 0.4 }, palavras: ['OLHA'], at: 1.5 }}/>);
  expect(container.querySelector('video[src="v.mp4"]')).toBeTruthy();
  expect(container.innerHTML).toContain('scale(');
  expect(container.querySelector('[data-fala]').textContent).toBe('OLHA');
});

test('extras accept falaFlutuante and the beat accepts faixas', () => {
  const beat = motionBeatSchema.parse({ id: 'b', scene: 'evidencia', at: 0, duration: 3, props: { midia: 'media:a' }, faixas: 'cinema', extras: [{ tipo: 'falaFlutuante', ancora: { x: 0.3, y: 0.4 }, palavras: ['UM', { texto: 'DOIS', at: 1 }] }] });
  expect(beat.faixas).toBe('cinema');
  clock.frame = 35;
  const { container } = render(<Extras extras={beat.extras} fps={30} beatLen={90}/>);
  expect(container.textContent).toBe('DOIS');
});

test('cartaz: title falls behind the central PNG, then letterbox and push to the eyes', () => {
  const props = { modo: 'cartaz', personagem: 'media:p', grupo: ['media:q', 'media:q'], titulo: 'PERDER' };
  clock.frame = 2;
  const early = withAssets(<SCENES.apresentacaoPersonagem len={200} {...props}/>).container;
  expect(early.querySelector('[data-queda]')).toBeNull();
  expect(early.querySelectorAll('img[src="q.png"]').length).toBe(2);
  cleanup(); clock.frame = 90;
  const mid = withAssets(<SCENES.apresentacaoPersonagem len={200} {...props}/>).container;
  const title = mid.querySelector('[data-queda]');
  expect(title.textContent).toBe('PERDER');
  // Behind: the title is drawn before the central PNG.
  expect(title.compareDocumentPosition(mid.querySelector('img[src="p.png"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(mid.querySelector('[data-faixa]')).toBeNull();
  cleanup(); clock.frame = 190;
  const end = withAssets(<SCENES.apresentacaoPersonagem len={200} {...props}/>).container;
  expect(parseFloat(end.querySelector('[data-faixa="cima"]').style.height)).toBeGreaterThan(100);
});

test('titulo has the falling-letters entry and the stacked mode (former tituloMutante)', () => {
  clock.frame = 30;
  const queda = render(<SCENES.titulo len={60} palavras={['PERDER']} entrada="queda" fundo="gradiente"/>).container;
  expect(queda.querySelector('[data-queda]').textContent).toBe('PERDER');
  cleanup(); clock.frame = 140;
  const stack = render(<SCENES.titulo len={150} palavras={['ELE', 'NUNCA']} modo="empilhar"/>).container;
  expect(stack.textContent).toContain('ELE'); expect(stack.textContent).toContain('NUNCA');
});

test('every kit scene has an example and a preview length, and removed scenes are gone', () => {
  for (const name of MOTION_SCENES) {
    expect(catalog.cenas[name]?.exemplo, name).toBeTruthy();
    expect(catalog.cenas[name]?.previa?.segundos, name).toBeGreaterThan(0);
  }
  ['detalheContexto', 'tituloMutante', 'palavraRecortada', 'elencoProfundo', 'gradeCrescente'].forEach(name => {
    expect(MOTION_SCENES).not.toContain(name); expect(SCENES[name]).toBeUndefined();
  });
  expect(catalog.fundos).toEqual(expect.arrayContaining(['gradiente', 'grade-neon']));
});

test('capaQuadrinho frames the media as a comic cover and the PNG breaks out of the frame', () => {
  clock.frame = 40;
  const { container } = withAssets(<SCENES.capaQuadrinho len={150} midia="media:p" logo="HULK" numero="Nº 1" selo="ESTREIA" textoLateral="ONDE TUDO COMEÇOU"/>);
  expect(container.querySelector('[data-capa="capa"]')).toBeTruthy();
  expect(container.textContent).toContain('HULK'); expect(container.textContent).toContain('ONDE TUDO COMEÇOU');
  const png = container.querySelector('img[src="p.png"]');
  expect(parseFloat(png.style.height)).toBeGreaterThan(0);
  cleanup();
  const polaroide = withAssets(<SCENES.capaQuadrinho len={150} midia="media:a" moldura="polaroide" logo="1986"/>).container;
  expect(polaroide.querySelector('[data-capa="polaroide"]')).toBeTruthy();
});

test('mesaPolaroid drops the cards one by one and dives into the highlighted photo', () => {
  const fotos = [{ midia: 'media:a', rotulo: 'A' }, { midia: 'media:a', rotulo: 'B' }, { midia: 'media:a', rotulo: 'C' }];
  clock.frame = 5;
  expect(withAssets(<SCENES.mesaPolaroid len={180} fotos={fotos}/>).container.querySelectorAll('[data-cartao]').length).toBe(1);
  cleanup(); clock.frame = 179;
  const end = withAssets(<SCENES.mesaPolaroid len={180} fotos={fotos} destaque={1}/>).container;
  expect(end.querySelectorAll('[data-cartao]').length).toBe(3);
  const scale = parseFloat(end.firstChild.firstChild.style.transform.match(/scale\(([\d.]+)\)/)[1]);
  expect(scale).toBeGreaterThan(4);
});
