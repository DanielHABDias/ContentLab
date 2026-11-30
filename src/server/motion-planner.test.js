import { expect, test } from 'vitest';
import { alignWindows, planMotion } from './motion-planner.js';

const words = (text, start = 0, step = 0.5) => text.split(' ').map((word, i) => ({ text: word, start: start + i * step, end: start + i * step + 0.4 }));

test('alinha o início de cada trecho do roteiro pelas palavras reais da narração', () => {
  const said = [...words('Imagina você ser um deus.', 0), ...words('Mas eu vou ser justo, o começo é apelão.', 20), ...words('O nome do dragão é Grendel.', 50)];
  const windows = [
    { scene: { id: 'a', text: 'Imagina você ser um deus.' }, start: 0, length: 10 },
    { scene: { id: 'b', text: 'Mas eu vou ser justo, o começo é apelão.' }, start: 10, length: 15 },
    { scene: { id: 'c', text: 'O nome do dragão é Grendel.' }, start: 25, length: 30 },
  ];
  const aligned = alignWindows(windows, said);
  expect(aligned.map(window => window.start)).toEqual([0, 20, 50]);
  expect(aligned[1].length).toBe(30);
});

test('sem achar as palavras, mantém a estimativa', () => {
  const windows = [{ scene: { id: 'a', text: 'Um dois três' }, start: 0, length: 5 }, { scene: { id: 'b', text: 'Quatro cinco seis' }, start: 5, length: 5 }];
  expect(alignWindows(windows, words('nada a ver aqui', 0)).map(window => window.start)).toEqual([0, 5]);
});

test('tolera uma palavra diferente no começo do trecho', () => {
  const said = [...words('Primeiro trecho aqui.', 0), ...words('Ninguém está dizendo que ele é fraco.', 30)];
  const windows = [{ scene: { id: 'a', text: 'Primeiro trecho aqui.' }, start: 0, length: 10 }, { scene: { id: 'b', text: 'Ninguém tá dizendo que ele é fraco.' }, start: 10, length: 10 }];
  expect(alignWindows(windows, said)[1].start).toBe(30);
});

 test('evidência citada pode sustentar leitura sem zoom, flash ou som de corte', () => {
  const plan = planMotion({ windows: [
    { scene: { id: 'hook-1', text: 'Uma pergunta.' }, start: 0, length: 2 },
    { scene: { id: 'development-1', text: 'O escudo permanece visível durante a explicação.' }, start: 2, length: 7 },
  ], media: [{ id: 'escudo', name: 'escudo.png', kind: 'image' }] });
  expect(plan.beats[1]).toMatchObject({ at: 2, duration: 7, scene: 'evidencia', props: { midia: 'media:escudo', movimento: 'fixo' }, sfx: [], flash: false });
});

test('sem citação, a última mídia sustenta no máximo 3 beats e depois o rodízio assume', () => {
  const sentences = Array.from({ length: 8 }, (_, i) => ({ scene: { id: `development-${i}`, text: `Nada de importante aqui ${'x'.repeat(i + 1)}.` }, start: i * 3 + 3, length: 3 }));
  const plan = planMotion({ windows: [{ scene: { id: 'hook-1', text: 'Uma pergunta.' }, start: 0, length: 3 }, ...sentences], media: ['a', 'b', 'c'].map(key => ({ id: key, name: `foto-${key}.jpg`, kind: 'image' })) });
  const used = plan.beats.filter(beat => beat.scene === 'evidencia').map(beat => beat.props.midia);
  expect(new Set(used).size).toBeGreaterThan(1);
  let run = 1; for (let i = 1; i < used.length; i += 1) { run = used[i] === used[i - 1] ? run + 1 : 1; expect(run).toBeLessThanOrEqual(3); }
});
