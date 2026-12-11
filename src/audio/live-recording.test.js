import { expect, test, vi } from 'vitest';
import { recordingWav } from './live-recording.js';
// No browser DSP or microphone here; the byte contract is independently checked with FFmpeg in server tests.
test('WAV preserves raw and cleaned floats as separate channels without lossy encoding', async () => {
  const chunks = [new Float32Array([0.1, 0.02, -0.3, -0.2]), new Float32Array([0, 0.01])];
  const blob = recordingWav(chunks);
  // jsdom Blob does not expose arrayBuffer; use FileReader.
  const bytes = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsArrayBuffer(blob); });
  const v = new DataView(bytes);
  expect(blob.type).toBe('audio/wav'); expect(blob.size).toBe(44 + 6 * 4);
  expect(v.getUint16(20, true)).toBe(3); expect(v.getUint16(22, true)).toBe(2);
  expect(v.getUint32(24, true)).toBe(48000); expect(v.getUint16(34, true)).toBe(32);
  expect(v.getUint32(40, true)).toBe(24); expect(v.getFloat32(44, true)).toBeCloseTo(0.1, 6); expect(v.getFloat32(48, true)).toBeCloseTo(0.02, 6);
});
