import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
vi.mock('remotion', async importOriginal => ({ ...(await importOriginal()), Img: props => <img {...props}/>, OffthreadVideo: ({ src }) => <video src={src}/>, useCurrentFrame: () => 70, useVideoConfig: () => ({ width: 1920, height: 1080, fps: 30, durationInFrames: 150 }) }));
import { Assets } from './stage';
import { ElencoProfundo, PersonagemDestaque, SCENES_PERSONAGENS_PNG } from './personagens-png';
import { SCENES_TRANSICOES, TransicaoFumaca, TransicaoLiquida, TransicaoOnda } from './transicoes';
import { SCENES } from './scenes';
import { MOTION_SCENES } from '../../core/contracts.js';
import catalog from './catalog.json';

const assets = { cap: { src: 'cap.png', kind: 'image', w: 600, h: 1000 }, tony: { src: 'tony.png', kind: 'image', w: 600, h: 1000 }, a: { src: 'a.jpg', kind: 'image', w: 1600, h: 900 }, b: { src: 'b.jpg', kind: 'image', w: 1600, h: 900 } };
const withAssets = node => render(<Assets.Provider value={assets}>{node}</Assets.Provider>);
const NOVAS = ['personagemDestaque', 'elencoProfundo', 'transicaoLiquida', 'transicaoOnda', 'transicaoFumaca'];

test('new scenes are registered in SCENES, the contract and the catalog', () => {
  NOVAS.forEach(name => {
    expect(SCENES[name]).toBeTypeOf('function');
    expect(MOTION_SCENES).toContain(name);
    expect(catalog.cenas[name]?.exemplo).toBeTruthy();
  });
  expect(Object.keys({ ...SCENES_PERSONAGENS_PNG, ...SCENES_TRANSICOES }).sort()).toEqual([...NOVAS].sort());
});

test('personagemDestaque draws the PNG with rim light, the label and the optional word', () => {
  const { container } = withAssets(<PersonagemDestaque len={150} personagem={{ midia: 'media:cap', rotulo: 'O SOLDADO' }} midia="media:a" luz="azul" palavra="LEAL"/>);
  const png = container.querySelector('img[src="cap.png"]');
  expect(png).toBeTruthy();
  expect(png.parentElement.style.filter).toContain('drop-shadow');
  expect(container.querySelector('img[src="a.jpg"]')).toBeTruthy();
  expect(screen.getByText('O SOLDADO')).toBeInTheDocument();
  expect(screen.getByText('LEAL')).toBeInTheDocument();
});

test('elencoProfundo lights the speaker and dims and blurs the others', () => {
  const { container } = withAssets(<ElencoProfundo len={150} personagens={[{ midia: 'media:cap', rotulo: 'CAP' }, { midia: 'media:tony', rotulo: 'TONY' }]} falando={1}/>);
  const front = container.querySelector('img[src="tony.png"]').parentElement.style.filter;
  const back = container.querySelector('img[src="cap.png"]').parentElement.style.filter;
  expect(front).toContain('brightness(1)');
  expect(back).toContain('blur(3.5px)');
  expect(screen.getByText('TONY')).toBeInTheDocument();
  expect(screen.queryByText('CAP')).toBeNull();
});

test('elencoProfundo follows `ordem` across the cuts', () => {
  // frame 70 of 150 with ordem [0, 1, 0]: second slot (index 1) is speaking.
  withAssets(<ElencoProfundo len={150} personagens={[{ midia: 'media:cap', rotulo: 'CAP' }, { midia: 'media:tony', rotulo: 'TONY' }]} ordem={[0, 1, 0]}/>);
  expect(screen.getByText('TONY')).toBeInTheDocument();
});

test('organic transitions show both media and mask them with round SVG shapes', () => {
  [TransicaoLiquida, TransicaoOnda].forEach(Scene => {
    const { container, unmount } = withAssets(<Scene len={150} cena={{ midia: 'media:a' }} proxima={{ midia: 'media:b' }}/>);
    expect(container.querySelector('img[src="a.jpg"]')).toBeTruthy();
    expect(container.querySelector('img[src="b.jpg"]')).toBeTruthy();
    const clip = container.getElementsByTagName('clipPath')[0];
    expect(clip).toBeTruthy();
    expect(clip.id).toMatch(/^[a-z]+-[a-zA-Z0-9]+$/);
    expect(clip.getElementsByTagName('path')[0].getAttribute('d').split('L').length).toBeGreaterThan(40);
    expect(container.querySelector('rect:not([filter])')).toBeNull();
    unmount();
  });
});

test('transicaoFumaca covers the scene with turbulence smoke before the midpoint, then reveals the next media', () => {
  // frame 70: smoke still rolling in over the first media; with len 120 the midpoint (60) has passed.
  const before = withAssets(<TransicaoFumaca len={150} cena={{ midia: 'media:a' }} proxima={{ midia: 'media:b' }}/>);
  expect(before.container.getElementsByTagName('feTurbulence').length).toBe(2);
  expect(before.container.querySelector('img[src="a.jpg"]')).toBeTruthy();
  expect(before.container.querySelector('img[src="b.jpg"]')).toBeNull();
  before.unmount();
  const after = withAssets(<TransicaoFumaca len={120} cena={{ midia: 'media:a' }} proxima={{ midia: 'media:b' }}/>);
  expect(after.container.querySelector('img[src="b.jpg"]')).toBeTruthy();
});

test('transitions without media fall back to a colored halftone, never a black screen', () => {
  const { container } = render(<TransicaoLiquida len={150} cena={{}} proxima={{}}/>);
  expect(container.innerHTML).not.toContain('rgb(11, 11, 16)');
});
