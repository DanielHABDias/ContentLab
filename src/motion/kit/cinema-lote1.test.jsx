// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
const clock = vi.hoisted(() => ({ frame: 0, width: 1920, height: 1080 }));
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => clock.frame, useVideoConfig: () => ({ width: clock.width, height: clock.height, fps: 30, durationInFrames: 300 }) }));
import { Assets } from './stage';
import { SCENES } from './scenes';
import * as HUD from './cinema-cenas';
import { ENTRADAS_TITULO } from './titulo';
import { LuzCinema } from './fx';
import catalog from './catalog.json';
import { MOTION_SCENES } from '../../core/contracts.js';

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
  const marks = { estouro: null, queda: '[data-queda]', escrito: '[data-escrito]', abrir: '[data-abrir]', pular: '[data-pular]', mascara: '[data-mascara]' };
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

test('elencoCinema and the cartaz accept up to 10 PNGs and the cast stagger in two rows', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ midia: 'media:p', nome: `P${i}` }));
  clock.frame = 60;
  const assets = { p: { src: 'p.png', kind: 'image', w: 600, h: 1000 } };
  const { container } = render(<Assets.Provider value={assets}><SCENES.elencoCinema len={150} personagens={many} roteiro={[{ foco: 'todos' }]}/></Assets.Provider>);
  expect(container.querySelectorAll('[data-ator]').length).toBe(10);
  const tops = [...container.querySelectorAll('[data-ator]')].map(e => e.style.top);
  expect(new Set(tops).size).toBeGreaterThan(1);
  cleanup();
  const cartaz = render(<Assets.Provider value={assets}><SCENES.apresentacaoPersonagem len={150} modo="cartaz" personagem="media:p" grupo={Array(12).fill('media:p')} titulo="X"/></Assets.Provider>).container;
  expect(cartaz.querySelectorAll('img[src="p.png"]').length).toBe(10);
});

test('personagem enquadramentos and entradas render with the cinema light and the text', () => {
  ['inteiro', 'meio', 'close'].forEach(enquadramento => ['pulo', 'deslizar'].forEach(entrada => {
    clock.frame = 30;
    const { container, unmount } = render(<SCENES.personagem len={120} texto="OI" enquadramento={enquadramento} entrada={entrada}/>);
    expect(container.querySelector('[data-luz-cinema]')).toBeTruthy();
    expect(container.textContent).toContain('OI');
    unmount();
  }));
});

test('paginaDeitada lights the table, paints the marca and ends on a neon word', () => {
  const assets = { a: { src: 'a.jpg', kind: 'image', w: 800, h: 1200 } };
  clock.frame = 135;
  const { container } = render(<Assets.Provider value={assets}><SCENES.paginaDeitada len={150} midia="media:a" palavra="OLHA" marca={{ x: 0.1, y: 0.3, w: 0.6, h: 0.08 }}/></Assets.Provider>);
  expect(container.querySelector('[data-marca]').style.left).toBe('10%');
  expect(container.querySelector('[data-neon]').textContent).toBe('OLHA');
  expect(container.querySelector('[data-luz-cinema]')).toBeTruthy();
});

test('mesaQuadrinhos drops comic panels one by one and dives into the chosen one', () => {
  const assets = { a: { src: 'a.jpg', kind: 'image', w: 1600, h: 900 } };
  const paineis = [{ midia: 'media:a', legenda: '1962', onomatopeia: 'POW' }, { midia: 'media:a', formato: 'retrato' }, { midia: 'media:a' }];
  expect(MOTION_SCENES).toContain('mesaQuadrinhos');
  expect(catalog.cenas.mesaQuadrinhos.previa.segundos).toBeGreaterThan(0);
  clock.frame = 3;
  expect(render(<Assets.Provider value={assets}><SCENES.mesaQuadrinhos len={180} paineis={paineis}/></Assets.Provider>).container.querySelectorAll('[data-painel]').length).toBe(0);
  cleanup(); clock.frame = 60;
  const { container } = render(<Assets.Provider value={assets}><SCENES.mesaQuadrinhos len={180} paineis={paineis}/></Assets.Provider>);
  expect(container.querySelectorAll('[data-painel]').length).toBe(3);
  expect(container.textContent).toContain('1962');
  expect(container.textContent).toContain('POW');
  cleanup(); clock.frame = 178;
  const fim = render(<Assets.Provider value={assets}><SCENES.mesaQuadrinhos len={180} paineis={paineis} destaque={1}/></Assets.Provider>).container;
  expect(fim.querySelector('div[style*="scale("]').style.transform).toMatch(/scale\((\d+\.\d+)\)/);
});

test('hudGame is a two-sided fight: fighters face each other, VS opens, each hit drops the defender bar and a zeroed life ends in K.O.', () => {
  ['hudGame', 'inserto'].forEach(name => { expect(MOTION_SCENES).toContain(name); expect(catalog.cenas[name].previa.segundos).toBeGreaterThan(0); expect(SCENES[name]).toBeTypeOf('function'); });
  const hud = { esquerda: { nome: 'HERÓI', vida: 0.4 }, direita: { nome: 'VILÃO', vida: 0 }, golpes: [{ at: 0.5, de: 'esquerda', texto: 'POW' }, { at: 0.7, de: 'esquerda' }] };
  clock.frame = 1;
  const abre = render(<SCENES.hudGame len={150} {...hud}/>).container;
  expect(abre.querySelector('[data-pixel-degraus]')).toBeTruthy();
  cleanup(); clock.frame = 20;
  const vs = render(<SCENES.hudGame len={150} {...hud}/>).container;
  expect(vs.textContent).toContain('VS');
  expect(vs.querySelectorAll('[data-lutador]').length).toBe(2);
  expect(vs.querySelector('[data-lutador="1"]').style.transform).toContain('scaleX(-1)');
  cleanup(); clock.frame = 78;
  const golpe = render(<SCENES.hudGame len={150} {...hud}/>).container;
  expect(golpe.querySelector('[data-estouro]').textContent).toContain('POW');
  const meio = [...golpe.querySelectorAll('[data-vida]')].map(e => parseFloat(e.getAttribute('data-vida')));
  expect(meio[0]).toBeCloseTo(0.4); expect(meio[1]).toBeLessThan(1); expect(meio[1]).toBeGreaterThan(0);
  cleanup(); clock.frame = 130;
  const fim = render(<SCENES.hudGame len={150} {...hud}/>).container;
  expect(fim.textContent).toContain('K.O.');
  expect(parseFloat(fim.querySelectorAll('[data-vida]')[1].getAttribute('data-vida'))).toBe(0);
  expect(fim.querySelectorAll('[data-hud-barra]').length).toBe(2);
});

test('hudGame golpes accept plain numbers (alternating attackers) and keep the final life', () => {
  const { prepararGolpes, vidaNoQuadro } = HUD;
  const gs = prepararGolpes([0.5, 0.7]).map(g => ({ ...g, q: Math.round(g.at * 100) }));
  expect(gs.map(g => g.de)).toEqual(['esquerda', 'direita']);
  expect(vidaNoQuadro(100, gs, 1, 0.3).v).toBeCloseTo(0.3);
  expect(vidaNoQuadro(100, gs, 0, 0.6).v).toBeCloseTo(0.6);
});

test('inserto floats the card over a blurred copy of the media; flashback adds the cinema bands', () => {
  const assets = { a: { src: 'a.jpg', kind: 'image', w: 1600, h: 900 }, v: { src: 'v.jpg', kind: 'image', w: 540, h: 960 } };
  clock.frame = 40;
  const base = render(<Assets.Provider value={assets}><SCENES.inserto len={120} midia="media:a" rotulo="1994"/></Assets.Provider>).container;
  expect(base.querySelectorAll('img[src="a.jpg"]').length).toBe(2);
  expect(base.querySelector('div[style*="blur"]')).toBeTruthy();
  expect(base.textContent).toContain('1994');
  expect(base.querySelector('[data-faixa]')).toBeNull();
  cleanup();
  const fb = render(<Assets.Provider value={assets}><SCENES.inserto len={120} midia="media:v" estilo="flashback"/></Assets.Provider>).container;
  expect(fb.querySelector('[data-faixa="cima"]')).toBeTruthy();
  const card = fb.querySelector('[data-inserto-cartao]');
  expect(parseFloat(card.style.height)).toBeGreaterThan(parseFloat(card.style.width));
});

test('titulo saida mergulho dives into the last word and fills the screen with its colour', () => {
  clock.frame = 60;
  expect(render(<SCENES.titulo len={120} palavras={['A']} saida="mergulho" fundo="solido"/>).container.querySelector('[data-mergulho]')).toBeNull();
  cleanup(); clock.frame = 119;
  const fim = render(<SCENES.titulo len={120} palavras={['A']} saida="mergulho" fundo="solido"/>).container;
  expect(fim.querySelector('[data-mergulho]')).toBeTruthy();
});
