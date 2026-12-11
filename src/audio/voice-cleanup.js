import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { limitedDeepFilter } from './denoise.js';
import { spectralDenoise } from './noise-profile-store.js';
import { LIVE_ATTENUATION_DB } from './capture-preset.js';

const run = promisify(execFile);
export const AUTOMATIC_RECIPE = 'automatic-voice-v1';

const label = text => String(text || '').replace(/\([^)]*\)/g,'').trim().toLowerCase();
/** Legacy own-voice files use the global environment; explicit different devices do not. */
export function chooseNoiseProfile(profiles, metadata) {
  if (!metadata?.settings?.deviceId && !metadata?.device) return profiles[0] || null;
  const exact = profiles.find(p=>p.settings.deviceId===metadata?.settings?.deviceId);
  if(exact)return exact;
  const sameLabel=profiles.filter(p=>label(p.device)&&label(p.device)===label(metadata?.device));
  return sameLabel.find(p=>p.id===metadata?.noiseProfileId)||sameLabel.find(p=>p.migratedFromAudioLab)||null;
}

/** One fixed, measured preset. The final chain starts from raw, never the live-filtered copy. */
export async function cleanAutomatically({ source, target, profileFile, deepFilter, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', signal }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'contentlab-auto-'));
  try {
    let input = path.join(directory, 'source.wav'), spectral = null;
    await run(ffmpeg, ['-v', 'error', '-i', source, '-map', '0:a:0', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_f32le', '-y', input], { signal, timeout: 30 * 60_000 });
    const original = input;
    if (profileFile) {
      input = path.join(directory, 'profile-cleaned.wav');
      spectral = await spectralDenoise({ source: original, target: input, profileFile, strengthDb: 6, ffmpeg, ffprobe, signal });
    }
    const df = await limitedDeepFilter({ source: input, target, attenuationDb: LIVE_ATTENUATION_DB, deepFilter, ffmpeg, ffprobe, signal });
    return { recipe: AUTOMATIC_RECIPE, order: spectral ? ['sampled-noise-profile', 'DeepFilterNet3'] : ['DeepFilterNet3'], spectral, deepFilter: df, frames: df.frames, compression: false, normalization: false, trimPauses: false };
  } finally { await rm(directory, { recursive: true, force: true }); }
}
