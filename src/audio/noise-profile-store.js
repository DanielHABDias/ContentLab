import { mkdir, readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { randomUUID, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { pcmInfo } from './denoise.js';

const run = promisify(execFile);
const opts = { timeout: 60_000, maxBuffer: 8 * 1024 ** 2 };
const valid = id => /^noise_[a-f0-9]{32}$/.test(id || '');
const text = value => String(value || '').trim().slice(0, 200);
export function noiseKey(metadata) {
  const deviceId = metadata?.settings?.deviceId;
  const gain = text(metadata?.conditions?.gain), fan = text(metadata?.conditions?.fan);
  if (!deviceId || !gain || !fan) throw Error('Informe ganho e ventilador, e use um microfone identificado para calibrar.');
  return createHash('sha256').update(JSON.stringify([deviceId, gain.toLowerCase(), fan.toLowerCase()])).digest('hex');
}

/** Noise-only files live here, entirely separate from projects and AI voice references. */
export class NoiseProfileStore {
  constructor({ root, toolsDirectory, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', detectSpeech }) {
    this.root = path.join(root, '.noise-profiles'); this.toolsDirectory = toolsDirectory; this.ffmpeg = ffmpeg; this.ffprobe = ffprobe;
    this.detectSpeech = detectSpeech || (async file => {
      const result = await run(path.join(this.toolsDirectory, 'bin/whisper-vad-speech-segments'), ['--vad-model', path.join(this.toolsDirectory, 'models/ggml-silero-v5.1.2.bin'), '--file', file, '--no-prints', '--vad-threshold', '0.2', '--vad-min-speech-duration-ms', '60', '--vad-min-silence-duration-ms', '100', '--vad-speech-pad-ms', '100'], opts);
      return /start = [\d.]+, end = [\d.]+/.test(result.stdout + result.stderr);
    });
  }
  async list() {
    try { return JSON.parse(await readFile(path.join(this.root, 'index.json'), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  }
  async saveIndex(profiles) {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const file = path.join(this.root, 'index.json');
    await writeFile(file + '.tmp', JSON.stringify(profiles, null, 2), { mode: 0o600 }); await rename(file + '.tmp', file);
  }
  async file(id) {
    if (!valid(id)) throw Error('Perfil de ruído inválido.');
    const profile = (await this.list()).find(p => p.id === id); if (!profile) throw Error('Perfil de ruído não encontrado.');
    const file = path.join(this.root, id + '.wav'); const info = await stat(file);
    return { file, size: info.size, contentType: 'audio/wav', profile };
  }
  async clear(id) {
    if (!valid(id)) throw Error('Perfil de ruído inválido.');
    const profiles = await this.list(); if (!profiles.some(p => p.id === id)) throw Error('Perfil de ruído não encontrado.');
    await this.saveIndex(profiles.filter(p => p.id !== id)); await rm(path.join(this.root, id + '.wav'), { force: true });
    return { cleared: id };
  }
  async upload({ metadata, stream, size, capture }) {
    if (!(size > 44 && size < 5 * 1024 ** 2)) throw Error('A calibração precisa de uma gravação local curta, de 10 segundos.');
    const key = noiseKey(metadata);
    if (metadata.settings.noiseSuppression !== false || metadata.settings.autoGainControl === true || metadata.settings.echoCancellation === true || metadata.settings.voiceIsolation === true) throw Error('Grave o perfil com supressão, isolamento, ganho automático e eco desligados.');
    if (metadata.issues?.length || metadata.clippedSamples) throw Error('A calibração teve saturação ou aviso do gravador. Repita com sinal estável.');
    const id = 'noise_' + randomUUID().replaceAll('-', '');
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const temp = path.join(this.root, id + '.partial'), target = path.join(this.root, id + '.wav');
    try {
      let received = 0; stream.on('data', chunk => { received += chunk.length; if (received > size) stream.destroy(Error('Gravação maior que o informado.')); });
      await pipeline(stream, createWriteStream(temp, { mode: 0o600 })); if (received !== size) throw Error('Gravação de ruído incompleta.');
      let info;
      if(capture){
        if(capture!=='deepfilternet3-pcm-v2')throw Error('Formato de gravação do ambiente inválido.');
        const {stdout}=await run(this.ffprobe,['-v','error','-show_entries','stream=codec_name,sample_rate,channels,duration_ts,time_base','-of','json',temp],opts);
        const audio=JSON.parse(stdout).streams?.[0];if(audio?.codec_name!=='pcm_f32le'||audio.channels!==2||Number(audio.sample_rate)!==48000||audio.time_base!=='1/48000')throw Error('Formato de gravação do ambiente inválido.');
        info={duration:audio.duration_ts/48000};
      }else info=await pcmInfo(temp,this.ffprobe);
      if(info.duration<10||info.duration>12)throw Error('Grave dez segundos completos de ruído, sem falar.');
      await run(this.ffmpeg, ['-v', 'error', '-i', temp, '-af', (capture?'pan=mono|c0=c0,':'')+'atrim=end_sample=480000,asetpts=PTS-STARTPTS', '-c:a', 'pcm_f32le', '-y', target], opts);
      if (await this.detectSpeech(target)) throw Error('Foi detectado som parecido com fala. O perfil foi recusado: grave novamente sem falar, respirar perto do microfone ou tocar nele.');
      const { stdout } = await run(this.ffmpeg, ['-v', 'error', '-i', target, '-f', 'f32le', '-'], { ...opts, encoding: 'buffer' });
      let sum = 0, peak = 0; const levels = [];
      for (let second = 0; second < 10; second++) {
        let power = 0;
        for (let i = 0; i < 48000; i++) { const v = stdout.readFloatLE((second * 48000 + i) * 4); if (!Number.isFinite(v)) throw Error('O sinal de ruído contém valores inválidos.'); power += v * v; peak = Math.max(peak, Math.abs(v)); }
        sum += power; levels.push(10 * Math.log10(power / 48000));
      }
      const rmsDb = 10 * Math.log10(sum / 480000);
      if (!Number.isFinite(rmsDb) || rmsDb < -85 || peak >= .999) throw Error('O ruído ficou inaudível, desconectado ou saturado. Confira o microfone e repita.');
      if (Math.max(...levels) - Math.min(...levels) > 12) throw Error('O ruído variou demais. Grave apenas o ventilador estável, sem movimentos ou toques.');
      const profile = { id, key, createdAt: new Date().toISOString(), device: text(metadata.device), settings: { deviceId: metadata.settings.deviceId, sampleRate: metadata.settings.sampleRate, noiseSuppression: false, autoGainControl: false, echoCancellation: false }, conditions: { gain: text(metadata.conditions.gain), fan: text(metadata.conditions.fan) }, duration: 10, frames: 480000, rmsDb, peakDb: 20 * Math.log10(peak), speechCheck: { engine: 'Silero v5.1.2', threshold: .2, detectedSegments: 0 }, sha256: createHash('sha256').update(await readFile(target)).digest('hex') };
      const old = await this.list(); await this.saveIndex([profile, ...old.filter(p => p.key !== key)]);
      for (const p of old.filter(p => p.key === key && valid(p.id))) await rm(path.join(this.root, p.id + '.wav'), { force: true });
      return profile;
    } catch (e) { await rm(target, { force: true }); throw e; }
    finally { await rm(temp, { force: true }); }
  }
}

/** Train only on the separate accepted noise prefix, freeze before voice, compensate FFT delay. */
export async function spectralDenoise({ source, target, profileFile, strengthDb = 6, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', signal }) {
  if (!Number.isFinite(strengthDb) || strengthDb < 2 || strengthDb > 10) throw Error('Use uma redução moderada entre 2 e 10 dB.');
  const sourceInfo = await pcmInfo(source, ffprobe, signal), profileInfo = await pcmInfo(profileFile, ffprobe, signal);
  if (profileInfo.frames !== 480000) throw Error('Perfil de ruído incompleto. Regrave a calibração.');
  const { stdout: pcm } = await run(ffmpeg, ['-v', 'error', '-i', profileFile, '-f', 'f32le', '-'], { ...opts, signal, encoding: 'buffer' });
  let power = 0; for (let i = 0; i < pcm.length; i += 4) power += pcm.readFloatLE(i) ** 2;
  // An initial floor derived from the actual noise avoids a no-op on tonal fans,
  // where afftdn's flatness detector may never update an initial -80 dB floor.
  const noiseRmsDb = 10 * Math.log10(power / profileInfo.frames);
  if (!Number.isFinite(noiseRmsDb)) throw Error('O perfil não contém ruído mensurável.');
  const noiseFloorDb = Math.max(-80, Math.min(-20, noiseRmsDb - 3));
  // afftdn: three 12.5 ms windows, two hops of algorithmic delay (verified with fixtures).
  const delayFrames = 1200, start = profileInfo.frames + delayFrames;
  const filter = `[0:a][1:a]concat=n=2:v=0:a=1,apad=pad_len=9600,asendcmd=c='0 afftdn sn start;9.5 afftdn sn stop;9.7 afftdn tn 0',afftdn=nr=${strengthDb}:nf=${noiseFloorDb}:tn=1:gs=6:ad=0.7,atrim=start_sample=${start}:end_sample=${start + sourceInfo.frames},asetpts=PTS-STARTPTS[out]`;
  await run(ffmpeg, ['-hide_banner', '-i', profileFile, '-i', source, '-filter_complex', filter, '-map', '[out]', '-c:a', 'pcm_f32le', '-y', target], { ...opts, signal });
  const result = await pcmInfo(target, ffprobe, signal); if (result.frames !== sourceInfo.frames) throw Error('A redução espectral não preservou a duração exata.');
  return { method: 'afftdn-sampled-noise-profile', strengthDb, noiseFloorDb, initialFloorMethod: 'profile-rms-minus-3dB', delayFrames, profileFrames: 480000, sampleNoiseStopSeconds: 9.5, noiseTrackingFrozenSeconds: 9.7, gainSmoothingRadius: 6, frames: result.frames, compression: false, normalization: false, trimPauses: false };
}
