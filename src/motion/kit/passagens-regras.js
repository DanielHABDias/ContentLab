export const DURACAO_TRANSICAO = { fluida: 10 / 30, empurrar: 16 / 30, glitch: 10 / 30, pixel: 12 / 30, janela: 39 / 30 };
export const LIMITES_TRANSICAO = { min: 0.15, max: 3, fracaoBeat: 0.75 };

export const palavraJanela = (beat, anterior) => {
  if (beat.janela) return beat.janela.toUpperCase();
  const p = anterior?.props || {};
  const palavras = Array.isArray(p.palavras) ? p.palavras : [];
  const texto = palavras.at(-1) || (typeof p.destaque === 'string' && p.destaque) || (typeof p.texto === 'string' && p.texto) || (typeof p.titulo === 'string' && p.titulo) || '';
  return String(texto).replace(/[.!?…]+$/, '').toUpperCase() || null;
};

export const quadrosTransicao = (modo, beat, fps) => {
  if (modo === 'corte') return 0;
  const pedido = typeof beat.duracaoTransicao === 'number' && Number.isFinite(beat.duracaoTransicao) ? Math.max(LIMITES_TRANSICAO.min, Math.min(LIMITES_TRANSICAO.max, beat.duracaoTransicao)) : DURACAO_TRANSICAO[modo];
  const teto = Math.floor(Math.max(0, beat.duration) * fps * LIMITES_TRANSICAO.fracaoBeat);
  return Math.max(4, Math.min(Math.round(pedido * fps), teto));
};

export const passagemDe = (beat, anterior, fps) => {
  const pedido = beat.transicao ?? 'fluida';
  const janela = pedido === 'janela' ? palavraJanela(beat, anterior) : null;
  const modo = pedido === 'janela' && !janela ? 'empurrar' : pedido;
  return { modo, quadros: quadrosTransicao(modo, beat, fps), direcao: beat.direcao || 'esquerda', janela, titulo: anterior?.scene === 'titulo' };
};

export const encostados = (beat, next, fps) => {
  const frames = seconds => Math.max(0, Math.round(seconds * fps));
  return Math.abs(frames(next.at) - (frames(beat.at) + Math.max(1, frames(beat.duration)))) <= 1;
};
