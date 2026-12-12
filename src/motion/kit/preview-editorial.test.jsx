// @vitest-environment jsdom
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
vi.mock('remotion', async original => ({ ...await original(), useCurrentFrame: () => 30, useVideoConfig: () => ({ width: 1920, height: 1080, fps: 30 }) }));
import { TelaTV, tvFilter } from './fx';
import { agruparMolduras } from './passagens';
afterEach(cleanup);

test('TV sutil keeps fine static scanlines without global brightness filtering or travelling band', () => {
  expect(tvFilter('sutil')).toBeUndefined();
  const { container } = render(<TelaTV nivel="sutil"/>);
  const edge = container.querySelector('[data-tela-tv="sutil"]');
  expect(edge).toBeTruthy();
  expect(edge.children).toHaveLength(1);
  expect(edge.querySelector('[data-tv-linhas]').style.backgroundImage).toContain('repeating-linear-gradient');
  expect(edge.querySelector('svg')).toBeNull();
  expect(edge.style.background).toContain('transparent 75%');
});

test('a frame remains continuous across cuts and restarts on a new visual language', () => {
  const beat = (id, at, extra = {}) => ({ id, at, duration: 2, scene: 'evidencia', transicao: 'corte', props: { cheia: true }, moldura: { obra: 'OS VINGADORES', estilo: 'cinema' }, ...extra });
  const runs = agruparMolduras([beat('a',0),beat('b',2),beat('c',4,{transicao:'empurrar'}),beat('d',6,{moldura:false}),beat('e',8)],30);
  expect(runs.map(({from,len})=>({from,len}))).toEqual([{from:0,len:120},{from:120,len:60},{from:240,len:60}]);
  expect(agruparMolduras([beat('a',0),beat('b',2,{moldura:{obra:'ULTIMATO',estilo:'cinema'}})],30)).toHaveLength(2);
  expect(agruparMolduras([beat('a',0),beat('b',3)],30)).toHaveLength(2);
});
