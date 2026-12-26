/**
 * Consulta do kit para agentes: sem filtro devolve um índice curto; com filtro, só o que foi pedido.
 * O catálogo inteiro passa de 28 mil tokens e quase nunca é necessário de uma vez.
 */
export const GRUPOS_CENAS = {
  composicao: ['livre'],
  gancho: ['titulo'],
  evidencia: ['evidencia', 'paginaDeitada', 'lupaEvidencia', 'anotacaoCena', 'capaQuadrinho', 'mesaPolaroid', 'mesaQuadrinhos', 'inserto'],
  personagem: ['personagem', 'aparte', 'personagemClose', 'pensamentoVivo', 'personagemPrimeiroPlano', 'personagemReacao', 'personagemAlternado', 'personagemDestaque', 'elencoCinema', 'apresentacaoPersonagem', 'confronto', 'vozNarrador', 'cta'],
  narrativa: ['dossie', 'cronologiaRamos', 'revelacaoCamadas', 'contradicao', 'efeitoDomino', 'constelacao', 'bifurcacao', 'limiar', 'balancaCusto', 'ecoVisual', 'pecaAusente', 'convergencia', 'vinculo', 'memoria', 'duplaVida', 'trilhaViva'],
  montagem: ['pagina', 'comparacao', 'ficha', 'formula', 'lista', 'montagemEncaixe', 'enquadramentoAlternado', 'faixasSequenciais', 'divisaoResolvida', 'legendaVirada', 'telafinal'],
  profundidade: ['paineis3d', 'carrossel3d', 'tunelQuadros', 'palavraProfunda'],
  destaque: ['frase', 'numero', 'cuboRevelacao', 'hudGame', 'ranking', 'capitulo'],
  luz: ['lanterna', 'revelacao', 'silhueta', 'persianas'],
  passagem: ['transicaoLiquida', 'transicaoOnda'],
};

export const FUNDOS_USO = {
  estrelas: 'Padrão de titulo; também serve a frase.',
  espiral: 'Padrão de personagem: reação, humor e opinião.',
  'meio-tom': 'Pontilhado regular de HQ; alterna com halftone.',
  gradiente: 'Degradê de cinema (vermelho para preto; tom muda o alto): cartaz e capítulo.',
  'grade-neon': 'Piso neon em perspectiva (tom muda a cor): jogo ou tecnologia, com moderação.',
  solido: 'Cor única; tom escolhe (preto por padrão).',
  papel: 'Papel amassado, só quando o papel faz parte do assunto.',
  'papel-dobras': 'Papel com vincos, mesma regra de papel.',
  halftone: 'Pontilhado quente, padrão de evidencia.',
  quadrinhos: 'Colagem de HQ desfocada; ambienta sem disputar atenção.',
};

export const GRUPOS = Object.keys(GRUPOS_CENAS);
export const PARTES = ['regras', 'sons', 'fundos', 'poses', 'extras', 'transicoes', 'thumbnail', 'posts'];

const curto = (uso, limite = 110) => {
  const limpo = String(uso ?? '').replace(/\s+/g, ' ').trim();
  if (limpo.length <= limite) return limpo;
  return `${limpo.slice(0, limite).replace(/\s+\S*$/, '')}…`;
};

/** @param {object} kit catálogo completo @param {{cenas?: string[], grupo?: string, partes?: string[], completo?: boolean}} filtro */
export function queryKit(kit, { cenas = [], grupo, partes = [], completo = false } = {}, sonsUso = {}) {
  if (completo) return kit;
  const desconhecidas = cenas.filter(nome => !Object.hasOwn(kit.cenas, nome));
  if (desconhecidas.length) {
    const erro = new Error(`Cena inexistente: ${desconhecidas.join(', ')}. Chame motion_kit sem filtro para ver os nomes.`);
    erro.code = 'UNKNOWN_SCENE';
    throw erro;
  }
  if (!cenas.length && !grupo && !partes.length) {
    return {
      schema: kit.schema,
      grupos: Object.fromEntries(GRUPOS.map(id => [id, Object.fromEntries(GRUPOS_CENAS[id].filter(nome => kit.cenas[nome]).map(nome => [nome, curto(kit.cenas[nome].uso)]))])),
      partes: PARTES,
      comoConsultar: 'cenas: ["evidencia"] traz props, exemplo, som e variantes. grupo traz o uso completo das cenas do grupo. partes traz regras, sons, fundos, poses, extras, transicoes, thumbnail ou posts.',
    };
  }
  const saida = { schema: kit.schema };
  if (grupo) saida.grupo = Object.fromEntries((GRUPOS_CENAS[grupo] ?? []).filter(nome => kit.cenas[nome]).map(nome => [nome, { uso: kit.cenas[nome].uso, props: Object.keys(kit.cenas[nome].props ?? {}), som: kit.cenas[nome].som }]));
  if (cenas.length) saida.cenas = Object.fromEntries(cenas.map(nome => [nome, kit.cenas[nome]]));
  for (const parte of partes) {
    if (parte === 'sons') saida.sons = Object.fromEntries(kit.sfx.map(nome => [nome, sonsUso[nome] ?? '']));
    else if (parte === 'fundos') saida.fundos = Object.fromEntries(kit.fundos.map(nome => [nome, FUNDOS_USO[nome] ?? '']));
    else if (parte === 'poses') Object.assign(saida, { poses: kit.poses, humores: kit.humores });
    else saida[parte] = kit[parte];
  }
  return saida;
}
