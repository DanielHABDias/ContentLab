import { expect, test } from 'vitest';
import { captionChunks, checkThumbText, defaultVariants, headline, singleVariant } from './production-operations.js';
import { packagingVariants } from '../core/workflow.js';
import { thumbnailVariantSchema } from '../core/thumbnail.js';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TranscriptStore } from '../media/transcript-store.js';
import { ProductionOperations } from './production-operations.js';

test('chamada do slide corta em palavra inteira e legenda não deixa palavra sozinha', () => {
  expect(headline('Frase curta. Outra.', 80)).toBe('Frase curta.');
  const long = headline('Além disso, um neurotransmissor chamado noradrenalina, essencial para fixar lembranças, cai ao mínimo enquanto sonhamos.', 80);
  expect(long.endsWith('…')).toBe(true); expect(long.length).toBeLessThanOrEqual(81); expect(long).not.toMatch(/\s\S{1,3}…$/);
  const chunks = captionChunks('O mel tem pouquíssima água e é ácido, então bactérias não conseguem sobreviver nele.');
  expect(chunks.every(chunk => chunk.length >= 14)).toBe(true);
  expect(chunks.join(' ').replaceAll('\n', ' ')).toContain('sobreviver nele.');
});

test('Short não tem teste A/B: um título e uma thumbnail (A); vídeo longo segue com A e B', () => {
  const short = { type: 'short' }; const long = { type: 'long' };
  expect(packagingVariants(short)).toEqual(['A']); expect(packagingVariants(long)).toEqual(['A', 'B']);
  const pair = [{ label: 'A', text: 'UM' }, { label: 'B', text: 'DOIS' }];
  expect(singleVariant(short, defaultVariants(short, pair))).toEqual([{ label: 'A', text: 'UM' }]);
  expect(singleVariant(long, defaultVariants(long, pair))).toEqual(pair);
  expect(singleVariant(short, [{ text: 'SÓ' }])).toEqual([{ label: 'A', text: 'SÓ' }]);
  expect(() => singleVariant(short, [{ label: 'B', text: 'B' }])).toThrow(/Short não tem teste A\/B/);
  expect(() => singleVariant(short, pair)).toThrow(/Short não tem teste A\/B/);
});

const thumbCode = variant => { try { checkThumbText(variant); return null; } catch (error) { return error.code; } };

test('limite de palavras da thumbnail: hq soma afirmação e pergunta até 10; os demais layouts ficam em 4', () => {
  expect(thumbCode({ label: 'A', layout: 'hq', text: 'O herói nunca volta', question: 'Quem ainda acredita?' })).toBeNull();
  expect(thumbCode({ label: 'A', layout: 'hq', text: 'UM DOIS TRÊS QUATRO SEIS SETE', question: 'OITO NOVE DEZ ONZE DOZE' })).toBe('THUMB_TEXT_LONG');
  expect(thumbCode({ label: 'A', layout: 'palavra', text: 'UM DOIS TRÊS QUATRO CINCO' })).toBe('THUMB_TEXT_LONG');
  expect(thumbCode({ label: 'A', layout: 'lado', text: 'UM *DOIS* TRÊS QUATRO', foregroundText: { text: 'CINCO' } })).toBe('THUMB_TEXT_LONG');
  expect(thumbCode({ label: 'A', layout: 'lado', text: 'UM DOIS TRÊS QUATRO' })).toBeNull();
});

test('checkThumbText aceita hq sem texto e sem pergunta (modo imagem)', () => {
  expect(thumbCode({ label: 'A', layout: 'hq', mediaId: 'm1' })).toBeNull();
});

test('schema de thumbnail aceita hq com pergunta, grade, hqBoxes e textX (depende do schema em core/thumbnail.js)', () => {
  const variant = thumbnailVariantSchema.parse({ label: 'A', layout: 'hq', text: 'O herói nunca volta', question: 'Quem ainda acredita?', grade: { preset: 'cinema' }, hqBoxes: { statement: { x: 40, y: 420, width: 560, size: 80, rotate: -2 }, dots: .35 }, textX: .5 });
  expect(variant.question).toBe('Quem ainda acredita?');
  expect(() => checkThumbText(variant)).not.toThrow();
});

test('motionInputs mantém tempos da montagem e seleciona override só para o arquivo de voz do render', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'contentlab-render-voice-'));
  try {
    const original = { id: 'media_original', kind: 'audio', rights: 'owned', uri: '/original.wav', sha256: 'a'.repeat(64), metadata: { durationSeconds: 307.524 } };
    const levelled = { id: 'media_levelled', kind: 'audio', rights: 'authorized', uri: '/levelled.wav', metadata: { durationSeconds: 307.524 } };
    await mkdir(path.join(directory, 'narration'), { recursive: true });
    await writeFile(path.join(directory, 'narration', 'narration.json'), JSON.stringify({ assembled: { mediaId: original.id } }));
    await new TranscriptStore(directory).saveRaw(original.id, {
      segments: [{ start: 0.1, end: 0.4, text: 'Olá.' }], srt: '', words: [{ start: 0.1, end: 0.4, text: 'Olá.' }],
      key: { sha256: original.sha256, model: 'whisper-large-v3' },
    });
    const operations = new ProductionOperations({ resolveMediaPath: async item => `/resolved${item.uri}` });
    const inputs = await operations.motionInputs(directory, { motion: { voz: { mediaId: levelled.id } }, media: [original, levelled] });
    expect(inputs).toMatchObject({ narration: '/resolved/levelled.wav', narrationSeconds: 307.524, words: [{ start: 0.1, end: 0.4, text: 'Olá.' }], voiceMediaId: levelled.id });
  } finally { await rm(directory, { recursive: true, force: true }); }
});
