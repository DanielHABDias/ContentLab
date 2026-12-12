import { test, expect } from 'vitest';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MotionRenderer } from './motion-renderer.js';
import { motionPlanSchema } from '../core/contracts.js';

test('mixagem com ganho fixo preserva os bytes sem invocar medição, normalização ou limitador', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cl-fixed-audio-'));
  try {
    const input = path.join(dir, 'raw.mp4'); const output = path.join(dir, 'final.mp4');
    const bytes = Buffer.from('mix já codificado — preservar'); await writeFile(input, bytes);
    const renderer = new MotionRenderer(dir, { ffmpeg: '/must-not-run-ffmpeg' });
    await renderer.finalizeAudio(input, output, null);
    expect(await readFile(output)).toEqual(bytes);
    expect(await readFile(input)).toEqual(bytes);
    const plan = motionPlanSchema.parse({ schema: 'contentlab-motion-v1', beats: [{ id: 'a', scene: 'evidencia', at: 0, duration: 2 }], loudness: null, voz: { volume: 1.1 } });
    expect(plan.loudness).toBeNull(); expect(plan.voz.volume).toBe(1.1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
