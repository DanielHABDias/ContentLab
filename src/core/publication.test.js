import { expect, test } from 'vitest';
import { parseOperation } from './contracts.js';
import { localToday, publicationAt, publicationParts, publicationState } from './publication.js';

test('agendado = marcado com data depois de hoje; vira publicado quando o dia chega, sem gravar nada', () => {
  const publication = { published: true, publishedAt: '2026-12-15', url: null };
  expect(publicationState(publication, '2026-12-09')).toBe('scheduled');
  expect(publicationState(publication, '2026-12-14')).toBe('scheduled');
  expect(publicationState(publication, '2026-12-15')).toBe('published');
  expect(publicationState(publication, '2026-12-16')).toBe('published');
  expect(publication).toEqual({ published: true, publishedAt: '2026-12-15', url: null });
});

test('sem marcação é em produção; sem data conta como publicado', () => {
  expect(publicationState({ published: false, publishedAt: '2030-01-01' }, '2026-12-09')).toBe('none');
  expect(publicationState(undefined, '2026-12-09')).toBe('none');
  expect(publicationState({ published: true, publishedAt: null }, '2026-12-09')).toBe('published');
});

test('usa a data local, não UTC', () => {
  expect(localToday(new Date(2026, 11, 9, 23, 30))).toBe('2026-12-09');
});

test('o contrato aceita publishedAt futuro', () => {
  const operation = parseOperation({ schema: 'contentlab-operation-v1', operationId: 'op_futuro', projectId: 'demo_projeto', baseRevision: 1, dryRun: false, actions: [{ type: 'publication.set', published: true, publishedAt: '2099-01-31' }] });
  expect(operation.actions[0].publishedAt).toBe('2099-01-31');
});

test('horário de Brasília é preservado e o agendamento do mesmo dia espera a hora', () => {
  const publishedAt = publicationAt('2026-12-11', '19:00');
  expect(publishedAt).toBe('2026-12-11T19:00:00-03:00');
  expect(publicationParts('2026-12-11T22:00:00Z')).toEqual({date:'2026-12-11',time:'19:00'});
  expect(publicationState({published:true,publishedAt}, undefined, new Date('2026-12-11T21:59:59Z'))).toBe('scheduled');
  expect(publicationState({published:true,publishedAt}, undefined, new Date('2026-12-11T22:00:00Z'))).toBe('published');
  expect(() => publicationAt('2026-02-31','19:00')).toThrow(/data/);
});
