import type { Beat } from './passagens';
import { PRESETS, type Extra } from './overlays';

type Fonte = Extract<Extra, { tipo: 'caixinha' }>;
export type FonteContinua = {
  id: string;
  from: number;
  len: number;
  extra: Fonte;
};

const chaveFonte = (extra: Fonte) => JSON.stringify({
  preset: extra.preset || 'inscricao',
  texto: extra.texto || PRESETS[extra.preset || 'inscricao']?.text || '',
  canto: extra.canto || '',
  cobrirBorda: Boolean(extra.cobrirBorda),
});

/**
 * Agrupa apenas fontes iguais em intervalos contíguos de beats adjacentes separados por corte seco.
 * `at` e `duracao` continuam relativos ao beat e nenhuma fonte ultrapassa o fim do beat.
 */
export const agruparFontesContinuas = (beats: Beat[], fps: number): FonteContinua[] => {
  const fontes: Array<FonteContinua & { beatIndex: number; key: string }> = [];
  beats.forEach((beat, beatIndex) => {
    const beatFrom = Math.max(0, Math.round(beat.at * fps));
    const beatEnd = beatFrom + Math.max(1, Math.round(beat.duration * fps));
    for (const extra of beat.extras || []) {
      if (extra.tipo !== 'caixinha' || extra.preset !== 'fonte') continue;
      const from = beatFrom + Math.max(0, Math.round((extra.at || 0) * fps));
      const available = beatEnd - from;
      if (available <= 0) continue;
      const requested = Math.round((extra.duracao ?? 3.5) * fps);
      const len = Math.min(Math.max(1, requested), available);
      const key = chaveFonte(extra);
      const prior = fontes.at(-1);
      const canJoin = prior && prior.key === key &&
        beatIndex === prior.beatIndex + 1 && beat.transicao === 'corte' &&
        Math.abs(prior.from + prior.len - from) <= 1;
      if (canJoin) { prior.len = from + len - prior.from; prior.beatIndex = beatIndex; }
      else fontes.push({ id: beat.id, from, len, extra, beatIndex, key });
    }
  });
  return fontes.map(({ id, from, len, extra }) => ({ id, from, len, extra }));
};

/** Keeps the normal per-beat overlay path for every extra except the extracted source cards. */
export const extrasSemFontes = (extras: Extra[] | undefined): Extra[] | undefined => {
  if (!extras) return extras;
  const remaining = extras.filter(extra => extra.tipo !== 'caixinha' || extra.preset !== 'fonte');
  return remaining.length ? remaining : undefined;
};
