import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
vi.mock('remotion', async importOriginal => ({ ...(await importOriginal()), useCurrentFrame: () => 140, useVideoConfig: () => ({ width: 1920, height: 1080, fps: 30, durationInFrames: 150 }) }));
import { GradeCrescente, PaginaDeitada, PalavraProfunda, TituloMutante } from './motion-design';

test('tituloMutante keeps every word on screen once it has appeared', () => {
  render(<TituloMutante len={150} palavras={['ELE', 'NUNCA', 'DESISTIU']}/>);
  ['ELE', 'NUNCA', 'DESISTIU'].forEach(word => expect(screen.getByText(word)).toBeInTheDocument());
});

test('paginaDeitada ends on the giant word after the camera flight', () => {
  render(<PaginaDeitada len={150} midia="media:x" rotulo="A PÁGINA" palavra="OLHA ISSO"/>);
  expect(screen.getByText('OLHA ISSO')).toBeInTheDocument();
  expect(screen.getAllByText('A PÁGINA').length).toBeGreaterThan(0);
});

test('palavraProfunda draws the word as extruded layers plus a front face', () => {
  render(<PalavraProfunda len={150} palavra="ESCOLHA"/>);
  expect(screen.getAllByText('ESCOLHA').length).toBeGreaterThan(5);
});

test('gradeCrescente closes with the final word over the grid', () => {
  render(<GradeCrescente len={150} palavra="UM SISTEMA"/>);
  expect(screen.getByText('UM SISTEMA')).toBeInTheDocument();
});
