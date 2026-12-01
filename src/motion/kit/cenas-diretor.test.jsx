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

test('vozNarrador and the ondaSonora extra react to the narration level: real audio, spoken words or a synthetic envelope', async () => {
  const { nivelSintetico, nivelPalavras, videoParaNarracao, NarracaoCtx } = await import('./onda-sonora');
  expect(MOTION_SCENES).toContain('vozNarrador');
  expect(catalog.cenas.vozNarrador.previa.segundos).toBeGreaterThan(0);
  ['blocos', 'degraus', 'barras'].forEach(v => expect(catalog.cenas.vozNarrador.variantes[v].exemplo.estilo).toBe(v));
  expect(videoParaNarracao(5, [{ em: 3, duracao: 4 }])).toBeNull();
  expect(videoParaNarracao(8, [{ em: 3, duracao: 4 }])).toBeCloseTo(4);
  expect(nivelSintetico(1.3, 8)).toHaveLength(8);
  const words = [{ start: 1, end: 1.5 }];
  expect(Math.max(...nivelPalavras(3, 8, words))).toBeLessThan(0.1);
  expect(Math.max(...nivelPalavras(1.2, 8, words))).toBeGreaterThan(0.1);
  clock.frame = 40;
  const voz = render(<SCENES.vozNarrador len={180} estilo="blocos"/>).container;
  expect(voz.querySelector('[data-onda="blocos"]')).toBeTruthy();
  cleanup();
  const { Extras } = await import('./overlays');
  const silencio = render(<NarracaoCtx.Provider value={{ words: [{ start: 50, end: 51 }] }}><Extras extras={[{ tipo: 'ondaSonora', estilo: 'barras' }]} fps={30} beatLen={120}/></NarracaoCtx.Provider>).container;
  expect(silencio.querySelector('[data-onda-extra="canto-inferior-esquerdo"]')).toBeTruthy();
});

test('caixinha presets: every preset renders small in a corner, the click turns INSCREVA-SE into INSCRITO and docs list each preset', async () => {
  const { Extras, PRESETS } = await import('./overlays');
  ['inscricao', 'inscricaoClara', 'instagram', 'like', 'sininho', 'comenta', 'produto', 'curso', 'livre'].forEach(p => { expect(PRESETS[p]).toBeTruthy(); expect(catalog.extras.caixinha.variantes[p].previa.segundos).toBeGreaterThan(0); });
  clock.frame = 20;
  const antes = render(<Extras extras={[{ tipo: 'caixinha', preset: 'inscricao', at: 0, duracao: 4 }]} fps={30} beatLen={150}/>).container;
  expect(antes.querySelector('[data-caixinha="inscricao"]').textContent).toContain('INSCREVA-SE');
  cleanup(); clock.frame = 70;
  const depois = render(<Extras extras={[{ tipo: 'caixinha', preset: 'inscricao', at: 0, duracao: 4 }]} fps={30} beatLen={150}/>).container;
  expect(depois.textContent).toContain('INSCRITO');
  cleanup(); clock.frame = 20;
  const insta = render(<Extras extras={[{ tipo: 'caixinha', preset: 'instagram', at: 0, duracao: 4 }]} fps={30} beatLen={150}/>).container;
  expect(insta.textContent).toContain('@diasverso');
});

test('the Documentação lists each extra variant (caixinha:inscricao, ondaSonora:base) over a full-screen scene from the work', async () => {
  const { BrandDocs } = await import('../../server/brand-docs.js');
  const docs = await new BrandDocs().docs();
  const insc = docs.scenes.find(item => item.id === 'caixinha:instagram');
  expect(insc.scene).toBe('evidencia');
  expect(insc.example.extras[0]).toMatchObject({ tipo: 'caixinha', preset: 'instagram' });
  expect(insc.example.midia).toBe('media:demo0');
  expect(insc.seconds).toBeGreaterThan(0);
  expect(docs.scenes.find(item => item.id === 'ondaSonora:base').example.extras[0].tipo).toBe('ondaSonora');
  expect(docs.scenes.find(item => item.id === 'confronto').example.a.midia).toBe('media:demoRecorte');
});
