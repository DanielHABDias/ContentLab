import { z } from 'zod';

const rights = z.enum(['owned', 'licensed', 'authorized']);
const propType = z.enum(['string', 'text', 'number', 'boolean', 'color', 'json']);
const propDescriptor = z.union([propType, z.strictObject({ type: propType, default: z.unknown().optional(), label: z.string().max(120).optional() })]);
const propsSchema = z.record(z.string(), propDescriptor).refine(value => Object.keys(value).length <= 32 && JSON.stringify(value).length <= 64_000, 'Schema de props grande demais');

export const sceneRegisterShape = {
  label: z.string().trim().min(1).max(80),
  source: z.string().min(1).max(256 * 1024).optional().describe('Código completo da cena React TSX, não apenas um JSX restrito.'),
  path: z.string().optional().describe('Pasta de projeto do Content Lab, exigida se usar sourceFile.'),
  sourceFile: z.string().max(4096).optional().describe('Arquivo .tsx/.jsx dentro desse projeto; o registro faz snapshot imutável. Alternativa a source.'),
  exportName: z.string().regex(/^[A-Za-z_$][\w$]*$/).optional(),
  propsSchema: propsSchema.default({}),
  rights: rights.default('owned').describe('Direitos do código autoral ou autorizado; não declare direitos inexistentes.'),
};
export const sceneRegisterSchema = z.strictObject(sceneRegisterShape).superRefine((value, ctx) => {
  if (Boolean(value.source) === Boolean(value.sourceFile)) ctx.addIssue({ code: 'custom', message: 'Informe source ou sourceFile, não ambos.' });
  if (value.sourceFile && !value.path) ctx.addIssue({ code: 'custom', message: 'Informe path do projeto para sourceFile.' });
});

export const sceneRenderShape = {
  path: z.string(),
  componentId: z.string().regex(/^custom_[a-f0-9]{48}$/),
  props: z.record(z.string(), z.unknown()).default({}).refine(value => JSON.stringify(value).length <= 64_000, 'Props grandes demais'),
  durationSeconds: z.number().positive().max(600),
  scale: z.union([z.literal(0.25), z.literal(0.5), z.literal(1)]).default(1).describe('1: resolução de produção; 0.25/0.5: teste rápido.'),
};
export const sceneRenderSchema = z.strictObject(sceneRenderShape);
