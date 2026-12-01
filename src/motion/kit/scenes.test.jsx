import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
vi.mock('remotion', async importOriginal => ({ ...(await importOriginal()), useCurrentFrame: () => 30, useVideoConfig: () => ({ width: 1920, height: 1080, fps: 30, durationInFrames: 90 }) }));
import { Formula, Titulo } from './scenes';

test('a formula without an optional stamp renders its terms and a legible inequality', () => {
  render(<Formula len={90} termos={[{ rotulo: 'admiração', valor: 'ADMIRAR' }, { rotulo: 'atitude', valor: 'AGIR' }]} operadores={['≠']}/>);
  expect(screen.getByText('ADMIRAR')).toBeInTheDocument();
  expect(screen.getByText('AGIR')).toBeInTheDocument();
  expect(screen.getByText('≠')).toHaveStyle({ fontFamily: 'Arial, sans-serif' });
});

test('kinetic type on a yellow background turns white instead of using a black box', () => {
  render(<Titulo len={90} palavras={['CHANCE?']} fundo="espiral" tom="amarelo"/>);
  expect(screen.getByText('CHANCE?').style.background).toBe('');
  expect(screen.getByText('CHANCE?').style.color).toBe('rgb(255, 255, 255)');
});

test('the TV filter is applied once, proportional to the smaller side: strong is clearly heavier than light', async () => {
  const { TelaTV, tvFilter } = await import('./fx');
  const { container: strong } = render(<TelaTV nivel="forte"/>);
  expect(strong.querySelectorAll('[data-tela-tv]').length).toBe(1);
  expect(strong.querySelector('svg feTurbulence')).not.toBeNull();
  expect(strong.innerHTML).toMatch(/rgba\(0, 0, 0, 0\.56\)/);
  const { container: light } = render(<TelaTV nivel="leve"/>);
  expect(light.querySelector('[data-tela-tv]').getAttribute('data-tela-tv')).toBe('0.35');
  expect(render(<TelaTV nivel={false}/>).container.querySelector('[data-tela-tv]')).toBeNull();
  expect(tvFilter(false)).toBeUndefined();
  expect(tvFilter('forte')).toContain('contrast(1.28)');
});

test('animation helpers anticipate, overshoot and settle', async () => {
  const { pop, slide, anticipate } = await import('./fx');
  expect(pop(0, 0, 10)).toBe(0); expect(pop(5, 0, 10)).toBeGreaterThan(1.1); expect(pop(7.5, 0, 10)).toBeLessThan(1); expect(pop(10, 0, 10)).toBe(1);
  expect(Math.max(...Array.from({ length: 11 }, (_, i) => slide(i, 0, 10)))).toBeGreaterThan(1.02); expect(slide(10, 0, 10)).toBe(1);
  expect(Math.min(...Array.from({ length: 15 }, (_, i) => anticipate(i, 0, 14)))).toBeLessThan(-0.05);
  expect(Math.max(...Array.from({ length: 15 }, (_, i) => anticipate(i, 0, 14)))).toBeGreaterThan(1.03); expect(anticipate(14, 0, 14)).toBe(1);
});
