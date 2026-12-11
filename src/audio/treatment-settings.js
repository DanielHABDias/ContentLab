export const PAUSE_STYLES = { short: { seconds: .25, label: 'Mais curto' }, natural: { seconds: .4, label: 'Natural' }, calm: { seconds: .7, label: 'Mais calmo' }, original: { seconds: null, label: 'Sem cortes' } };
export const DEFAULT_TREATMENT = { pauseStyle: 'natural', volumePercent: 100 };

/** Read old manifests; new writes contain only rhythm and overall volume. */
export function normalizeTreatment(input = {}) {
  let pauseStyle = input.pauseStyle;
  if (!pauseStyle) {
    if (input.trimPauses === false || input.trimSilence === false) pauseStyle = 'original';
    else if (input.maxPauseSeconds !== undefined) {
      const seconds = Number(input.maxPauseSeconds);
      if (!(seconds >= .15 && seconds <= 2)) throw Error('Pausa máxima deve ficar entre 0,15 e 2 s');
      pauseStyle = ['short','natural','calm'].sort((a,b)=>Math.abs(PAUSE_STYLES[a].seconds-seconds)-Math.abs(PAUSE_STYLES[b].seconds-seconds))[0];
    } else pauseStyle = 'natural';
  }
  if (!Object.hasOwn(PAUSE_STYLES, pauseStyle)) throw Error('Escolha um ritmo de cortes válido.');
  const volumePercent = Number(input.volumePercent ?? 100);
  if (!(volumePercent >= 10 && volumePercent <= 200)) throw Error('Volume deve ficar entre 10% e 200%.');
  return { pauseStyle, volumePercent };
}
