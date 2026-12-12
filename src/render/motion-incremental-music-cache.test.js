import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { incrementalKey, incrementalRanges, renderRanges, scenePreviewKey, skipIncrementalAsset, treeDigest } from './motion-incremental.js';

const beat = (id, at) => ({ id, at, duration: 1, scene: 'evidencia', props: { zoom: 1 } });

async function staged(root, { trackName, trackBytes, voiceBytes = 'voice-stays-the-same' }) {
  await mkdir(path.join(root, 'media'), { recursive: true });
  await mkdir(path.join(root, 'sfx'), { recursive: true });
  await writeFile(path.join(root, 'media', 'narracao-voice.wav'), voiceBytes);
  await writeFile(path.join(root, 'media', `trilha-${trackName}.wav`), trackBytes);
  await writeFile(path.join(root, 'media', 'filme.mp4'), 'same-visual-source');
  await writeFile(path.join(root, 'sfx', 'pop.wav'), 'sfx-is-audio-only');
}

test('duas renderizações com nova trilha e ganho reutilizam todos os segmentos mudos; prévia com áudio invalida', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'contentlab-incremental-music-'));
  try {
    const firstPublic = path.join(temp, 'first'); const secondPublic = path.join(temp, 'second');
    await staged(firstPublic, { trackName: 'a', trackBytes: 'track-a' });
    await staged(secondPublic, { trackName: 'b', trackBytes: 'track-b' });
    const basePlan = { fps: 30, duration: 2, musicVolume: 0.28, musicRamp: 0.5, beats: [beat('one', 0), beat('two', 1)] };
    const first = { plan: basePlan, words: [], assets: { clip: 'same' }, narration: 'public:media/narracao-voice.wav', music: 'public:media/trilha-a.wav' };
    const second = structuredClone(first);
    second.plan.musicVolume = 0.6;
    second.plan.musicRamp = 2;
    second.music = 'public:media/trilha-b.wav';

    const oldSkip = relative => /^(sfx\/|media\/trilha\.)/.test(relative.split(path.sep).join('/'));
    const oldVideoEnvA = await treeDigest(firstPublic, oldSkip);
    const oldVideoEnvB = await treeDigest(secondPublic, oldSkip);
    expect(oldVideoEnvA).not.toBe(oldVideoEnvB);
    expect(incrementalKey(first, [0, 29], oldVideoEnvA)).not.toBe(incrementalKey(second, [0, 29], oldVideoEnvB));

    const videoEnvA = await treeDigest(firstPublic, relative => skipIncrementalAsset(relative, { excludeMusic: true, musicPath: first.music }));
    const videoEnvB = await treeDigest(secondPublic, relative => skipIncrementalAsset(relative, { excludeMusic: true, musicPath: second.music }));
    expect(videoEnvA).toBe(videoEnvB);
    expect(skipIncrementalAsset('media/trilha-artwork.jpg', { excludeMusic: true, musicPath: first.music })).toBe(false);

    const previewEnvA = await treeDigest(firstPublic, relative => skipIncrementalAsset(relative));
    const previewEnvB = await treeDigest(secondPublic, relative => skipIncrementalAsset(relative));
    const range = [0, 29];
    expect(scenePreviewKey(first, range, previewEnvA)).not.toBe(scenePreviewKey(second, range, previewEnvB));

    const cache = new Map(); let rendered = 0;
    const renderPass = async (props, environment) => renderRanges(incrementalRanges(props.plan.beats, 30, 60), {
      resolve: async frames => cache.get(incrementalKey(props, frames, environment)) || null,
      render: async frames => {
        rendered++;
        const file = `video-${frames[0]}`;
        cache.set(incrementalKey(props, frames, environment), file);
        return file;
      },
    });
    const result1 = await renderPass(first, videoEnvA);
    const result2 = await renderPass(second, videoEnvB);
    expect(result1.map(item => item.cached)).toEqual([false, false]);
    expect(result2.map(item => item.cached)).toEqual([true, true]);
    expect(rendered).toBe(2);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('voz narrada continua invalidando o cache visual que pode alimentar ondas sonoras', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'contentlab-incremental-voice-'));
  try {
    const firstPublic = path.join(temp, 'first'); const secondPublic = path.join(temp, 'second');
    await staged(firstPublic, { trackName: 'same', trackBytes: 'track', voiceBytes: 'voice-a' });
    await staged(secondPublic, { trackName: 'same', trackBytes: 'track', voiceBytes: 'voice-b' });
    const props = { plan: { fps: 30, duration: 1, beats: [beat('one', 0)] }, words: [], assets: {}, narration: 'public:media/narracao-voice.wav' };
    const envA = await treeDigest(firstPublic, relative => skipIncrementalAsset(relative, { excludeMusic: true, musicPath: props.narration.replace('narracao-voice.wav', 'trilha-same.wav') }));
    const envB = await treeDigest(secondPublic, relative => skipIncrementalAsset(relative, { excludeMusic: true, musicPath: props.narration.replace('narracao-voice.wav', 'trilha-same.wav') }));
    expect(incrementalKey(props, [0, 29], envA)).not.toBe(incrementalKey(props, [0, 29], envB));
  } finally { await rm(temp, { recursive: true, force: true }); }
});
