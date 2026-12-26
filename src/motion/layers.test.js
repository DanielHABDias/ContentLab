import { expect, test } from 'vitest';
import { motionBeatSchema, motionPlanSchema } from '../core/contracts.js';
import { MOTION_KIT } from './kit-catalog.js';
import { queryLayers } from './layers.js';

const props = MOTION_KIT.cenas.livre.exemplo;
const beat = { id: 'b1', scene: 'livre', at: 0, duration: 4, props };

test('plano misto reabre no contrato v1 sem trocar a cena antiga', () => {
  const legacy = { ...beat, id: 'b2', at: 4, scene: 'titulo', props: { palavras: ['A'] } };
  const plan = motionPlanSchema.parse({ schema: 'contentlab-motion-v1', beats: [beat, legacy] });
  expect(plan.beats[0].props).toEqual(props);
  expect(plan.beats[1].props).toEqual(legacy.props);
  expect(motionPlanSchema.parse(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
});

test('não aceita código, caminho, intervalos invertidos ou camadas sem limite', () => {
  const check = camadas => motionBeatSchema.safeParse({ ...beat, props: { ...props, camadas } }).success;
  const shape = props.camadas[0];
  const image = { tipo: 'midia', midia: 'media:img_123', x: 50, y: 50, largura: 50, altura: 50 };
  expect(check([image])).toBe(true);
  for (const invalid of [[], Array(25).fill(shape), [{ ...shape, html: '<script>' }],
    [{ ...image, midia: '../foto' }], [{ ...shape, de: 0.6, ate: 0.5 }], [{ ...shape, largura: 0 }]]) {
    expect(check(invalid)).toBe(false);
  }
});

test('consulta limitada e paginada sem exemplos globais', () => {
  const first = queryLayers({ limit: 2 });
  expect(first.nextOffset).toBe(2);
  expect(first.items[0]).not.toHaveProperty('schema');
  const last = queryLayers({ offset: first.nextOffset });
  expect(last.nextOffset).toBeNull();
  expect(last.items.map(item => item.tipo)).toEqual(['midia']);
});
