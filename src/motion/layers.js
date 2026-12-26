import { z } from 'zod';

const percent = z.number().min(0).max(100);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const box = {
  x: percent, y: percent,
  largura: percent.positive(), altura: percent.positive(),
  de: z.number().min(0).lt(1).optional(),
  ate: z.number().positive().max(1).optional(),
  entrada: z.enum(['subir', 'aparecer', 'ampliar']).optional(),
  giro: z.number().min(-360).max(360).optional(),
};
const blocks = [
  ['texto', 'Título, legenda ou rótulo', { texto: z.string().trim().min(1).max(240), cor: color, tamanho: z.number().min(1).max(30) }],
  ['forma', 'Fundo, card ou faixa', { cor: color, raio: percent.optional() }],
  ['midia', 'Imagem ou vídeo do projeto', { midia: z.string().regex(/^media:[a-z][a-z0-9_-]{2,63}$/), ajuste: z.enum(['cover', 'contain']).optional() }],
].map(([tipo, uso, fields]) => ({
  tipo, uso, schema: z.strictObject({ tipo: z.literal(tipo), ...box, ...fields }),
}));

const layer = z.discriminatedUnion('tipo', blocks.map(block => block.schema))
  .refine(item => (item.de ?? 0) < (item.ate ?? 1), 'de deve ser menor que ate');

export const layersSchema = z.strictObject({
  fundo: color,
  camadas: z.array(layer).min(1).max(24),
});

export function queryLayers({ busca = '', offset = 0, limit = 3, detalhes = false } = {}) {
  const matches = blocks.filter(({ tipo, uso }) =>
    (tipo + ' ' + uso).toLowerCase().includes(busca.trim().toLowerCase()));
  const items = matches.slice(offset, offset + limit).map(({ tipo, uso, schema }) =>
    detalhes ? { tipo, uso, schema: z.toJSONSchema(schema) } : { tipo, uso });
  return {
    scene: 'livre', items,
    props: 'fundo #RRGGBB e camadas (1–24, atrás para frente). Centro x/y, largura e altura em %. Tamanho em % do lado menor. 0 ≤ de < ate ≤ 1 do beat.',
    nextOffset: offset + items.length < matches.length ? offset + items.length : null,
  };
}
