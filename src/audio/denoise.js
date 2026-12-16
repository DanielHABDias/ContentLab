import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const run = promisify(execFile);
const options = { timeout: 6 * 60 * 60_000, maxBuffer: 8 * 1024 ** 2 };

export async function pcmInfo(file, ffprobe = 'ffprobe', signal) {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels,duration_ts,time_base', '-of', 'json', file], { ...options, signal });
  const stream = JSON.parse(stdout).streams?.[0];
  if (Number(stream?.sample_rate) !== 48000 || stream.channels !== 1 || stream.time_base !== '1/48000' || !(stream.duration_ts > 0)) throw Error('A comparação requer WAV mono de 48 kHz com duração exata.');
  return { frames: Number(stream.duration_ts), sampleRate: 48000, duration: Number(stream.duration_ts) / 48000 };
}

export const extractRawCapture = options => extractCaptureChannel(options, 0);
export const extractCleanCapture = options => extractCaptureChannel(options, 1);

async function extractCaptureChannel({source,target,capture,ffmpeg='ffmpeg',ffprobe='ffprobe',signal}, channel) {
  if(!['deepfilternet3-pcm-v1','deepfilternet3-pcm-v2'].includes(capture))throw Error('Formato de gravação inválido.');
  const {stdout}=await run(ffprobe,['-v','error','-show_entries','stream=codec_name,sample_rate,channels','-of','json',source],{...options,signal});
  const audio=JSON.parse(stdout).streams?.[0];if(audio?.codec_name!=='pcm_f32le'||audio.channels!==2||Number(audio.sample_rate)!==48000)throw Error('Formato de gravação inválido.');
  await run(ffmpeg,['-v','error','-i',source,'-af','pan=mono|c0=c'+channel,'-c:a','pcm_f32le','-ar','48000','-y',target],{...options,signal});
}

/** Native attenuation limit mixes dry/wet inside the model's aligned STFT path. */
export async function limitedDeepFilter({ source, target, attenuationDb, deepFilter, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', signal }) {
  if (attenuationDb !== 16) throw Error('Intensidade de tratamento não suportada.');
  const info = await pcmInfo(source, ffprobe, signal);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'contentlab-light-df-'));
  try {
    const input = path.join(directory, 'input.wav');
    const output = path.join(directory, 'output');
    await mkdir(output);
    await run(ffmpeg, ['-v', 'error', '-i', source, '-af', 'apad=pad_len=9600', '-c:a', 'pcm_f32le', '-y', input], { ...options, signal });
    await run(deepFilter, ['--compensate-delay', '--atten-lim-db', String(attenuationDb), '--output-dir', output, input], { ...options, signal });
    await run(ffmpeg, ['-v', 'error', '-i', path.join(output, 'input.wav'), '-af', `atrim=end_sample=${info.frames},asetpts=PTS-STARTPTS`, '-c:a', 'pcm_f32le', '-y', target], { ...options, signal });
    const result = await pcmInfo(target, ffprobe, signal);
    if (result.frames !== info.frames) throw Error('O filtro não preservou todos os quadros da captura.');
    return { method: 'deepfilternet-native-attenuation-limit', attenuationDb, delayCompensated: true, internalAlignedMix: true, tailPaddingFrames: 9600, frames: result.frames, compression: false, normalization: false, trimPauses: false };
  } finally { await rm(directory, { recursive: true, force: true }); }
}
