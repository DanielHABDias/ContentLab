/** Scene preview ranges use exactly the same global frame origin as KitMotion Sequence. */
export function sceneFrameRange(beat, fps, totalFrames) {
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isInteger(totalFrames) || totalFrames < 1) throw new Error('Timeline inválida');
  const from = Math.round(beat.at * fps);
  const to = Math.min(totalFrames - 1, from + Math.max(1, Math.round(beat.duration * fps)) - 1);
  if (!Number.isInteger(from) || from < 0 || from > to) throw new Error('Cena fora da composição');
  return [from, to];
}

export const scenePreviewName = (revision, id, runId) => {
  if (!Number.isSafeInteger(revision) || revision < 0 || !/^[a-z0-9_-]{1,40}$/i.test(id) || !/^[a-f0-9-]{36}$/i.test(runId)) throw new Error('Identificador de prévia inválido');
  return `cenas/r${revision}-${runId}-${id}.mp4`;
};

export function previewRows(beats, manifest, revision, active) {
  const same = manifest?.revision === revision;
  const entries = manifest?.scenes || [];
  return beats.map(beat => {
    const entry = entries.find(row => row.id === beat.id);
    if (!entry) return { id: beat.id, state: 'pending' };
    // Clipe de uma revisão anterior: continua visível, mas marcado como desatualizado (state segue no enum atual).
    if (!same) return entry.state === 'completed' && entry.file ? { id: beat.id, state: 'pending', stale: true, file: entry.file } : { id: beat.id, state: 'pending' };
    if (['queued', 'running'].includes(entry.state) && !active) return { id: beat.id, state: 'failed', error: 'Prévia interrompida. Gere novamente.' };
    return entry;
  });
}
