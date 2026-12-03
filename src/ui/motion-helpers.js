export const outputUrl = (project, name, version = '') => `/api/v1/production/output-file?path=${encodeURIComponent(project)}&name=${encodeURIComponent(name)}${version ? `&v=${encodeURIComponent(version)}` : ''}`;
export const clock = seconds => { const s = Math.max(0, Math.round(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const SCENES = { titulo: 'Palavras gigantes', frase: 'Frase', personagem: 'Personagem', evidencia: 'Cena da obra', pagina: 'Página HQ', numero: 'Número', ficha: 'Ficha', formula: 'Fórmula', lista: 'Lista', comparacao: 'Comparação', cta: 'Chamada final', aparte: 'Aparte do personagem', paineis3d: 'Painéis 3D', telafinal: 'Tela final', apresentacaoPersonagem: 'Apresentação de personagem', revelacao: 'Revelação', silhueta: 'Silhueta' };

/** Texto curto que resume o beat para quem acompanha (o que aparece na tela). */
export function beatSummary(beat) {
  const p = beat.props || {};
  if (beat.scene === 'evidencia' && p.som) return `${p.rotulo || 'Trecho da obra'} · com o áudio original`;
  const text = p.palavras?.join(' ') || p.linhas?.join(' ') || p.texto || p.rotulo || p.titulo || p.pergunta || p.veredito
    || p.falas?.map(fala => fala.texto).filter(Boolean).join(' · ') || p.paineis?.map(painel => painel.rotulo).filter(Boolean).join(' · ') || '';
  return text || (p.midia ? 'Cena da obra' : '');
}
