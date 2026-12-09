import { z } from 'zod';
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const box = z.object({ x: z.number().min(-1280).max(1280), y: z.number().min(-720).max(720), width: z.number().positive().max(2560), height: z.number().positive().max(2160) });
const num = (min, max) => z.number().min(min).max(max).optional();
const hqBox = z.object({ x: z.number().min(0).max(1280), y: z.number().min(0).max(720), width: z.number().min(80).max(1280), size: z.number().min(20).max(200), rotate: z.number().min(-12).max(12) });
export const CINEMA_GRADE = { contrast: 1.06, saturation: 1.05, brightness: 1, curve: .35, warmth: .25, teal: .3, sharpen: .25, vignette: .35 };
export const HQ_DEFAULTS = { statement: { x: 40, y: 420, width: 560, size: 80, rotate: -2 }, question: { x: 70, y: 600, width: 380, size: 46, rotate: 1.5 } };
/** Reserva a faixa do retrato esquerdo sem sobrescrever posições explícitas das caixas. */
export function hqBoxesWithCharacter(boxes, corner, enabled) {
  if (!enabled || corner !== 'esquerda') return boxes;
  return { ...boxes, statement: { x: 380, size: 60, ...boxes?.statement }, question: { x: 380, ...boxes?.question } };
}
export const thumbnailVariantSchema = z.object({
  label: z.enum(['A', 'B']), title: z.string().optional(), text: z.string().max(100).optional(), question: z.string().max(60).optional(),
  grade: z.object({ preset: z.enum(['nenhum', 'cinema']).optional(), contrast: num(.5, 2), saturation: num(0, 2), brightness: num(.5, 1.5), curve: num(0, 1), warmth: num(0, 1), teal: num(0, 1), sharpen: num(0, 1), vignette: num(0, 1) }).optional(),
  renderedMediaId: z.string().optional(),
  hqBoxes: z.object({ statement: hqBox.optional(), question: hqBox.optional(), dots: num(0, 1) }).optional(),
  mediaId: z.string().optional(), mediaIdB: z.string().optional(),
  humor: z.enum(['bravo', 'feliz', 'surpreso', 'tedio', 'confuso', 'piscada', 'determinado', 'triste']).optional(),
  side: z.enum(['esquerda', 'direita']).optional(), tone: z.enum(['amarelo', 'vermelho', 'azul', 'branco', 'verde']).optional(),
  badge: z.string().max(18).optional(), layout: z.enum(['lado', 'centro', 'palavra', 'hq', 'cenografico']).optional(),
  scenicType: z.object({ font: z.enum(['teko', 'bebas-neue', 'saira']).optional(), splitAt: z.number().int().min(0).max(20).optional(), gap: num(0, .3), weight: z.union([z.literal(400), z.literal(500), z.literal(600), z.literal(700)]).optional(), height: num(.5, .8), bottom: num(.7, .9), compactAccents: z.boolean().optional(), omitAccents: z.boolean().optional(), colorUntil: num(.3, .75), glow: num(0, 1), shadow: z.boolean().optional() }).optional(),
  outline: z.enum(['branco', 'cor']).optional(), texture: z.enum(['tv', 'halftone', 'nenhuma']).optional(),
  backgroundMediaId: z.string().optional(), textY: z.number().min(.15).max(.85).optional(), textX: z.number().min(.15).max(.85).optional(),
  focus: z.string().max(20).optional(), pose: z.string().max(40).optional(), zoom: z.number().min(.5).max(3).optional(),
  background: z.enum(['preto', 'branco', 'cena', 'quadrinhos']).optional(), frameSeconds: z.number().nonnegative().optional(),
  backgroundEffects: z.object({ blur: z.number().min(0).max(40).optional(), brightness: z.number().min(0).max(2).optional(), saturation: z.number().min(0).max(2).optional(), vignette: z.number().min(0).max(1).optional() }).optional(),
  baseNeon: z.object({ color: hex.optional(), intensity: z.number().min(0).max(1).optional(), height: z.number().min(.02).max(.25).optional(), curve: z.number().min(0).max(1).optional() }).optional(),
  halftone: z.object({ spacing: z.number().min(3).max(50).optional(), radius: z.number().min(.05).max(.45).optional(), opacity: z.number().min(0).max(1).optional(), color: hex.optional(), full: z.boolean().optional() }).optional(),
  border: z.object({ width: z.number().min(0).max(30), radius: z.number().min(0).max(120).optional(), colors: z.array(hex).min(1).max(6), angle: z.number().min(0).max(360).optional(), stops: z.array(z.number().min(0).max(100)).min(1).max(6).optional() }).refine(v => !v.stops || (v.stops.length === v.colors.length && v.stops.every((s,i) => i === 0 || s >= v.stops[i-1])), 'As posições do gradiente devem corresponder às cores, em ordem crescente.').optional(),
  subject: box.optional(),
  subjectLighting: z.object({ exposure: num(.8, 1.3), key: num(0, 1), fill: num(0, 1), rim: num(0, 1), softness: num(0, 1) }).optional(),
  characterCorner: z.enum(['esquerda', 'direita']).optional(),
  characterPlacement: z.object({ x: z.number().min(-1).max(1.5), y: z.number().min(-1).max(1.5), height: z.number().min(.1).max(2) }).optional(),
  textStyle: z.object({ size: z.number().min(20).max(500).optional(), letterSpacing: z.number().min(-10).max(30).optional() }).optional(),
  solidText: z.boolean().optional(),
  foregroundImage: box.extend({ mediaId: z.string().min(1), round: z.boolean().optional(), zoom: z.number().min(1).max(3).optional() }).optional(),
  foregroundText: z.object({ text: z.string().min(1).max(60), x: z.number().min(0).max(1280), y: z.number().min(0).max(720), width: z.number().positive().max(1280), size: z.number().min(20).max(300), letterSpacing: z.number().min(-10).max(30).optional(), stretch: z.number().min(.5).max(2).optional(), tone: z.enum(['amarelo', 'vermelho', 'azul', 'branco', 'verde']).optional() }).optional(),
});

/** A API e o MCP usam o mesmo contrato; as medidas de estilo são relativas a1280×720. */
export function thumbnailProps(v) {
  return { label: v.label, texto: String(v.text || v.title || '').toUpperCase().replace(/\s*\/\s*/g, '\n'), midia: v.mediaId ? `media:${v.mediaId}` : undefined, midiaB: v.mediaIdB ? `media:${v.mediaIdB}` : undefined,
    humor: v.humor, lado: v.side, tom: v.tone, selo: v.badge, fundo: v.background, layout: v.layout, foco: v.focus, pose: v.pose, zoom: v.zoom, textura: v.texture, midiaFundo: v.backgroundMediaId ? `media:${v.backgroundMediaId}` : undefined, alturaTexto: v.textY, textoX: v.textX, pergunta: v.question, grade: v.grade, hqBoxes: v.hqBoxes, contorno: v.outline,
    scenicType: v.scenicType, subjectLighting: v.subjectLighting, backgroundEffects: v.backgroundEffects, baseNeon: v.baseNeon, halftone: v.halftone, border: v.border, subject: v.subject, characterCorner: v.characterCorner, characterPlacement: v.characterPlacement, textStyle: v.textStyle, solidText: v.solidText, foregroundText: v.foregroundText, foregroundImage: v.foregroundImage ? { ...v.foregroundImage, mediaId: `media:${v.foregroundImage.mediaId}` } : undefined };
}
