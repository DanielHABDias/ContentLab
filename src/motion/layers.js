import { MOTION_KIT } from './kit-catalog.js';
import { z } from 'zod';

const percent = z.number().min(0).max(100);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const box = {
  x: percent, y: percent,
  largura: percent.positive(), altura: percent.positive(),
  efeito: z.enum(['cinza', 'sombra', 'desfoque', 'contraste']).optional(),
  opacidade: z.number().min(0).max(1).optional(),
  de: z.number().min(0).lt(1).optional(),
  ate: z.number().positive().max(1).optional(),
  entrada: z.enum(['subir', 'aparecer', 'ampliar']).optional(),
  destino: z.strictObject({
    x: percent, y: percent,
    escala: z.number().min(0.1).max(4).optional(),
    giro: z.number().min(-360).max(360).optional(),
    curva: z.enum(['linear', 'suave']).optional(),
  }).optional(),
  saida: z.enum(['sumir', 'encolher']).optional(),
  giro: z.number().min(-360).max(360).optional(),
};
const blocks = [
  ['texto', 'Título, legenda ou rótulo', { texto: z.string().trim().min(1).max(240), cor: color, tamanho: z.number().min(1).max(30), alinhamento: z.enum(['left', 'center', 'right']).optional(), peso: z.enum(['normal', 'bold']).optional() }],
  ['forma', 'Fundo, card ou faixa', { cor: color, raio: percent.optional() }],
  ['midia', 'Imagem ou vídeo do projeto', { midia: z.string().regex(/^media:[a-z][a-z0-9_-]{2,63}$/), ajuste: z.enum(['cover', 'contain']).optional() }],
  ['textura', 'Fundo animado ou textura do kit', { estilo: z.enum(MOTION_KIT.fundos), tom: color.optional() }],
  ['legenda', 'Captions temporizadas por trecho', {
    cor: color, tamanho: z.number().min(1).max(20), caixa: color.optional(),
    falas: z.array(z.strictObject({ inicio: z.number().min(0).max(120), fim: z.number().positive().max(120),
      texto: z.string().trim().min(1).max(180) })).min(1).max(40),
  }],
].map(([tipo, uso, fields]) => ({
  tipo, uso, schema: z.strictObject({ tipo: z.literal(tipo), ...box, ...fields }),
}));

const layer = z.discriminatedUnion('tipo', blocks.map(block => block.schema))
  .refine(item => (item.de ?? 0) < (item.ate ?? 1), 'de deve ser menor que ate')
  .refine(item => item.tipo !== 'legenda' || item.falas.every((cue, i, cues) =>
    cue.inicio < cue.fim && (!i || cue.inicio >= cues[i - 1].fim)), 'Falas fora de ordem ou sobrepostas');

export const layersSchema = z.strictObject({
  fundo: color,
  codigo: z.string().trim().min(1).max(2000).optional(),
  camadas: z.array(layer).max(24),
}).refine(props => props.codigo || props.camadas.length, 'Informe codigo ou camadas');

export function queryLayers({ busca = '', offset = 0, limit = 3, detalhes = false } = {}) {
  const topics = [
    { tipo: 'transicao', uso: 'No beat: transicao = corte, fluida, empurrar, glitch, pixel ou janela. duracaoTransicao em segundos (0.15–3).' },
    { tipo: 'efeito', uso: 'Na camada: efeito = cinza, sombra, desfoque ou contraste.' },
    { tipo: 'animacao', uso: 'Na camada: de, ate, entrada, destino e saida. Consulte o schema do tipo.' },
    { tipo: 'codigo', uso: 'JSX/TSX Remotion restrito em props.codigo. Use camadas: [] ou Camada por índice.',
      ...(detalhes ? { exemplo: 'export default function Scene(){ const f = useCurrentFrame(); return <AbsoluteFill><div style={{left:f,position:"absolute"}}>Olá</div></AbsoluteFill> }' } : {}) },
  ];
  const matches = [...blocks, ...topics].filter(({ tipo, uso }) =>
    (tipo + ' ' + uso).toLowerCase().includes(busca.trim().toLowerCase()));
  const items = matches.slice(offset, offset + limit).map(({ tipo, uso, schema }) =>
    detalhes && schema ? { tipo, uso, schema: z.toJSONSchema(schema) } : topics.find(item => item.tipo === tipo) ?? { tipo, uso });
  return {
    scene: 'livre', items,
    props: 'fundo #RRGGBB e camadas (0 com codigo ou 1–24, atrás para frente). Centro x/y, largura e altura em %. Tamanho em % do lado menor. 0 ≤ de < ate ≤ 1 do beat.',
    nextOffset: offset + items.length < matches.length ? offset + items.length : null,
  };
}

/** Substitui só um bloco no plano já lido, sem reconstruir música, extras ou outros beats. */
export function editLayer(plan, { beatId, index, action, layer, to }) {
  const beat = plan?.beats.find(item => item.id === beatId);
  const invalid = message => { throw Object.assign(new Error(message), { code: 'MOTION_INVALID' }); };
  if (beat?.scene !== 'livre') invalid('Escolha um beat livre existente.');
  if (beat.props.codigo && action !== 'replace') invalid('Reordene índices e código juntos com motion_plan_set.');
  const camadas = [...beat.props.camadas];
  const valid = i => Number.isInteger(i) && i >= 0 && i < camadas.length;
  if (!valid(index) && !(action === 'insert' && index === camadas.length)) invalid('Índice de camada inválido.');
  if (action === 'insert') camadas.splice(index, 0, layer);
  else if (action === 'replace') camadas[index] = layer;
  else if (action === 'remove') camadas.splice(index, 1);
  else if (action === 'move' && valid(to)) camadas.splice(to, 0, camadas.splice(index, 1)[0]);
  else invalid('Ação ou destino inválido.');
  const props = { ...beat.props, camadas };
  const result = layersSchema.safeParse(props);
  if (!result.success) invalid(result.error.issues[0].message);
  return { ...plan, source: 'agent', beats: plan.beats.map(item => item === beat ? { ...beat, props } : item) };
}
