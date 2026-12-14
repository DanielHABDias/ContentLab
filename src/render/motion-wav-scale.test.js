import { expect, test, vi } from 'vitest';
import { renderIncrementalWav } from './motion-renderer.js';

test.each([[1, 0.5], [0.5, 0.5], [1 / 3, 1 / 3]])('limita apenas opções da mixagem WAV para escala %s', async (scale, expected) => {
  const renderMedia = vi.fn();
  const options = { scale, composition: {}, cancelSignal: {}, inputProps: {} };
  await renderIncrementalWav(renderMedia, options, 'mix.wav');
  expect(renderMedia).toHaveBeenCalledWith({ ...options, scale: expected, codec: 'wav', outputLocation: 'mix.wav' });
  expect(options.scale).toBe(scale);
});
