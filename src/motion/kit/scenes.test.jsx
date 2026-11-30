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
  render(<Titulo len={90} palavras={['CHANCE?']} fundo="explosao" tom="amarelo"/>);
  expect(screen.getByText('CHANCE?').style.background).toBe('');
  expect(screen.getByText('CHANCE?').style.color).toBe('rgb(255, 255, 255)');
});

test('the strong TV filter adds visible scanlines, a rolling band and noise; the normal one stays light', async () => {
  const { TelaTV, tvFilter } = await import('./fx');
  const { container: strong } = render(<TelaTV nivel="forte"/>);
  expect(strong.querySelector('svg feTurbulence')).not.toBeNull();
  expect(strong.innerHTML).toContain('rgba(0, 0, 0, 0.42)');
  const { container: light } = render(<TelaTV/>);
  expect(light.querySelector('svg')).toBeNull();
  expect(light.innerHTML).toContain('rgba(0, 0, 0, 0.18)');
  expect(tvFilter('normal')).toBeUndefined();
  expect(tvFilter('forte')).toContain('contrast');
});
