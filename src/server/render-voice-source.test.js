import { expect, test } from 'vitest';
import { resolveRenderVoiceSource } from './render-voice-source.js';

const narration = { id: 'media_narration', kind: 'audio', rights: 'owned', metadata: { durationSeconds: 307.524 } };
const derived = { id: 'media_levelled', kind: 'audio', rights: 'owned', metadata: { durationSeconds: 307.524 } };
const resolve = (changes = {}) => resolveRenderVoiceSource({ plan: { voz: { mediaId: 'media_levelled' } }, media: [narration, derived], narration, ...changes });

test('usa áudio alternativo apenas como fonte do render e mantém caminho normal sem override', () => {
  expect(resolve()).toEqual({ source: derived, voiceMediaId: 'media_levelled' });
  expect(resolveRenderVoiceSource({ plan: {}, media: [narration], narration })).toEqual({ source: narration, voiceMediaId: null });
});

test('aceita diferença máxima de um frame a 30 fps e rejeita duração maior', () => {
  expect(resolve({ media: [narration, { ...derived, metadata: { durationSeconds: narration.metadata.durationSeconds + 1 / 30 } }] })).toMatchObject({ voiceMediaId: 'media_levelled' });
  expect(() => resolve({ media: [narration, { ...derived, metadata: { durationSeconds: narration.metadata.durationSeconds + 0.04 } }] })).toThrow(/mais de 1 frame/);
});

test('rejeita mídia ausente, não áudio, direitos pendentes e duração desconhecida', () => {
  expect(() => resolve({ media: [narration] })).toThrow(/não encontrado/);
  expect(() => resolve({ media: [narration, { ...derived, kind: 'video' }] })).toThrow(/precisa ser áudio/);
  expect(() => resolve({ media: [narration, { ...derived, rights: 'pending' }] })).toThrow(/Confirme os direitos/);
  expect(() => resolve({ media: [narration, { ...derived, metadata: { durationSeconds: null } }] })).toThrow(/duração conhecida/);
});
