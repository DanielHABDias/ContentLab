import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { incrementalKey, scopedIncrementalMedia } from '../src/render/motion-incremental.js';

test('staged bytes and metadata affect the mounted beat and its transition tail only', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'scoped-media-'));
  try {
    await mkdir(path.join(dir, 'media'));
    const file = path.join(dir, 'media', 'same.png');
    await writeFile(file, 'first');
    const props = { plan: { fps: 30, beats: [
      { scene: 'evidencia', at: 0, duration: 4, props: { midia: 'media:image' } },
      { scene: 'cta', at: 4, duration: 4, transicao: 'fluida', props: { pergunta: 'Fim?' } },
    ] }, assets: { image: { src: 'public:media/same.png', kind: 'image', w: 10 } } };
    const keys = async () => {
      const scoped = await scopedIncrementalMedia(props, dir);
      assert.ok(scoped);
      return [[0,119], [120,129], [130,239]].map(range => incrementalKey(props, range, 'env', scoped));
    };
    const original = await keys();
    await writeFile(file, 'second');
    const changed = await keys();
    assert.deepEqual(changed.map((k,i) => k === original[i]), [false,false,true]);
    props.assets.image.w = 20;
    assert.deepEqual((await keys()).map((k,i) => k === changed[i]), [false,false,true]);
    props.plan.beats[1].transicao = 'corte';
    const cut = await keys();
    await writeFile(file, 'third');
    assert.deepEqual((await keys()).map((k,i) => k === cut[i]), [false,true,true]);
    props.plan.beats[1].props.video = 'image';
    assert.equal(await scopedIncrementalMedia(props, dir), null);
    delete props.plan.beats[1].props.video;
    props.plan.beats[0].props.midia = 'image';
    assert.equal(await scopedIncrementalMedia(props, dir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('digest global permanece na chave e planos sem escopo usam todos os assets', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'scoped-global-'));
  try {
    await mkdir(path.join(dir, 'media'));
    await writeFile(path.join(dir, 'media', 'image.png'), 'image');
    const props = { plan: { fps: 30, beats: [
      { scene: 'evidencia', at: 0, duration: 4, props: { midia: 'media:image' } },
      { scene: 'cta', at: 4, duration: 4, props: { pergunta: 'Fim?' } },
    ] }, assets: { image: { src: 'public:media/image.png', kind: 'image' } }, words: [], personagem: null };
    const scoped = await scopedIncrementalMedia(props, dir);
    assert.ok(scoped);
    const range = [0, 119];
    const first = incrementalKey(props, range, { globalDigest: 'global-a' }, scoped);
    const changedGlobal = incrementalKey(props, range, { globalDigest: 'global-b' }, scoped);
    assert.notEqual(first, changedGlobal);
    props.plan.beats[1].props.video = 'unsupported-dynamic-reference';
    assert.equal(await scopedIncrementalMedia(props, dir), null);
    const fallbackBefore = incrementalKey(props, range, { globalDigest: 'global-a' });
    props.assets.image.kind = 'video';
    const fallbackAfter = incrementalKey(props, range, { globalDigest: 'global-a' });
    assert.notEqual(fallbackBefore, fallbackAfter);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
