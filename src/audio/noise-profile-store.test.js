import { test, expect, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile, readFile, readdir } from 'node:fs/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import os from 'node:os';
import { NoiseProfileStore, noiseKey } from './noise-profile-store.js';

const roots = []; afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
const metadata = { conditions: { gain: '100%', fan: 'Máximo' }, settings: { deviceId: 'fixture-mic', noiseSuppression: false, autoGainControl: false, echoCancellation: false }, device: 'Fixture' };
function noiseWave() {
  const data = Buffer.alloc(44 + 480000 * 4); data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(3, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(48000, 24); data.writeUInt32LE(192000, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(32, 34); data.write('data', 36); data.writeUInt32LE(data.length - 44, 40);
  let n = 1234; for (let i = 0; i < 480000; i++) { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; data.writeFloatLE((n / 2 ** 32 * 2 - 1) * .01, 44 + i * 4); } return data;
}
test('rejected voice cannot replace an accepted profile; clearing touches only the noise profile', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-noise-test-')); roots.push(root);
  const voice = path.join(root, 'voice-reference-fixture.wav'); await writeFile(voice, 'reference marker');
  let speech = false; const store = new NoiseProfileStore({ root, detectSpeech: async () => speech }); const data = noiseWave();
  const upload = () => store.upload({ metadata, stream: Readable.from(data), size: data.length });
  await store.saveIndex([{ id: '../voice-reference-fixture', key: noiseKey(metadata) }]);
  const accepted = await upload(); const original = await readFile((await store.file(accepted.id)).file);
  expect(await readFile(voice, 'utf8')).toBe('reference marker');
  speech = true; await expect(upload()).rejects.toThrow(/fala/); expect((await store.list()).map(p => p.id)).toEqual([accepted.id]); expect((await readFile((await store.file(accepted.id)).file)).equals(original)).toBe(true);
  expect((await readdir(store.root)).filter(f => f.endsWith('.wav'))).toEqual([accepted.id + '.wav']);
  await store.clear(accepted.id); expect(await store.list()).toEqual([]); expect(await readFile(voice, 'utf8')).toBe('reference marker');
  await expect(store.clear('../../voice-reference-fixture')).rejects.toThrow(/inválido/);
});
test('noise association changes with microphone, gain or fan, and processed input is refused', async () => {
  for (const other of [ { ...metadata, settings: { ...metadata.settings, deviceId: 'other' } }, { ...metadata, conditions: { ...metadata.conditions, gain: '50%' } }, { ...metadata, conditions: { ...metadata.conditions, fan: 'Médio' } } ]) expect(noiseKey(other)).not.toBe(noiseKey(metadata));
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-noise-test-')); roots.push(root); const store = new NoiseProfileStore({ root, detectSpeech: async () => false });
  await expect(store.upload({ metadata: { ...metadata, settings: { ...metadata.settings, noiseSuppression: true } }, stream: Readable.from('unused'), size: 100 })).rejects.toThrow(/desligados/);
});
