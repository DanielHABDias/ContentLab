// @vitest-environment jsdom
import React from 'react';
import { render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Livre } from './livre';
import { MOTION_KIT } from '../kit-catalog.js';

const clock = vi.hoisted(() => ({ frame: 0 }));
vi.mock('remotion', async original => ({
  ...await original(),
  useVideoConfig: () => ({ width: 1080, height: 1920, fps: 30 }),
  useCurrentFrame: () => clock.frame,
  AbsoluteFill: ({ children }) => <div>{children}</div>,
  Sequence: ({ from, durationInFrames = Infinity, children }) =>
    clock.frame >= from && clock.frame < from + durationInFrames ? children : null,
}));

test('texto entra depois do cartão e permanece durante a transição', () => {
  const scene = () => <Livre len={100} {...MOTION_KIT.cenas.livre.exemplo} />;
  const view = render(scene());
  expect(view.queryByText('Ponto de partida')).toBeNull();
  for (clock.frame of [12, 50, 102]) {
    view.rerender(scene());
    expect(view.getByText('Ponto de partida').style.left).toBe('50%');
  }
  view.unmount();
});
