// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
const clock = vi.hoisted(() => ({ frame: 0, width: 1920, height: 1080 }));
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => clock.frame, useVideoConfig: () => ({ width: clock.width, height: clock.height, fps: 30, durationInFrames: 300 }) }));
import { Assets } from './stage';
import { SCENES } from './scenes';
import catalog from './catalog.json';
import { MOTION_SCENES } from '../../core/contracts.js';
import { planosConfronto } from './confronto';

afterEach(() => { cleanup(); Object.assign(clock, { frame: 0, width: 1920, height: 1080 }); });

const novas = ['confronto'];
test('new director scenes are in the contract, the catalog (with preview) and the scene map', () => {
  novas.forEach(name => { expect(MOTION_SCENES).toContain(name); expect(catalog.cenas[name].previa.segundos).toBeGreaterThan(0); expect(catalog.cenas[name].exemplo).toBeTruthy(); expect(SCENES[name]).toBeTypeOf('function'); });
});

test('confronto opens on the two-shot, cuts to an over-the-shoulder shot per line and closes on the two-shot', () => {
  const planos = planosConfronto([{ de: 'b', texto: 'VOCÊ PRECISA DE MIM' }, { de: 'a', texto: 'NÃO' }], 300, 'DOIS LADOS', 'E AGORA?');
  expect(planos.map(p => p.tipo)).toEqual(['dois', 'fala', 'fala', 'dois']);
  expect(planos[1].quem).toBe(1); expect(planos[2].quem).toBe(0);
  expect(planos[3].end).toBe(300);
  const props = { a: { nome: 'A' }, b: { nome: 'B' }, falas: [{ de: 'b', texto: 'VOCÊ PRECISA DE MIM' }, { de: 'a', texto: 'NÃO' }], titulo: 'DOIS LADOS' };
  clock.frame = 20;
  const abre = render(<SCENES.confronto len={300} {...props}/>).container;
  expect(abre.querySelector('[data-plano="dois"]')).toBeTruthy();
  expect(abre.textContent).toContain('DOIS LADOS');
  cleanup(); clock.frame = planos[1].end - 4;
  const fala = render(<SCENES.confronto len={300} {...props}/>).container;
  expect(fala.querySelector('[data-plano="fala-1"]')).toBeTruthy();
  expect(fala.querySelector('[data-escuro]')).toBeTruthy();
  expect(fala.querySelector('[data-fala-confronto]').textContent).toContain('VOCÊ PRECISA DE MIM');
});
