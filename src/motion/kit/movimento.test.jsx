// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
const clock = vi.hoisted(() => ({ frame: 0, width: 1920, height: 1080 }));
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => clock.frame, useVideoConfig: () => ({ width: clock.width, height: clock.height, fps: 30, durationInFrames: 300 }) }));
import { DEGRAUS_PIXEL, GlitchPersonagem, MascaraSobe, PALETA_GLITCH, Rastro, TexturaAnalogica, balancoProjetor, curvaEmpurrao, degrauPixel, itemAtual, temposDaFala } from './movimento';
import { DURACAO_TRANSICAO, PassagemBeat, palavraJanela, passagemDe } from './passagens';
import { SCENES } from './scenes';
import { InicioBeat, NarracaoCtx } from './onda-sonora';
import { BrandDocs } from '../../server/brand-docs.js';
import { motionPlanSchema } from '../../core/contracts.js';
import { planMotion } from '../../server/motion-planner.js';
import { beatsDaPrevia } from '../../ui/KitPreview.jsx';
import catalog from './catalog.json';

afterEach(() => { cleanup(); Object.assign(clock, { frame: 0, width: 1920, height: 1080 }); });
const translate = el => { const m = el.style.transform.match(/translate\(([-\d.]+)px(?:, ([-\d.]+)px)?\)/); return [Number(m[1]), Number(m[2] || 0)]; };

test('Rastro blurs only along the motion axis and only while moving', () => {
  const parado = render(<Rastro dx={0.2}><b>A</b></Rastro>).container.firstChild;
  expect(parado.getAttribute('data-rastro')).toBeNull();
  expect(parado.style.filter).toBe('');
  cleanup();
  const { container } = render(<Rastro dx={40} forca={0.5}><b>A</b></Rastro>);
  expect(container.firstChild.getAttribute('data-rastro')).toBe('20.0,0.0');
  expect(container.querySelector('feGaussianBlur').getAttribute('stdDeviation')).toBe('20.00 0.00');
  expect(container.firstChild.style.filter).toMatch(/^url\("?#rastro-/);
});

test('push curve accelerates, overshoots slightly and settles at 1', () => {
  expect(curvaEmpurrao(0)).toBe(0);
  expect(curvaEmpurrao(0.15)).toBeLessThan(0.1);
  const pico = Math.max(...Array.from({ length: 50 }, (_, i) => curvaEmpurrao(i / 50)));
  expect(pico).toBeGreaterThan(1.005); expect(pico).toBeLessThan(1.06);
  expect(curvaEmpurrao(1)).toBeCloseTo(1, 5);
});

test('split text follows the transcript inside the beat, with explicit tempos winning', () => {
  const words = [{ start: 10, end: 10.3, text: 'Perder' }, { start: 10.5, end: 10.6, text: 'é' }, { start: 11.4, end: 12, text: 'obrigatório.' }];
  expect(temposDaFala(['PERDER', 'É', 'OBRIGATÓRIO'], 90, 30, 300, words)).toEqual([0, 15, 42]);
  // Pausa de 2 s antes do beat: as palavras andam para frente no vídeo.
  expect(temposDaFala(['PERDER', 'É', 'OBRIGATÓRIO'], 90, 30, 360, words, [{ em: 5, duracao: 2 }])).toEqual([0, 15, 42]);
  expect(temposDaFala(['A', 'B'], 90, 30, 300, [], [], [0, 1.5])).toEqual([0, 45]);
  expect(temposDaFala(['X', 'Y'], 90, 30, 300, words)).toBeNull();
  expect(itemAtual([0, 15, 42], 20, 90)).toEqual({ i: 1, local: 5, dur: 27 });
});

test('titulo enters each word when it is spoken', () => {
  const Titulo = SCENES.titulo;
  const words = [{ start: 0, end: 0.3, text: 'um' }, { start: 2, end: 2.3, text: 'dois' }];
  const at = frame => { clock.frame = frame; const { container, unmount } = render(<NarracaoCtx.Provider value={{ words }}><InicioBeat.Provider value={0}><Titulo len={120} palavras={['UM', 'DOIS']} fundo="solido"/></InicioBeat.Provider></NarracaoCtx.Provider>); const text = container.textContent; unmount(); return text; };
  expect(at(50)).toContain('UM'); // sem transcrição seria DOIS a partir do quadro 60; com ela, só no 60 (2 s)
  expect(at(59)).not.toContain('DOIS');
  expect(at(61)).toContain('DOIS');
});

test('mask reveal hides the word below the line and raises it with a vertical trail', () => {
  clock.frame = 0;
  const start = render(<MascaraSobe local={0} size={200} cor="#fff"><span>OI</span></MascaraSobe>).container;
  expect(start.querySelector('[data-mascara] > div').style.clipPath).toContain('inset(-80% -30% 0%');
  expect(start.querySelector('[data-rastro], div[style*="translateY"]').style.transform).toContain('translateY(108');
  cleanup();
  const mid = render(<MascaraSobe local={8} size={200} cor="#fff"><span>OI</span></MascaraSobe>).container;
  expect(mid.querySelector('[data-rastro]')).toBeTruthy();
  expect(mid.querySelector('[data-mascara-linha]')).toBeTruthy();
  cleanup();
  const end = render(<MascaraSobe local={40} size={200} cor="#fff"><span>OI</span></MascaraSobe>).container;
  expect(end.querySelector('div[style*="translateY"]').style.transform).toMatch(/translateY\(0(\.00)?%\)/);
  expect(end.querySelector('[data-mascara-linha]')).toBeNull();
});

test('frase mascara keeps the contoured box and rises from the line', () => {
  clock.frame = 6;
  const { container } = render(<SCENES.frase len={120} linhas={['uma', 'duas']} estilo="mascara" fundo="solido"/>);
  expect(container.querySelector('[data-mascara] [data-linha="0"]')).toBeTruthy();
});

test('character glitch splits red/blue channels, slides bands and paints palette-colored blocks', () => {
  clock.frame = 3;
  const { container } = render(<GlitchPersonagem k={0.8} seed="t"><b>cena</b></GlitchPersonagem>);
  expect(container.querySelector('feDisplacementMap')).toBeTruthy();
  expect(container.querySelectorAll('feOffset')).toHaveLength(2);
  const cores = [...container.querySelectorAll('[data-glitch] > div')].map(el => el.style.background);
  const paleta = Object.values(PALETA_GLITCH).map(hex => `rgb(${hex.slice(1).match(/../g).map(h => parseInt(h, 16)).join(', ')})`);
  expect(cores.some(cor => paleta.includes(cor))).toBe(true);
  cleanup();
  expect(render(<GlitchPersonagem k={0} seed="t"><b>cena</b></GlitchPersonagem>).container.querySelector('[data-glitch]')).toBeNull();
});

test('analog texture: dust and scratches change over time, none turns it off, the gate weave stays under 1 px', () => {
  const marcas = new Set();
  for (let f = 0; f < 40; f += 1) { clock.frame = f; const { container, unmount } = render(<TexturaAnalogica/>); marcas.add(container.innerHTML.length); unmount(); }
  expect(marcas.size).toBeGreaterThan(5);
  expect(render(<TexturaAnalogica tipo="nenhuma"/>).container.innerHTML).toBe('');
  for (let f = 0; f < 200; f += 7) { const [x, y] = translate({ style: { transform: balancoProjetor(f, 1920) } }); expect(Math.abs(x)).toBeLessThan(1); expect(Math.abs(y)).toBeLessThan(1); }
});

test('push transition: both beats move together in the same plane with a directional trail', () => {
  const entra = { modo: 'empurrar', quadros: 16, direcao: 'esquerda' };
  clock.frame = 6;
  const novo = render(<PassagemBeat len={60} entra={entra} sai={null} seed="b2"><i>novo</i></PassagemBeat>).container.querySelector('[data-rastro]');
  cleanup();
  clock.frame = 66;
  const velho = render(<PassagemBeat len={60} entra={null} sai={entra} seed="b1"><i>velho</i></PassagemBeat>).container.querySelector('[data-rastro]');
  const [xNovo] = translate(novo); const [xVelho] = translate(velho);
  expect(xNovo).toBeGreaterThan(0); expect(xVelho).toBeLessThan(0);
  expect(xNovo - xVelho).toBeCloseTo(1920, 0);
  expect(novo.getAttribute('data-rastro')).toMatch(/^[1-9][\d.]*,0\.0$/);
  cleanup();
  clock.frame = 6;
  const cima = render(<PassagemBeat len={60} entra={{ ...entra, direcao: 'cima' }} sai={null} seed="b2"><i>novo</i></PassagemBeat>).container.querySelector('[data-rastro]');
  expect(translate(cima)[1]).toBeGreaterThan(0);
  expect(cima.getAttribute('data-rastro')).toMatch(/^0\.0,/);
});

test('glitch and janela transitions', () => {
  clock.frame = 6;
  const g = render(<PassagemBeat len={60} entra={{ modo: 'glitch', quadros: 10, direcao: 'esquerda' }} sai={null} seed="b2"><i>novo</i></PassagemBeat>).container;
  expect(g.querySelector('[data-glitch]')).toBeTruthy();
  cleanup();
  clock.frame = 4;
  const j = render(<PassagemBeat len={60} entra={{ modo: 'janela', quadros: 22, direcao: 'esquerda', janela: 'ISSO', titulo: true }} sai={null} seed="b2"><i>novo</i></PassagemBeat>).container;
  expect(j.querySelector('[data-janela="ISSO"] clipPath text').textContent).toBe('ISSO');
  expect(j.querySelector('[data-janela] [style*="clip-path"]')).toBeTruthy();
  const titulo = { id: 'a', scene: 'titulo', at: 0, duration: 2, props: { palavras: ['OLHA', 'ISSO.'] } };
  expect(palavraJanela({ id: 'b', scene: 'evidencia', at: 2, duration: 2 }, titulo)).toBe('ISSO');
  expect(passagemDe({ id: 'b', scene: 'evidencia', at: 2, duration: 2, transicao: 'janela' }, { id: 'a', scene: 'evidencia', at: 0, duration: 2 }, 30).modo).toBe('empurrar');
  expect(passagemDe({ id: 'b', scene: 'evidencia', at: 2, duration: 2, transicao: 'empurrar', direcao: 'cima' }, titulo, 30)).toMatchObject({ modo: 'empurrar', quadros: Math.round(DURACAO_TRANSICAO.empurrar * 30), direcao: 'cima' });
});

test('pixel transition: discrete block steps grow on the outgoing beat and shrink back to sharp on the incoming one', () => {
  expect(DEGRAUS_PIXEL.length).toBeGreaterThan(3);
  expect([0, 0.01, 0.5, 1, 2].map(degrauPixel)).toEqual([0, 1, 4, DEGRAUS_PIXEL.length, DEGRAUS_PIXEL.length]);
  const lado = c => Number(c.querySelector('[data-pixel-lado]')?.getAttribute('data-pixel-lado') || 0);
  const entra = { modo: 'pixel', quadros: 12, direcao: 'esquerda' };
  const dePasso = (modo, f) => { clock.frame = f; const r = render(<PassagemBeat len={60} entra={modo === 'entra' ? entra : null} sai={modo === 'sai' ? entra : null} seed="p"><i>novo</i></PassagemBeat>); const out = { lado: lado(r.container), opaco: r.container.firstChild.style.opacity, filtro: r.container.querySelector('feTile') !== null }; cleanup(); return out; };
  const saindo = [0, 1, 2, 3, 4, 5].map(q => dePasso('sai', 60 + q));
  expect(saindo.map(s => s.lado)).toEqual([...saindo.map(s => s.lado)].sort((a, b) => a - b));
  expect(new Set(saindo.map(s => s.lado)).size).toBeGreaterThan(3);
  expect(saindo.every(s => s.filtro && s.opaco === '1')).toBe(true);
  expect(dePasso('sai', 66).opaco).toBe('0');
  expect(dePasso('entra', 2).opaco).toBe('0');
  const entrando = [6, 7, 8, 9, 10, 11].map(f => dePasso('entra', f));
  expect(entrando.map(s => s.lado)).toEqual([...entrando.map(s => s.lado)].sort((a, b) => b - a));
  expect(entrando[0].lado).toBeGreaterThan(entrando.at(-1).lado);
  expect(dePasso('entra', 12).filtro).toBe(false);
  expect(render(<PassagemBeat len={60} entra={entra} sai={null} seed="p"><i>novo</i></PassagemBeat>).container.querySelector('[data-pixel]')).toBeNull();
});

test('contract accepts the new transitions, direction, window text and texture', () => {
  const plan = motionPlanSchema.parse({ schema: 'contentlab-motion-v1', textura: 'papel', beats: [{ id: 'a', scene: 'titulo', at: 0, duration: 2, props: { palavras: ['OI'] } }, { id: 'b', scene: 'evidencia', at: 2, duration: 2, props: { midia: 'media:x' }, transicao: 'empurrar', direcao: 'cima' }, { id: 'c', scene: 'evidencia', at: 4, duration: 2, props: { midia: 'media:x' }, transicao: 'janela', janela: 'OI' }, { id: 'd', scene: 'frase', at: 6, duration: 2, props: { linhas: ['x'] }, transicao: 'glitch' }, { id: 'e', scene: 'frase', at: 8, duration: 2, props: { linhas: ['x'] }, transicao: 'pixel' }] });
  expect(plan.textura).toBe('papel');
  expect(plan.beats.map(b => b.transicao)).toEqual(['fluida', 'empurrar', 'janela', 'glitch', 'pixel']);
  expect(() => motionPlanSchema.parse({ schema: 'contentlab-motion-v1', beats: [{ id: 'a', scene: 'titulo', at: 0, duration: 2, props: {}, transicao: 'wipe' }] })).toThrow();
});

test('planner pushes between different scene types, opens the hook as a window and glitches on errors', () => {
  const windows = [
    { scene: { id: 'hook-1', text: 'Ninguém percebeu isso.' }, start: 0, length: 3 },
    { scene: { id: 'development-1', text: 'O escudo do Capitão aparece aqui.' }, start: 3, length: 3 },
    { scene: { id: 'development-2', text: 'Isso não muda nada no que vem depois, tá bom.' }, start: 6, length: 3 },
    { scene: { id: 'development-3', text: 'Está tudo errado nessa leitura.' }, start: 9, length: 3 },
  ];
  const media = [{ id: 'escudo', name: 'escudo-capitao.jpg', kind: 'image' }];
  const plan = planMotion({ windows, media });
  expect(plan.beats[1]).toMatchObject({ scene: 'evidencia', transicao: 'janela' });
  expect(plan.beats.some(b => b.transicao === 'glitch' && b.sfx.some(s => s.name === 'glitch'))).toBe(true);
  expect(plan.beats.filter(b => b.transicao === 'empurrar').every(b => b.direcao === 'esquerda')).toBe(true);
  expect(planMotion({ windows, media, vertical: true }).beats.filter(b => b.transicao === 'empurrar').every(b => b.direcao === 'cima' || b.scene === 'cta')).toBe(true);
  expect(planMotion({ windows, media, transicoes: 'fluida' }).beats.every(b => !b.transicao)).toBe(true);
  expect(motionPlanSchema.safeParse(plan).success).toBe(true);
});

test('catalog documents every transition and the Documentation previews them as contiguous beats', async () => {
  expect(Object.keys(catalog.transicoes.tipos).sort()).toEqual(['corte', 'empurrar', 'fluida', 'glitch', 'janela', 'pixel']);
  expect(catalog.cenas.titulo.variantes.mascara.previa.segundos).toBeGreaterThan(0);
  expect(catalog.cenas.frase.variantes.mascara.previa.segundos).toBeGreaterThan(0);
  const docs = await new BrandDocs().docs();
  const ids = docs.scenes.filter(s => s.scene === 'transicao').map(s => s.id).sort();
  expect(ids).toEqual(['transicao:empurrar', 'transicao:empurrar-cima', 'transicao:glitch', 'transicao:janela', 'transicao:janela-lenta', 'transicao:pixel', 'transicao:pixel-lento']);
  const janela = docs.scenes.find(s => s.id === 'transicao:janela');
  expect(janela.example.beats[1].props.midia).toMatch(/^media:demo\d$/);
  const beats = beatsDaPrevia(janela.example.beats);
  expect(beats[1].at).toBe(beats[0].duration);
  expect(janela.seconds).toBeGreaterThan(0);
});

test('blows and whip pans leave a directional trail (hudGame and confronto)', () => {
  const hud = catalog.cenas.hudGame.exemplo; const conf = catalog.cenas.confronto.exemplo;
  const comRastro = (Scene, props, len) => { for (let f = 0; f < len; f += 1) { clock.frame = f; const { container, unmount } = render(<Scene len={len} {...props}/>); const hit = container.querySelector('[data-rastro]') || [...container.querySelectorAll('[data-plano]')].find(el => /url\(/.test(el.style.filter)); unmount(); if (hit) return true; } return false; };
  expect(comRastro(SCENES.hudGame, { ...hud, esquerda: { ...hud.esquerda, midia: undefined }, direita: { ...hud.direita, midia: undefined } }, 210)).toBe(true);
  expect(comRastro(SCENES.confronto, { ...conf, a: { ...conf.a, midia: undefined }, b: { ...conf.b, midia: undefined } }, 270)).toBe(true);
});
