// @vitest-environment node
import { expect, test } from 'vitest';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { buildPost } from '../core/post.js';
import { MotionRenderer } from '../render/motion-renderer.js';
import { makeCharacterPack } from '../test/character-fixture.js';

test('post real: o kit renderiza PNGs 1080×1080 de quiz (dois pacotes) com mídia da obra e personagem', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'contentlab-post-test-'));
  try {
    const media = [];
    for (const id of ['batman-1940', 'joker-cena', 'goku-saiyajin']) {
      const uri = path.join(dir, `${id}.png`); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=800x450', '-frames:v', '1', uri]);
      media.push({ id, kind: 'image', role: 'content', rights: 'owned', name: `${id}.png`, uri });
    }
    const pack = await makeCharacterPack(path.join(dir, 'boneco'));
    const poses = { parado: { arquivos: ['parado.png'], tons: ['base'] } };
    media.push({ id: 'pose_parado', kind: 'image', role: 'character', rights: 'owned', uri: path.join(pack, 'parado.png') });
    const project = { media, character: { poses, files: { 'parado.png': 'pose_parado' } }, creative: { packaging: {} } };
    const built = buildPost({ tipo: 'quiz', pergunta: 'Quem criou o Batman?', opcoes: [{ texto: 'Bob Kane', correta: true, midia: 'batman-1940' }, { texto: 'Joker' }], gabarito: 'Bob Kane.', gabaritoCard: true }, project);
    const files = await new MotionRenderer(dir).posts(project, { cards: built.cards, directory: path.join(dir, 'out') });
    expect(files).toHaveLength(built.cards.length);
    for (const { file } of files) { const png = await readFile(file); expect(png.readUInt32BE(16)).toBe(1080); expect(png.readUInt32BE(20)).toBe(1080); expect(png.length).toBeGreaterThan(15_000); }
    expect((await readdir(path.join(dir, 'out', 'pacote-youtube'))).sort()).toEqual(['opcao-A.png', 'opcao-B.png', 'pergunta.png']);
    expect(await readdir(path.join(dir, 'out', 'pacote-instagram-facebook'))).toHaveLength(4);
  } finally { await rm(dir, { recursive: true, force: true }); }
}, 240_000);
