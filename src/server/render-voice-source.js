const invalidSource = (message, code = 'RENDER_VOICE_SOURCE_INVALID') => Object.assign(new Error(message), { code });

/** Seleciona áudio alternativo apenas para render, mantendo montagem aprovada como referência temporal. */
export function resolveRenderVoiceSource({ plan, media = [], narration, fps = 30 }) {
  const mediaId = plan?.voz?.mediaId;
  if (!mediaId) return { source: narration || null, voiceMediaId: null };

  if (!narration) throw invalidSource('Não há narração montada para validar a duração do áudio de render.', 'NARRATION_MISSING');
  const source = media.find(item => item.id === mediaId);
  if (!source) throw invalidSource(`Áudio de render não encontrado no projeto: ${mediaId}`, 'MEDIA_MISSING');
  if (source.kind !== 'audio') throw invalidSource(`A mídia selecionada para voz de render precisa ser áudio: ${mediaId}`);
  if (source.rights === 'pending') throw invalidSource(`Confirme os direitos do áudio antes de usá-lo no render: ${mediaId}`, 'RIGHTS_PENDING');

  const sourceDuration = source.metadata?.durationSeconds;
  const narrationDuration = narration.metadata?.durationSeconds;
  if (!Number.isFinite(sourceDuration) || !Number.isFinite(narrationDuration)) {
    throw invalidSource('O áudio selecionado e a narração montada precisam ter duração conhecida.', 'VOICE_DURATION_MISSING');
  }
  const tolerance = (1 / fps) + 1e-6;
  if (Math.abs(sourceDuration - narrationDuration) > tolerance) {
    throw invalidSource(`A duração do áudio de render difere da narração montada em mais de 1 frame (${(1 / fps).toFixed(3)} s).`, 'VOICE_DURATION_MISMATCH');
  }
  return { source, voiceMediaId: source.id };
}
