/** Motores/modos de execução locais; margens de RAM não são notas de qualidade. */
export const VOICE_MODES = [
  { id: 'standard', label: 'Padrão', memory: '~11,5 GB livres', summary: 'Modelo original, voz mais fiel.', description: 'VoxCPM2 original. Cerca de 11,5 GB livres em CPU.', dependency: 'voxcpm2', model: 'voxcpm2' },
  { id: 'economy', label: 'Econômico', memory: '~10,5 GB livres', summary: 'Modelo compacto. Instalação própria; a voz pode variar um pouco.', description: 'VoxCPM2 compacto. Reserva de 10,5 GB livres em CPU para amostras de até 60 s. Requer instalação própria; a voz pode variar.', dependency: 'voxcpm2-q8', model: 'voxcpm2-q8-v1' },
  { id: 'omnivoice', label: 'OmniVoice GGUF Q8 · experimental', memory: '~4 GB livres (margem inicial)', summary: 'Mesmo motor do VoiceStudio: voz por design ou referência, português e inglês. Apenas testes privados não comerciais.', description: 'VoiceStudio 0.6.3 local, Q8_0 fixo; requer instalação prévia e aceite de termos. Não usar em vídeos monetizados.', dependency: 'omnivoice-gguf', model: 'omnivoice-gguf-q8' },
];
export const voiceMode = id => VOICE_MODES.find(mode => mode.id === id) || VOICE_MODES[0];

export const OMNIVOICE_VERSION = '0.6.3';
export const OMNIVOICE_MODEL = 'omnivoice-gguf-Q8_0-361609388ae-v0.6.3';
export const OMNIVOICE_REFERENCE_MAX = 20;
export const OMNIVOICE_SAMPLE_LIMIT = 118;
export const OMNIVOICE_PRESET = Object.freeze({ id:'voice_omnivoicepreset', kind:'design', name:'Portuguese Explainer · OmniVoice', instruct:'male, young adult, moderate pitch', seed:42 });
/** Same model, language, generation parameters and reference => same cache key. */
export function voiceIdentity(settings) {
  const mode = voiceMode(settings?.mode);
  return mode.id === 'omnivoice' ? `${OMNIVOICE_MODEL}:seed42-steps32-broadcast:${settings?.language === 'English' ? 'en' : 'pt'}` : mode.model;
}
export function normalizeVoiceSettings(input) {
  const mode = voiceMode(input?.mode).id;
  if (mode !== 'omnivoice') return { mode };
  return { mode, privateTest: input?.privateTest === true, language: input?.language === 'English' ? 'English' : 'Portuguese', port: Number.isInteger(input?.port) && input.port >= 1024 && input.port <= 65535 ? input.port : 3900 };
}
