/** Tipos de post e opções visuais mostrados na aba Posts (os limites vêm de src/core/post.js e são validados no servidor). */
export const POST_TYPES = {
  carrossel: { label: 'Carrossel', hint: 'De 2 a 10 cards: capa com gancho, desenvolvimento e fecho com chamada.' },
  divulgacao: { label: 'Divulgação de vídeo', hint: 'A thumbnail do vídeo recomposta em post, com cards extras opcionais.' },
  quiz: { label: 'Quiz', hint: 'Pergunta e 2 a 4 respostas, uma certa, com uma imagem por resposta.' },
  enquete: { label: 'Enquete', hint: '“O que você prefere”: 2 a 4 opções com texto e, se quiser, imagem.' },
};
export const CARD_KINDS = { '': 'Automático', capa: 'Capa', conteudo: 'Conteúdo', lista: 'Lista', citacao: 'Citação', fecho: 'Fecho (chamada)' };
export const TONES = { '': 'Padrão do kit', amarelo: 'Amarelo', vermelho: 'Vermelho', azul: 'Azul', branco: 'Branco', verde: 'Verde' };
export const BACKGROUNDS = { '': 'Padrão do kit', solido: 'Sólido', espiral: 'Espiral', quadrinhos: 'Quadrinhos', gradiente: 'Gradiente', 'grade-neon': 'Grade neon' };
export const RIGHTS = { pending: 'Direitos pendentes', owned: 'Própria', licensed: 'Licenciada', authorized: 'Autorizada' };
export const LIMITS = { carrosselCards: 10, opcoes: [2, 4], titulo: 70, texto: 220, pergunta: 120, opcaoQuiz: 30, opcaoEnquete: 36, gabarito: 300, legenda: 2200 };

/** Tira do conteúdo o que está vazio (campos em branco, itens de lista vazios) antes de salvar. */
export function prune(value) {
  if (typeof value === 'string') return value.trim();
  // Objetos vazios dentro de listas ficam (cards e opções por preencher): o servidor avisa qual falta, sem mudar a posição dos demais.
  if (Array.isArray(value)) return value.map(prune).filter(item => item !== '' && item !== undefined && item !== null);
  if (value && typeof value === 'object') { const result = {}; for (const [key, item] of Object.entries(value)) { const next = prune(item); if (next === '' || next === undefined || next === null || (Array.isArray(next) && !next.length)) continue; if (typeof next === 'object' && !Array.isArray(next) && !Object.keys(next).length) continue; result[key] = next; } return result; }
  return value;
}
/** Tamanho que as pessoas veem: sem as marcas *neon*. */
export const visibleLength = text => String(text || '').replace(/\*/g, '').length;

/** Cards e opções mínimos para o formulário não nascer vazio. */
export function withDefaults(tipo, conteudo) {
  const next = { ...conteudo };
  if (tipo === 'carrossel' && (next.cards || []).length < 2) next.cards = [...(next.cards || []), ...Array.from({ length: 2 - (next.cards || []).length }, () => ({}))];
  if ((tipo === 'quiz' || tipo === 'enquete') && (next.opcoes || []).length < 2) next.opcoes = [...(next.opcoes || []), ...Array.from({ length: 2 - (next.opcoes || []).length }, () => ({}))];
  return next;
}
