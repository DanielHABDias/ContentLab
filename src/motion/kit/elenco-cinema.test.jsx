import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
vi.mock('remotion', async importOriginal => ({ ...(await importOriginal()), Img: props => <img {...props}/>, OffthreadVideo: ({ src }) => <video src={src}/>, useCurrentFrame: () => 70, useVideoConfig: () => ({ width: 1920, height: 1080, fps: 30, durationInFrames: 150 }) }));
import { Assets } from './stage';
import { ElencoCinema, prepararRoteiro } from './elenco-cinema';
import { PersonagemTitulo } from './personagem-titulo';
import { VinhetaCinema } from './fx';
import { SCENES } from './scenes';
import { MOTION_SCENES } from '../../core/contracts.js';
import { BrandDocs } from '../../server/brand-docs.js';
import catalog from './catalog.json';

const assets = { a: { src: 'a.png', kind: 'image', w: 600, h: 1000 }, b: { src: 'b.png', kind: 'image', w: 600, h: 1000 }, c: { src: 'c.png', kind: 'image', w: 600, h: 1000 }, d: { src: 'd.png', kind: 'image', w: 600, h: 1000 } };
const withAssets = node => render(<Assets.Provider value={assets}>{node}</Assets.Provider>);
const elenco = [{ midia: 'media:a', nome: 'CORINGA' }, { midia: 'media:b', nome: 'DARKSEID' }, { midia: 'media:c' }, { midia: 'media:d' }];
const filterOf = (container, src) => container.querySelector(`img[src="${src}"]`).parentElement.style.filter;

test('elencoCinema is registered in SCENES, the contract and the catalog with a longer preview', () => {
  expect(SCENES.elencoCinema).toBe(ElencoCinema);
  expect(MOTION_SCENES).toContain('elencoCinema');
  const entry = catalog.cenas.elencoCinema;
  expect(entry.exemplo.personagens).toHaveLength(4);
  expect(entry.exemplo.roteiro.length).toBeGreaterThanOrEqual(6);
  expect(entry.previa.segundos).toBeGreaterThanOrEqual(14);
});

test('`todos` shows every PNG lit, with the glowing title and the cinema vignette', () => {
  const { container } = withAssets(<ElencoCinema len={150} personagens={elenco} roteiro={[{ foco: 'todos', texto: 'OS 4 MAIS PERIGOSOS', posicao: 'cima' }]}/>);
  ['a.png', 'b.png', 'c.png', 'd.png'].forEach(src => expect(filterOf(container, src)).toContain('brightness(1)'));
  expect(screen.getByText('OS 4 MAIS PERIGOSOS')).toBeInTheDocument();
  expect(container.querySelector('[data-vinheta="baixo"]')).toBeTruthy();
});

test('a focus step lights one character and dims, blurs and pushes back the others', () => {
  // len 100 with two equal steps: the focus step starts at frame 50; frame 70 is past the anticipation.
  const { container } = withAssets(<ElencoCinema len={100} personagens={elenco} roteiro={[{ foco: 'todos' }, { foco: 1, camera: 'zoom-texto' }]}/>);
  expect(filterOf(container, 'b.png')).toContain('brightness(1)');
  expect(filterOf(container, 'a.png')).toContain('blur(4px)');
  expect(screen.getByText('DARKSEID')).toBeInTheDocument();
});

test('a step without text keeps the previous text and a repeated index returns to that character', () => {
  const passos = prepararRoteiro([{ foco: 0, texto: 'CORINGA' }, { foco: 0, posicao: 'lado' }, { foco: 1, texto: 'B' }, { foco: 0, texto: 'DE VOLTA', flash: true }], elenco, 120);
  expect(passos[1]).toMatchObject({ texto: 'CORINGA', textoId: 0, posicao: 'lado', lado: 'esquerda' });
  expect(passos.map(p => p.start)).toEqual([0, 30, 60, 90]);
  const { container } = withAssets(<ElencoCinema len={90} personagens={elenco} roteiro={[{ foco: 0, texto: 'A' }, { foco: 1, texto: 'B' }, { foco: 0, texto: 'DE VOLTA', flash: true }]}/>);
  expect(screen.getByText('DE VOLTA')).toBeInTheDocument();
  expect(filterOf(container, 'a.png')).toContain('brightness(1)');
});

test('duracao weights split the beat and out-of-range indexes are clamped', () => {
  const passos = prepararRoteiro([{ foco: 9, duracao: 3 }, { foco: 'todos' }], elenco.slice(0, 2), 120);
  expect(passos[0].foco).toBe(1);
  expect(passos[1].start).toBe(90);
});

test('personagemTitulo uses glowing text without a cartoon stroke, moves the subtitle with the hero and adds the bottom shadow', () => {
  const { container } = withAssets(<PersonagemTitulo len={150} personagem="media:a" titulo="BATMAN" subtitulo="O PREÇO DA ESCOLHA"/>);
  expect(container.innerHTML).not.toContain('text-stroke');
  const group = container.querySelector('[data-grupo="heroi"]');
  expect(group.textContent).toBe('O PREÇO DA ESCOLHA');
  const hero = container.querySelector('img[src="a.png"]');
  expect(parseFloat(group.style.left) + 1920 * 0.45).toBeCloseTo(parseFloat(hero.style.left) + parseFloat(hero.style.width) / 2, 0);
  expect(container.querySelector('[data-vinheta="baixo"]')).toBeTruthy();
});

test('VinhetaCinema takes optional intensities', () => {
  const { container } = render(<VinhetaCinema forca={0.5} baixo={0.4}/>);
  expect(container.innerHTML).toContain('rgba(0, 0, 0, 0.5) 100%');
  expect(container.querySelector('[data-vinheta="baixo"]').style.background).toContain('0.4');
});

test('docs expose the preview length and map each personagens PNG to the demo cutout', async () => {
  const docs = await new BrandDocs().docs();
  const scene = docs.scenes.find(item => item.id === 'elencoCinema');
  expect(scene.seconds).toBe(16);
  expect(scene.example.personagens.every(item => item.midia === 'media:demoRecorte')).toBe(true);
  expect(docs.scenes.find(item => item.id === 'titulo').seconds).toBeUndefined();
});
