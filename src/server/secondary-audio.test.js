// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { buildVoiceTrack, checkSegments, fitSegments, mixSecondary } from './secondary-audio.js';

const roots = [];
afterEach(async () => Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))));
const tone = (file, seconds, frequency) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=${seconds}`, '-ar', '48000', file]);
const duration = file => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());

test('fala longa acelera até o limite e o que não cabe é apontado', () => {
  const fit = fitSegments([{ at: 0 }, { at: 2 }, { at: 5 }], [1, 3.2, 4], 7, 1.12);
  expect(fit.map(item => [item.speed, item.over > 0])).toEqual([[1, false], [1.067, false], [1.12, true]]);
  expect(() => checkSegments([{ at: 1 }, { at: 1 }], 10)).toThrow(/fora de ordem/);
  expect(() => checkSegments([{ at: 11 }], 10)).toThrow(/depois do fim/);
});

test('faixa de voz e mixagem saem com a duração exata do vídeo', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cl-sec-')); roots.push(root);
  const [a, b, bed, voice, out] = ['a', 'b', 'bed', 'voz', 'final'].map(name => path.join(root, `${name}.wav`));
  tone(a, 1, 400); tone(b, 2.2, 600); tone(bed, 5.4, 100);
  const fit = fitSegments([{ at: 0.5 }, { at: 3 }], [1, 2.2], 6);
  await buildVoiceTrack('ffmpeg', [a, b], fit, 6, voice);
  expect(duration(voice)).toBeCloseTo(6, 2);
  await mixSecondary('ffmpeg', bed, voice, out, { total: 6 });
  expect(duration(out)).toBeCloseTo(6, 2);
}, 60_000);
