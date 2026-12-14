import path from 'node:path';
import { mkdir, cp, copyFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

export async function prepareRun(work, name, warmDir = null) {
  if (!/^[a-z0-9-]+$/i.test(name)) throw new Error('Nome de execução inválido');
  const dir = path.join(work, name);
  await mkdir(dir);
  if (warmDir) await cp(path.join(warmDir, 'motion-incremental-v1'), path.join(dir, 'motion-incremental-v1'), { recursive: true, errorOnExist: true, force: false });
  return dir;
}

export const assetNames = ['image.png', 'clip.mp4', 'music.wav', 'voice.wav'];
export async function prepareAssets(dir, previousAssets = null) {
  await mkdir(dir);
  if (previousAssets) {
    for (const name of assetNames) await copyFile(path.join(previousAssets, name), path.join(dir, name));
    return;
  }
  const ff = args => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { stdio: 'pipe' });
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30', '-frames:v', '1', '-threads', '1', path.join(dir, 'image.png')]);
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=4:sample_rate=48000', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(dir, 'clip.mp4')]);
  ff(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=24:sample_rate=48000', path.join(dir, 'music.wav')]);
  ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=20:sample_rate=48000', '-af', "volume='if(lt(mod(t,1),0.5),0.8,0)':eval=frame", path.join(dir, 'voice.wav')]);
}

export const scenarios = ['F', 'Q', 'A', 'C', 'I'];
export function fixture(dir, scenario = 'F', { scale = 1, three = false, numericLoudness = false } = {}) {
  if (!scenarios.includes(scenario)) throw new Error('Cenário inválido');
  const media = ['image.png', 'clip.mp4', 'music.wav'].map((name, i) => ({ id: ['image', 'clip', 'music'][i], uri: path.join(dir, name), kind: i === 0 ? 'image' : i === 1 ? 'video' : 'audio' }));
  const fonte = { tipo: 'caixinha', preset: 'fonte', texto: 'Fixture', at: 0, duracao: 4 };
  const beats = [
    { scene: 'titulo', props: { palavras: ['FIXTURE', 'MOTION'] } },
    { scene: 'evidencia', props: { midia: 'media:image', rotulo: 'Imagem', legenda: 'Referência' }, moldura: { obra: 'Fixture', estilo: 'hq' }, extras: [fonte] },
    { scene: 'evidencia', props: { midia: 'media:clip', rotulo: 'Vídeo', tela: true, som: true }, moldura: { obra: 'Fixture', estilo: 'hq' }, transicao: 'corte', extras: [fonte] },
    { scene: 'numero', props: { valor: scenario === 'C' ? 75 : 50, de: 100, sufixo: '%', rotulo: 'Marcador', fonte: 'Fixture' }, extras: [{ tipo: 'ondaSonora', at: 0, duracao: 4 }] },
    { scene: 'frase', props: { linhas: ['Sincronia', 'de referência'], destaque: 'FIM' }, duracaoTransicao: 2 },
    { scene: three ? 'paineis3d' : 'cta', props: three ? { paineis: [{ midia: 'media:image', rotulo: 'A' }, { midia: 'media:clip', rotulo: 'B' }] } : { pergunta: 'Fim da fixture?' } },
  ].map((beat, i) => ({ id: `b${i}`, at: i * 4, duration: 4, transicao: 'fluida', flash: false, sfx: i === 0 ? [{ name: 'impact', at: 0, volume: .3 }] : [], ...beat }));
  return { scale, project: { aspectRatio: '16:9', timeline: { fps: 30 }, media, motion: { schema: 'contentlab-motion-v1', beats, narration: true, captions: true, loudness: numericLoudness ? -14 : null, pausas: [{ em: 8, duracao: 4 }], music: { mediaId: 'music', volume: scenario === 'A' ? .5 : .2, duck: .5 }, voz: { volume: 1 } }, motionInputs: { narration: path.join(dir, 'voice.wav'), narrationSeconds: 20, music: path.join(dir, 'music.wav'), words: Array.from({ length: 20 }, (_, i) => ({ text: `marcador${i}`, start: i, end: i + .5 })) } } };
}

export function statistics(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const q = p => { const n = (sorted.length - 1) * p, i = Math.floor(n); return sorted[i] + (sorted[Math.ceil(n)] - sorted[i]) * (n - i); };
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return { n: sorted.length, median: q(.5), iqr: q(.75) - q(.25), min: sorted[0], max: sorted.at(-1), variance: sorted.length > 1 ? sorted.reduce((a, b) => a + (b - mean) ** 2, 0) / (sorted.length - 1) : null };
}
