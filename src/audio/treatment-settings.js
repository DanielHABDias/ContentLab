export const PAUSE_STYLES = {
  short: { seconds: .07, label: 'Mais curto', before: .012, after: .028, edge: .08, detectorPadMs: 10 },
  natural: { seconds: .30, label: 'Natural', before: .08, after: .14, edge: .2, detectorPadMs: 30 },
  calm: { seconds: .7, label: 'Mais calmo', before: .08, after: .14, edge: .2, detectorPadMs: 30 },
  original: { seconds: null, label: 'Sem cortes' },
};
const LEGACY_PAUSE_SECONDS = { short:.25, natural:.4, calm:.7 };
export const DEFAULT_TREATMENT = { pauseStyle: 'natural', volumePercent: 100 };

/** Read old manifests; new writes contain only rhythm and overall volume. */
export function normalizeTreatment(input = {}) {
  let pauseStyle = input.pauseStyle;
  if (!pauseStyle) {
    if (input.trimPauses === false || input.trimSilence === false) pauseStyle = 'original';
    else if (input.maxPauseSeconds !== undefined) {
      const seconds = Number(input.maxPauseSeconds);
      if (!(seconds >= .15 && seconds <= 2)) throw Error('Pausa máxima deve ficar entre 0,15 e 2 s');
      pauseStyle = ['short','natural','calm'].sort((a,b)=>Math.abs(LEGACY_PAUSE_SECONDS[a]-seconds)-Math.abs(LEGACY_PAUSE_SECONDS[b]-seconds))[0];
    } else pauseStyle = 'natural';
  }
  if (!Object.hasOwn(PAUSE_STYLES, pauseStyle)) throw Error('Escolha um ritmo de cortes válido.');
  const volumePercent = Number(input.volumePercent ?? 100);
  if (!(volumePercent >= 10 && volumePercent <= 200)) throw Error('Volume deve ficar entre 10% e 200%.');
  return { pauseStyle, volumePercent };
}
