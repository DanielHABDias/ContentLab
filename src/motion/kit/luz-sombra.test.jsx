// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
const clock = vi.hoisted(() => ({ frame: 0, width: 1920, height: 1080 }));
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => clock.frame, useVideoConfig: () => ({ width: clock.width, height: clock.height, fps: 30, durationInFrames: 300 }) }));
import { Assets, ObraCtx } from './stage';
import { SCENES } from './scenes';
import { LuzCinema, VINHETA_OBRA, vinhetaObra } from './fx';
import { PersonagemCtx } from './Personagem';
import { Lanterna, Persianas, Revelacao, SCENES_LUZ_SOMBRA, SalaProjecao, Silhueta, ROTA_LANTERNA, faixasPersiana, temposLanterna } from './luz-sombra';
import { DURACAO_TRANSICAO, LIMITES_TRANSICAO, PassagemBeat, passagemDe, quadrosTransicao } from './passagens';
import { BrandDocs } from '../../server/brand-docs.js';
import { motionPlanSchema, MOTION_SCENES } from '../../core/contracts.js';
import { planMotion } from '../../server/motion-planner.js';
import catalog from './catalog.json';

afterEach(() => { cleanup(); Object.assign(clock, { frame: 0, width: 1920, height: 1080 }); });
const NOVAS = ['lanterna', 'salaProjecao', 'revelacao', 'silhueta', 'persianas'];
const assets = { cena: { src: 'cena.jpg', kind: 'image', w: 1600, h: 900 }, png: { src: 'heroi.png', kind: 'image', w: 620, h: 1000 } };
const comAssets = (node, obra) => render(<Assets.Provider value={assets}><ObraCtx.Provider value={{ obra }}>{node}</ObraCtx.Provider></Assets.Provider>);
/** Nenhum filtro que escureça ou tinja a imagem da obra (brightness < 1, sepia, hue, grayscale). */
const semTinta = img => { let el = img; while (el) { const fl = el.style?.filter || ''; expect(fl).not.toMatch(/brightness\(0?\.\d|sepia|hue-rotate|grayscale/); el = el.parentElement; } };

test('the five light and shadow scenes are registered, in the contract and documented with previews', async () => {
  expect(Object.keys(SCENES_LUZ_SOMBRA).sort()).toEqual([...NOVAS].sort());
  const docs = await new BrandDocs().docs();
  NOVAS.forEach(name => {
    expect(SCENES[name]).toBeTypeOf('function');
    expect(MOTION_SCENES).toContain(name);
    const c = catalog.cenas[name];
    expect(c.uso.length).toBeGreaterThan(80);
    expect(Object.keys(c.props).length).toBeGreaterThan(2);
    expect(c.previa.segundos).toBeGreaterThanOrEqual(5);
    expect(c.som).toBeTruthy();
    const doc = docs.scenes.find(s => s.id === name);
    expect(doc.example).toBeTruthy();
    expect(JSON.stringify(doc.example)).not.toContain('media:<');
  });
  expect(docs.scenes.find(s => s.id === 'revelacao').example.personagem).toBe('media:demoRecorte');
  expect(docs.scenes.find(s => s.id === 'lanterna').example.midia).toMatch(/^media:demo\d$/);
  ['salaProjecao:desenho', 'revelacao:cena', 'silhueta:nox', 'persianas:gradiente'].forEach(id => expect(docs.scenes.some(s => s.id === id && s.seconds > 0)).toBe(true));
  expect(catalog.cenas.persianas.uso).toMatch(/NÃO usar com mídia de obra/);
});

test('vignette follows the kind of work: cartoon softer than film and series, a number wins', () => {
  expect(vinhetaObra('desenho').forca).toBeLessThan(vinhetaObra('filme').forca);
  expect(vinhetaObra('serie')).toEqual(VINHETA_OBRA.filme);
  expect(vinhetaObra(undefined)).toEqual({ forca: 0.62, baixo: 0.55 });
  expect(vinhetaObra('desenho', 0.9).forca).toBe(0.9);
  const corners = container => container.querySelector('[data-vinheta="baixo"]').previousSibling.style.background;
  const padrao = corners(render(<LuzCinema/>).container); cleanup();
  const desenho = corners(render(<LuzCinema obra="desenho"/>).container); cleanup();
  expect(padrao).toMatch(/0\.62\) 100%/);
  expect(desenho).toMatch(/0\.42\) 100%/);
  expect(corners(render(<LuzCinema obra="desenho" vinheta={0.7}/>).container)).toMatch(/0\.7\) 100%/);
});

test('lanterna: dark around a moving spotlight, the media is never tinted and the light opens at the end', () => {
  const pontos = [{ x: 0.2, y: 0.3, texto: 'A' }, { x: 0.8, y: 0.6, texto: 'B' }];
  expect(temposLanterna(pontos, 240, 30, null, true)[0]).toBe(0);
  expect(temposLanterna([{ x: 0, y: 0 }, { x: 1, y: 1, at: 2 }], 240, 30, null, true)[1]).toBe(60);
  const centros = [];
  [40, 150].forEach(frame => {
    clock.frame = frame;
    const { container, unmount } = comAssets(<Lanterna len={240} midia="media:cena" pontos={pontos}/>, 'jogo');
    semTinta(container.querySelector('img[src="cena.jpg"]'));
    const escuro = container.querySelector('[data-lanterna-escuro]');
    expect(escuro.getAttribute('data-lanterna-escuro')).toBe('0.55');
    centros.push(escuro.style.background.match(/at ([\d.]+)px/)[1]);
    expect(container.querySelector('[data-lanterna-texto]').textContent).toBe(frame < 100 ? 'A' : 'B');
    unmount();
  });
  expect(Number(centros[1])).toBeGreaterThan(Number(centros[0]));
  clock.frame = 239;
  const fim = comAssets(<Lanterna len={240} midia="media:cena"/>).container.querySelector('[data-lanterna-escuro]').style.background;
  expect(fim).toMatch(/rgba\(0, 0, 0, 0\)/);
  expect(ROTA_LANTERNA.length).toBe(3);
});

test('lanterna follows a mirrored cartoon: the spot mirrors with the media', () => {
  clock.frame = 30;
  const x = obra => { const { container, unmount } = comAssets(<Lanterna len={240} midia="media:cena" pontos={[{ x: 0.2, y: 0.5 }]}/>, obra); const v = Number(container.querySelector('[data-lanterna-escuro]').style.background.match(/at ([\d.]+)px/)[1]); unmount(); return v; };
  expect(x('jogo')).toBeLessThan(960);
  expect(x('desenho')).toBeGreaterThan(960);
});

test('salaProjecao keeps the screen untouched: beam below the screen, black only around it, audience in front', () => {
  [[1920, 1080], [1080, 1920]].forEach(([w, h]) => {
    Object.assign(clock, { width: w, height: h, frame: 60 });
    const { container, unmount } = comAssets(<SalaProjecao len={210} midia="media:cena" texto="ESTREIA"/>, 'desenho');
    const tela = container.querySelector('[data-tela]');
    semTinta(tela.querySelector('img'));
    expect(container.querySelector('[data-feixe]')).toBeTruthy();
    // O feixe vem antes da tela no DOM (fica por baixo dela).
    expect(container.querySelector('[data-feixe]').compareDocumentPosition(tela) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('[data-preto-em-volta]').style.background).toMatch(/rgba\(0, 0, 0, 0\) 100%/);
    expect(container.querySelectorAll('ellipse').length).toBeGreaterThan(5);
    expect(container.textContent).toContain('ESTREIA');
    unmount();
  });
});

test('revelacao: letterbox, the neon title behind the character and a rim light that turns on', () => {
  clock.frame = 10;
  const antes = comAssets(<Revelacao len={210} personagem="media:png" titulo="O VILÃO"/>).container;
  expect(antes.querySelector('[data-letterbox] div').style.height).not.toBe('0px');
  expect(antes.querySelector('[data-revelacao-personagem]').style.filter).not.toContain('rgb(255, 210, 31)');
  cleanup(); clock.frame = 150;
  const depois = comAssets(<Revelacao len={210} personagem="media:png" titulo="O VILÃO" luz="amarelo"/>).container;
  const titulo = depois.querySelector('[data-revelacao-titulo]'); const png = depois.querySelector('[data-revelacao-personagem]');
  expect(titulo.compareDocumentPosition(png) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(png.style.filter).toContain('drop-shadow');
  expect(titulo.querySelectorAll('[data-neon]').length).toBe(1);
  expect(Number(titulo.style.opacity)).toBeGreaterThan(0.5);
  cleanup();
  const cena = comAssets(<Revelacao len={210} midia="media:cena" titulo="A PRIMEIRA"/>, 'desenho').container;
  expect(cena.querySelector('[data-revelacao="cena"]')).toBeTruthy();
  semTinta(cena.querySelector('img[src="cena.jpg"]'));
});

test('silhueta starts black with a lit rim, then reveals the color; works with a project pose', () => {
  clock.frame = 30;
  const preto = comAssets(<Silhueta len={180} personagem="media:png" texto="QUEM?"/>).container.querySelector('[data-silhueta-figura]');
  expect(preto.style.filter).toMatch(/brightness\(0(\.000)?\)/);
  expect(preto.style.filter).toContain('drop-shadow');
  cleanup(); clock.frame = 150;
  const cor = comAssets(<Silhueta len={180} personagem="media:png" texto="QUEM?"/>).container;
  expect(cor.querySelector('[data-silhueta-figura]').style.filter).toMatch(/brightness\(1(\.000)?\)/);
  expect(cor.querySelector('[data-sombra-projetada]').style.transform).toContain('scaleY(-0.5)');
  expect(cor.querySelector('[data-silhueta-texto]').textContent).toBe('QUEM?');
  cleanup();
  const nox = render(<PersonagemCtx.Provider value={{ poses: { parado: { src: 'nox.png', w: 600, h: 1000 } } }}><Silhueta len={180} pose="parado"/></PersonagemCtx.Provider>).container;
  expect(nox.querySelectorAll('img[src="nox.png"]').length).toBe(2);
});

test('persianas: noir blade stripes, one neon color, readable base text and no halftone', () => {
  expect(faixasPersiana(-20, 300, 0.5, 30, '#000')).toMatch(/^repeating-linear-gradient\(160\.0deg, transparent 30\.0px/);
  clock.frame = 80;
  const { container } = render(<Persianas len={180} texto="NINGUÉM VIU" luz="vermelho"/>);
  const neons = container.querySelectorAll('[data-neon]');
  expect(neons.length).toBe(2);
  expect([...neons].every(n => /255, 59, 78|FF3B4E/i.test(n.style.textShadow) || n.style.textShadow.includes('#FF3B4E'))).toBe(true);
  expect(neons[1].parentElement.style.maskImage || neons[1].parentElement.style.webkitMaskImage).toContain('repeating-linear-gradient');
  expect(Number(neons[0].parentElement.style.opacity)).toBeGreaterThan(0.3);
  expect(container.querySelector('[data-halftone-luz]')).toBeNull();
  expect(container.querySelector('[data-persiana-luz]')).toBeTruthy();
});

test('every new scene renders in 16:9 and 9:16 from start to end without throwing', () => {
  const props = { lanterna: { midia: 'media:cena' }, salaProjecao: { midia: 'media:cena' }, revelacao: { personagem: 'media:png', titulo: 'X' }, silhueta: { personagem: 'media:png' }, persianas: { texto: 'OI' } };
  [[1920, 1080], [1080, 1920]].forEach(([w, h]) => NOVAS.forEach(name => [0, 45, 120, 179].forEach(frame => {
    Object.assign(clock, { width: w, height: h, frame });
    const Scene = SCENES[name];
    const { unmount } = comAssets(<Scene len={180} {...props[name]}/>);
    unmount();
  })));
});

test('duracaoTransicao changes every transition length, within limits and never past 75% of the beat', () => {
  const a = { id: 'a', scene: 'titulo', at: 0, duration: 2, props: { palavras: ['OLHA', 'ISSO'] } };
  const b = (extra = {}) => ({ id: 'b', scene: 'evidencia', at: 2, duration: 4, props: {}, ...extra });
  expect(DURACAO_TRANSICAO.janela).toBeCloseTo(1.3, 1);
  expect(passagemDe(b({ transicao: 'janela' }), a, 30).quadros).toBe(39);
  ['fluida', 'empurrar', 'glitch', 'janela'].forEach(transicao => expect(passagemDe(b({ transicao, duracaoTransicao: 2 }), a, 30).quadros).toBe(60));
  expect(passagemDe(b({ transicao: 'corte', duracaoTransicao: 2 }), a, 30).quadros).toBe(0);
  expect(passagemDe(b({ transicao: 'janela', duracaoTransicao: 3, duration: 1 }), a, 30).quadros).toBe(22);
  expect(quadrosTransicao('empurrar', { duration: 4, duracaoTransicao: 9 }, 30)).toBe(LIMITES_TRANSICAO.max * 30);
  expect(quadrosTransicao('fluida', { duration: 4, duracaoTransicao: 0.01 }, 30)).toBe(5);
  const ok = motionPlanSchema.parse({ schema: 'contentlab-motion-v1', beats: [a, { ...b(), transicao: 'janela', duracaoTransicao: 1.8 }] });
  expect(ok.beats[1].duracaoTransicao).toBe(1.8);
  expect(() => motionPlanSchema.parse({ schema: 'contentlab-motion-v1', beats: [a, { ...b(), duracaoTransicao: 3.5 }] })).toThrow();
  expect(() => motionPlanSchema.parse({ schema: 'contentlab-motion-v1', beats: [a, { ...b(), duracaoTransicao: 0.1 }] })).toThrow();
});

test('the fluid fade scales with its length and the planner writes the requested duration', () => {
  const opac = (quadros, frame) => { clock.frame = frame; const { container, unmount } = render(<PassagemBeat len={90} entra={{ modo: 'fluida', quadros, direcao: 'esquerda' }} sai={null} seed="x"><i>novo</i></PassagemBeat>); const v = Number(container.firstChild.firstChild.style.opacity); unmount(); return v; };
  expect(opac(10, 8)).toBe(1);
  expect(opac(40, 8)).toBeLessThan(0.3);
  const windows = [{ scene: { id: 'hook-1', text: 'Olha isso.' }, start: 0, length: 3 }, { scene: { id: 'development-1', text: 'O escudo do Capitão aparece aqui.' }, start: 3, length: 3 }, { scene: { id: 'development-2', text: 'E depois vem a virada.' }, start: 6, length: 3 }];
  const plan = planMotion({ windows, media: [{ id: 'escudo', name: 'escudo-capitao.jpg', kind: 'image' }], duracaoTransicao: 1.2 });
  expect(plan.beats.slice(1).filter(beat => beat.transicao !== 'corte').every(beat => beat.duracaoTransicao === 1.2)).toBe(true);
  expect(plan.beats[0].duracaoTransicao).toBeUndefined();
  expect(motionPlanSchema.safeParse(plan).success).toBe(true);
  expect(catalog.transicoes.duracao).toMatchObject({ campo: 'duracaoTransicao', min: 0.15, max: 3 });
});
