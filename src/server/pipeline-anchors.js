import { z } from 'zod';
import { motionPlanSchema } from '../core/contracts.js';
import { validWordTimings } from '../media/transcript-store.js';

const anchor = z.union([
  z.strictObject({ phrase: z.string().trim().min(1).max(200), occurrence: z.number().int().positive().optional(), edge: z.enum(['start', 'end']).default('start'), offsetSeconds: z.number().min(-30).max(30).default(0) }),
  z.strictObject({ audio: z.enum(['start', 'end']), offsetSeconds: z.number().min(-30).max(30).default(0) }),
]);
const timeMarker = z.strictObject({ $time: anchor, relativeToBeat: z.boolean().default(false), fractionOfBeat: z.boolean().default(false) }).refine(value => !(value.relativeToBeat && value.fractionOfBeat), 'Use tempo relativo OU fração do beat');
const durationMarker = z.strictObject({ $duration: z.strictObject({ from: anchor, to: anchor }) });
const fail = (message, code = 'ANCHOR_REVIEW_REQUIRED') => Object.assign(new Error(message), { code });
export const tokens = text => String(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const round = number => Math.round(number * 1000) / 1000;

function matches(array, phrase) {
  const needle = tokens(phrase);
  if (!needle.length) throw fail('Âncora sem palavras: ' + phrase);
  const positions = [];
  for (let i = 0; i <= array.length - needle.length; i++) {
    if (needle.every((token, j) => token === array[i + j])) positions.push({ first: i, last: i + needle.length - 1 });
  }
  return positions;
}

/** Deliberately literal matching. Never fabricate a timestamp for an omitted,
 * wrongly recognised or ambiguous phrase. Accents/punctuation don't alter it. */
function expectedOccurrence(scriptTokens, spec) {
  const all = matches(scriptTokens, spec.phrase);
  if (!all.length) throw fail('Frase não encontrada no roteiro: ' + spec.phrase, 'ANCHOR_INVALID');
  if (all.length > 1 && spec.occurrence === undefined) throw fail('Frase repetida no roteiro; especifique occurrence: ' + spec.phrase, 'ANCHOR_INVALID');
  const index = (spec.occurrence || 1) - 1;
  if (!all[index]) throw fail('Ocorrência não existe no roteiro: ' + spec.phrase, 'ANCHOR_INVALID');
  return { all, index };
}

function parseMarker(value, check) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (Object.hasOwn(value, '$time')) {
    const marker = timeMarker.parse(value); check(marker.$time);
    return marker;
  }
  if (Object.hasOwn(value, '$duration')) {
    const marker = durationMarker.parse(value); check(marker.$duration.from); check(marker.$duration.to);
    return marker;
  }
  return null;
}

function walkValidate(value, check) {
  if (parseMarker(value, check)) return;
  if (value && typeof value === 'object') Object.values(value).forEach(item => walkValidate(item, check));
}

export function validateAnchorTemplate(plan, authoredScenes, script) {
  const expected = tokens(script);
  if (!expected.length) throw fail('Roteiro sem fala', 'ANCHOR_INVALID');
  if (!Array.isArray(plan.beats) || !plan.beats.length || plan.beats.length > 600)
    throw fail('Informe 1–600 beats', 'ANCHOR_INVALID');
  if (plan.narration === false || plan.pausas?.length || plan.voz?.mediaId)
    throw fail('Plano ancorado exige narração final sem inserção de pausas ou substituição de áudio; use o editor em segundos para esses casos.', 'ANCHOR_INVALID');
  const check = spec => { if ('phrase' in spec) expectedOccurrence(expected, spec); };
  walkValidate(plan, check); walkValidate(authoredScenes, check);
  for (const beat of plan.beats) {
    if (!beat || typeof beat !== 'object' || typeof beat.id !== 'string' || typeof beat.scene !== 'string') throw fail('Cada beat precisa de id e scene', 'ANCHOR_INVALID');
    if (beat.at?.relativeToBeat || beat.at?.fractionOfBeat) throw fail('O início do beat deve ser absoluto', 'ANCHOR_INVALID');
  }
}

/** Resolve markers inside beat props, cues, extras and global music.
 * relativeToBeat is valid only inside a beat, e.g. SFX/layer entry. */
export function resolveAnchorTemplate({ plan, authoredScenes = [], script, words, durationSeconds }) {
  validateAnchorTemplate(plan, authoredScenes, script);
  if (!validWordTimings(words) || !(Number.isFinite(durationSeconds) && durationSeconds > 0))
    throw fail('Áudio ou tempos reais de palavras ausentes');
  const expected = tokens(script);
  const actual = words.flatMap(word => tokens(word.text).map(token => ({ token, start: word.start, end: word.end })));
  const actualTokens = actual.map(word => word.token);
  const duration = Number(durationSeconds);
  const resolve = spec => {
    let seconds;
    if ('audio' in spec) seconds = spec.audio === 'start' ? 0 : duration;
    else {
      const { all, index } = expectedOccurrence(expected, spec);
      const found = matches(actualTokens, spec.phrase);
      if (found.length !== all.length)
        throw fail(`Alinhamento de "${spec.phrase}" exige revisão: ${all.length} ocorrência(s) no roteiro, ${found.length} na transcrição real.`);
      const item = found[index];
      seconds = spec.edge === 'end' ? actual[item.last].end : actual[item.first].start;
      if (seconds > duration + 0.05) throw fail('Palavra fora da duração do áudio: ' + spec.phrase);
      seconds = Math.min(duration, seconds);
    }
    seconds += spec.offsetSeconds;
    if (!Number.isFinite(seconds) || seconds < -0.001 || seconds > 7200) throw fail('Âncora fora dos limites do vídeo');
    return round(Math.max(0, seconds));
  };
  const visit = (value, beatStart, beatDuration) => {
    const marker = parseMarker(value, () => {});
    if (marker && '$time' in marker) {
      if ((marker.relativeToBeat || marker.fractionOfBeat) && beatStart === undefined) throw fail('Âncora relativa só pode ser usada dentro do beat', 'ANCHOR_INVALID');
      if (marker.fractionOfBeat && !(beatDuration > 0)) throw fail('Duração do beat necessária para calcular fração', 'ANCHOR_INVALID');
      const absolute = resolve(marker.$time);
      return marker.fractionOfBeat ? round((absolute - beatStart) / beatDuration) : round(absolute - (marker.relativeToBeat ? beatStart : 0));
    }
    if (marker && '$duration' in marker) {
      const length = round(resolve(marker.$duration.to) - resolve(marker.$duration.from));
      if (!(length > 0)) throw fail('Fim de intervalo não fica depois do início');
      return length;
    }
    if (Array.isArray(value)) return value.map(item => visit(item, beatStart, beatDuration));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visit(item, beatStart, beatDuration)]));
    return value;
  };
  const { beats, ...global } = plan;
  const resolved = { ...visit(global), schema: 'contentlab-motion-v1', source: 'agent', narration: true, beats: beats.map(beat => {
    const { at, duration: beatDuration, ...rest } = beat;
    const start = visit(at);
    if (!Number.isFinite(start)) throw fail('Início inválido no beat ' + beat.id, 'ANCHOR_INVALID');
    const length = visit(beatDuration);
    return { ...visit(rest, start, length), at: start, duration: length };
  }) };
  // Authored scenes may use scene:alias placeholders; validate once aliases
  // become actual media:IDs. Do not silently drop unknown markers.
  const renderedScenes = visit(authoredScenes);
  const available = new Set(renderedScenes.map(scene => scene.alias));
  const preview = replaceSceneAliases(resolved, Object.fromEntries([...available].map(alias => [alias, 'media:pending_' + alias])));
  const parsed = motionPlanSchema.safeParse(preview);
  if (!parsed.success) throw fail('Plano resolvido inválido: ' + parsed.error.issues.slice(0, 4).map(issue => issue.path.join('.') + ': ' + issue.message).join('; '));
  const end = Math.max(...parsed.data.beats.map(beat => beat.at + beat.duration));
  if (end < duration - 0.05) throw fail('Os beats terminam antes da narração; use o fim real do áudio como limite final');
  const gap = parsed.data.beats.findIndex((beat, index, list) => beat.at > (index ? list[index - 1].at + list[index - 1].duration : 0) + 0.05);
  if (gap >= 0) throw fail('Lacuna visual antes do beat ' + parsed.data.beats[gap].id + '; use âncoras contíguas');
  return { plan: resolved, authoredScenes: renderedScenes };
}

export function replaceSceneAliases(value, aliases) {
  if (typeof value === 'string' && /^scene:[a-z0-9_-]+$/i.test(value)) {
    const resolved = aliases[value.slice(6)];
    if (!resolved) throw fail('Cena autoral desconhecida ou ainda não renderizada: ' + value, 'ANCHOR_INVALID');
    return resolved;
  }
  if (Array.isArray(value)) return value.map(item => replaceSceneAliases(item, aliases));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceSceneAliases(item, aliases)]));
  return value;
}

/** Workload estimate only. Never used to position real edits or synthesis. */
export function estimateAuthoredDurations(script, scenes, basisSeconds) {
  const all=tokens(script), scale=basisSeconds/Math.max(1,all.length);
  const approximate=raw=>{const spec=anchor.parse(raw);if('audio' in spec)return (spec.audio==='end'?basisSeconds:0)+spec.offsetSeconds;const {all:found,index}=expectedOccurrence(all,spec);const at=found[index];return (spec.edge==='end'?at.last+1:at.first)*scale+spec.offsetSeconds;};
  return scenes.map(scene=>{if(typeof scene.durationSeconds==='number')return scene.durationSeconds;try{const {from,to}=durationMarker.parse(scene.durationSeconds).$duration;return Math.max(.1,approximate(to)-approximate(from));}catch{return basisSeconds/Math.max(1,scenes.length);}});
}