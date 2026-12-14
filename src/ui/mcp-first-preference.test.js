import assert from 'node:assert/strict';
import { test } from 'vitest';
import { MCP_FIRST_PREFERENCE_KEY, readMcpFirstPreference, writeMcpFirstPreference, timelinePresentation } from './mcp-first-preference.js';

function memoryStorage(initial = []) {
  const values = new Map(initial);
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test('preferência ausente, desativada ou inválida mantém a apresentação original', () => {
  for (const value of [null, '0', 'true', 'invalid']) {
    const storage = memoryStorage(value === null ? [] : [[MCP_FIRST_PREFERENCE_KEY, value]]);
    assert.equal(readMcpFirstPreference(storage), false);
  }
});

test('preferência local persiste e pode ser desativada sem alterar outras chaves', () => {
  const storage = memoryStorage([['contentlab:project-filter', 'production']]);
  writeMcpFirstPreference(true, storage);
  assert.equal(readMcpFirstPreference(storage), true);
  writeMcpFirstPreference(false, storage);
  assert.equal(readMcpFirstPreference(storage), false);
  assert.equal(storage.getItem('contentlab:project-filter'), 'production');
});

test('armazenamento indisponível não impede abrir ou alterar a apresentação na sessão', () => {
  const storage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(readMcpFirstPreference(storage), false);
  assert.doesNotThrow(() => writeMcpFirstPreference(true, storage));
});

test('apenas motion com beats e preferência ativa move o acesso da timeline', () => {
  for (const mode of ['review', 'autonomous']) {
    const project = { mode, motion: { beats: [{ id: 'a' }] } };
    const before = structuredClone(project);
    assert.deepEqual(timelinePresentation(project, false), { hasMotion: true, advancedTimeline: false });
    assert.deepEqual(timelinePresentation(project, true), { hasMotion: true, advancedTimeline: true });
    assert.deepEqual(project, before);
  }
  for (const motion of [undefined, null, {}, { beats: [] }]) {
    assert.deepEqual(timelinePresentation({ motion }, true), { hasMotion: false, advancedTimeline: false });
  }
});
