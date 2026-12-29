/** Motores/modos de execução locais; margens de RAM não são notas de qualidade. */
export const VOICE_MODES = [
  { id:'manual', label:'Gravação manual', memory:'Sem síntese de voz', summary:'Grave ou importe sua narração. Nenhum motor de voz IA ativo.', description:'Fluxo de voz própria; único modo indicado para produção neste momento.', dependency:'voice-disabled', model:null },
  { id: 'omnivoice', label: 'OmniVoice GGUF Q8 · experimental', memory: '~4 GB livres (margem inicial)', summary: 'Mesmo motor do VoiceStudio: voz por design ou referência, português e inglês. Apenas testes privados não comerciais.', description: 'Runtime nativo independente, Q8_0 fixo e aceite de termos. Não usar em vídeos monetizados.', dependency: 'omnivoice-gguf', model: 'omnivoice-gguf-q8' },
];
export const voiceMode = id => VOICE_MODES.find(mode => mode.id === id) || VOICE_MODES[0];

export const OMNIVOICE_VERSION = '040c8b3';
export const OMNIVOICE_MODEL = 'omnivoice-gguf-Q8_0-361609388ae-040c8b3';
export const OMNIVOICE_REFERENCE_MAX = 20;
export const OMNIVOICE_SAMPLE_LIMIT = 118;
export const OMNIVOICE_PRESET = Object.freeze({ id:'voice_omnivoicepreset', kind:'design', name:'Portuguese Explainer · OmniVoice', instruct:'male, young adult, moderate pitch', seed:42 });
/** Same model, language, generation parameters and reference => same cache key. */
export function voiceIdentity(settings) {
  const mode = voiceMode(settings?.mode);
  return mode.id === 'omnivoice' ? `${OMNIVOICE_MODEL}:seed42-steps32-labmaster-v1:${settings?.language === 'English' ? 'en' : 'pt'}` : null;
}
export function normalizeVoiceSettings(input) {
  const mode = voiceMode(input?.mode).id;
  if (mode !== 'omnivoice') return { mode };
  return { mode, privateTest: input?.privateTest === true, language: input?.language === 'English' ? 'English' : 'Portuguese', compute: input?.compute === 'cpu' ? 'cpu' : 'auto' };
}
