/**
 * Mapa único de quais etapas e recursos dependem de quais itens do catálogo de
 * dependências. Usado pela interface (bloqueio com atalho para instalar) e pelo
 * servidor (recusa a operação com DEPENDENCY_MISSING).
 */
export const FEATURES = {
  'media.import': { label: 'Importar mídia local', requires: ['ffmpeg', 'ffprobe'] },
  'media.url': { label: 'Importar vídeo por URL', requires: ['yt-dlp'] },
  transcription: { label: 'Transcrever em português', requires: ['whisper-cli', 'whisper-large-v3'] },
  'narration.treatment': { label: 'Tratar e medir áudio da narração', requires: ['ffmpeg', 'ffprobe'] },
  'narration.ai': { label: 'Limpar a voz com IA', requires: ['deepfilternet'] },
  'narration.pauses': { label: 'Cortar pausas e respiros', requires: ['whisper-cli', 'silero-vad'] },
  'voice.synthetic': { label: 'Gerar voz de IA local', requires: ['omnivoice-gguf'] },
  render: { label: 'Renderizar e validar o vídeo', requires: ['ffmpeg', 'ffprobe'] },
};

/** `requires`: sem eles a etapa não abre. `features`: recursos bloqueados individualmente. */
export const STAGE_REQUIREMENTS = {
  media: { requires: ['ffmpeg', 'ffprobe'], features: ['media.import', 'media.url', 'transcription'] },
  narration: { requires: ['ffmpeg', 'ffprobe'], features: ['narration.treatment', 'narration.ai', 'narration.pauses', 'voice.synthetic', 'transcription'] },
  edit: { requires: ['ffmpeg', 'ffprobe'], features: [] },
  review: { requires: ['ffmpeg', 'ffprobe'], features: ['render'] },
};

/** Itens ausentes (com rótulo) entre `ids`, a partir do status do setup. */
export function missingDependencies(ids = [], items = []) {
  const byId = new Map(items.map(item => [item.id, item]));
  const missing = ids.filter(id => !byId.get(id)?.ready);
  // Parte de um item agrupado (ex.: modelo do Whisper) não aparece separada quando o principal também falta.
  const shown = missing.filter(id => !missing.includes(byId.get(id)?.partOf));
  return shown.map(id => ({ id, label: byId.get(id)?.label || id }));
}

export function stageBlock(stageId, items) {
  const requirement = STAGE_REQUIREMENTS[stageId];
  return requirement ? missingDependencies(requirement.requires, items) : [];
}

export function featureBlock(featureId, items) {
  const feature = FEATURES[featureId];
  if (!feature) throw new Error(`Recurso desconhecido: ${featureId}`);
  const selectedVoice = featureId === 'voice.synthetic' && items.find(item => ['voice-disabled', 'omnivoice-gguf'].includes(item.id) && item.selected);
  return missingDependencies(selectedVoice ? [selectedVoice.id] : feature.requires, items);
}
