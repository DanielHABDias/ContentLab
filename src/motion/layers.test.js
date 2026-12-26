import { expect, test } from 'vitest';
import { motionBeatSchema, motionPlanSchema } from '../core/contracts.js';
import { MOTION_KIT } from './kit-catalog.js';
import { layerPose } from './kit/layer-pose.js';
import { editLayer, queryLayers } from './layers.js';

const props = MOTION_KIT.cenas.livre.exemplo;
const beat = { id: 'b1', scene: 'livre', at: 0, duration: 4, props };

test('plano misto reabre no contrato v1 sem trocar a cena antiga', () => {
  const legacy = { ...beat, id: 'b2', at: 4, scene: 'titulo', props: { palavras: ['A'] } };
  const plan = motionPlanSchema.parse({ schema: 'contentlab-motion-v1', beats: [beat, legacy] });
  expect(plan.beats[0].props).toEqual(props);
  expect(plan.beats[1].props).toEqual(legacy.props);
  expect(motionPlanSchema.parse(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
});

test('não aceita HTML, caminho, intervalos invertidos ou camadas sem limite', () => {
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
  const middle = queryLayers({ offset: first.nextOffset });
  expect(middle.items.map(item => item.tipo)).toEqual(['midia', 'textura', 'legenda']);
  const effects = queryLayers({ offset: middle.nextOffset });
  expect(effects.items.map(item => item.tipo)).toEqual(['transicao', 'efeito', 'animacao']);
  const last = queryLayers({ offset: effects.nextOffset, detalhes: true });
  expect(last.nextOffset).toBeNull();
  expect(last.items.map(item => item.tipo)).toEqual(['codigo']);
  expect(last.items[0].exemplo).toContain('useCurrentFrame');
});

test('curva e saída são determinísticas em qualquer posição de leitura', () => {
  const item = { x: 0, y: 10, destino: { x: 80, y: 50, giro: 30, escala: 2 }, saida: 'sumir' };
  const pose = f => layerPose(item, f, 31, 30);
  expect(pose(30)).toMatchObject({ x: 80, y: 50, giro: 30, escala: 2, visibility: 0 });
  expect(pose(0)).toMatchObject({ x: 0, y: 10, giro: 0, escala: 1, visibility: 1 });
  expect(pose(15)).toMatchObject({ x: 40, y: 30, giro: 15 });
});

test('move, insere e remove sem mutar a entrada ou apagar a última camada', () => {
  const plan = { beats: [beat] };
  const edit = (action, index, extra = {}) => editLayer(plan, { action, index, beatId: beat.id, ...extra }).beats[0].props.camadas;
  expect(edit('move', 0, { to: 1 })[0].tipo).toBe('texto');
  expect(edit('insert', 2, { layer: props.camadas[0] })).toHaveLength(3);
  expect(edit('remove', 1)).toHaveLength(1);
  expect(() => edit('move', 0, { to: 7 })).toThrow();
  const single = editLayer(plan, { action: 'remove', index: 1, beatId: beat.id });
  expect(() => editLayer(single, { action: 'remove', index: 0, beatId: beat.id })).toThrow();
  expect(props.camadas[0].tipo).toBe('forma');
});

test('texturas reutilizam o inventário do kit e rejeitam recursos externos', () => {
  const item = { tipo: 'textura', x: 50, y: 50, altura: 100, largura: 100, opacidade: 0.3 };
  const check = estilo => motionBeatSchema.safeParse({ ...beat, props: {
    ...props, camadas: [{ ...item, estilo }],
  } }).success;
  expect(MOTION_KIT.fundos.every(check)).toBe(true);
  expect(check('https://example.invalid/fundo.png')).toBe(false);
});
