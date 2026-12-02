import { expect, test } from 'vitest';
import { buildPost, chooseOptionImages } from './post.js';

const image = (id, extra = {}) => ({ id, kind: 'image', role: 'content', rights: 'owned', name: `${id}.jpg`, ...extra });
const project = { media: [image('batman-1940', { obra: 'filme' }), image('superman-1938'), image('joker-cena'), image('goku-saiyajin'), image('slide-1', { role: 'slide' }), image('pendente', { rights: 'pending' }), image('thumb-a', { role: 'thumbnail' })], creative: { packaging: { titleA: 'Por que o Batman perdeu', thumbnailA: 'thumb-a' } } };
const quiz = (extra = {}) => ({ tipo: 'quiz', pergunta: 'Quem criou o Batman?', opcoes: [{ texto: 'Bob Kane', correta: true }, { texto: 'Stan Lee' }, { texto: 'Jack Kirby' }], gabarito: 'Bob Kane e Bill Finger, em 1939.', ...extra });

test('carrossel: capa, meio e fecho numerados, até 10 cards e erros claros', () => {
  const built = buildPost({ tipo: 'carrossel', nome: 'Meu Post', cards: [{ titulo: 'gancho *forte*', midia: 'batman-1940' }, { titulo: 'um', texto: 'texto' }, { titulo: 'fim', chamada: 'SEGUE' }] }, project);
  expect(built.slug).toBe('meu-post');
  expect(built.cards.map(card => [card.file, card.card, card.numero, card.total])).toEqual([['01-capa.png', 'capa', 1, 3], ['02-conteudo.png', 'conteudo', 2, 3], ['03-fecho.png', 'fecho', 3, 3]]);
  expect(built.cards[0]).toMatchObject({ titulo: 'GANCHO *FORTE*', midia: 'media:batman-1940' });
  const many = Array.from({ length: 11 }, (_, i) => ({ titulo: `c${i}` }));
  expect(() => buildPost({ tipo: 'carrossel', cards: many }, project)).toThrow(/10|máximo|Too big/i);
  expect(() => buildPost({ tipo: 'carrossel', cards: [{ titulo: 'só um' }] }, project)).toThrow(/2 a 10 cards/);
  expect(() => buildPost({ tipo: 'carrossel', cards: [{ titulo: 'a' }, { titulo: 'b' }, { titulo: 'x'.repeat(71) }] }, project)).toThrow(/pedido|titulo|70/i);
  expect(() => buildPost({ tipo: 'carrossel', cards: [{ titulo: 'a', midia: 'inexistente' }, { titulo: 'b', texto: 'x' }] }, project)).toThrow(/Mídia não está na biblioteca do post/);
  expect(() => buildPost({ tipo: 'carrossel', cards: [{ titulo: 'a', midia: 'pendente' }, { titulo: 'b', texto: 'x' }] }, project)).toThrow(/direitos/);
  expect(() => buildPost({ tipo: 'carrossel', cards: [{ titulo: 'a' }, { titulo: 'b', card: 'lista' }] }, project)).toThrow(/itens/);
});

test('divulgação usa a thumbnail A do projeto como fonte e aceita cards extras', () => {
  const built = buildPost({ tipo: 'divulgacao', titulo: 'Por que o *Batman* perdeu' }, project);
  expect(built.cards).toMatchObject([{ card: 'divulgacao', file: '01-divulgacao.png', midia: 'media:thumb-a', chamada: 'ASSISTE AGORA' }]);
  expect(buildPost({ tipo: 'divulgacao', titulo: 'x', cards: [{ titulo: 'bastidor' }, { titulo: 'fim', chamada: 'SEGUE' }] }, project).cards.map(card => card.file)).toEqual(['01-divulgacao.png', '02-conteudo.png', '03-fecho.png']);
  expect(() => buildPost({ tipo: 'divulgacao', titulo: 'x' }, { ...project, creative: { packaging: {} } })).toThrow(/thumbnail/);
});

test('quiz: dois pacotes, uma imagem por opção, sem repetir, e gabarito opcional', () => {
  const built = buildPost(quiz({ opcoes: [{ texto: 'Bob Kane', correta: true, midia: 'batman-1940' }, { texto: 'Stan Lee' }, { texto: 'Jack Kirby' }], gabaritoCard: true, legenda: 'Comenta!', hashtags: ['quiz', '#batman'] }), project);
  const files = built.cards.map(card => card.file);
  expect(files).toEqual(['pacote-youtube/pergunta.png', 'pacote-youtube/opcao-A.png', 'pacote-youtube/opcao-B.png', 'pacote-youtube/opcao-C.png', 'pacote-instagram-facebook/01-pergunta.png', 'pacote-instagram-facebook/02-opcao-A.png', 'pacote-instagram-facebook/03-opcao-B.png', 'pacote-instagram-facebook/04-opcao-C.png', 'pacote-instagram-facebook/05-gabarito.png']);
  const ids = built.cards.filter(card => card.file.startsWith('pacote-youtube/opcao')).map(card => card.midia);
  expect(new Set(ids).size).toBe(3); expect(ids[0]).toBe('media:batman-1940');
  expect(ids.join()).not.toMatch(/slide-1|pendente|thumb-a/);
  expect(built.cards.filter(card => card.file.startsWith('pacote-youtube/opcao')).every(card => card.limpo)).toBe(true);
  expect(built.cards.find(card => card.card === 'quiz-gabarito')).toMatchObject({ letra: 'A', midia: 'media:batman-1940' });
  expect(built.cards.find(card => card.file.endsWith('01-pergunta.png') && card.file.includes('instagram')).chamada).toBe('COMENTA A RESPOSTA');
  expect(built.legenda).toContain('#quiz #batman'); expect(built.legenda).toContain('A) Bob Kane   <- resposta certa');
  expect(built.escolhas).toHaveLength(2);
});

test('quiz e enquete recusam opções e respostas fora dos limites', () => {
  expect(() => buildPost(quiz({ opcoes: [{ texto: 'a', correta: true }] }), project)).toThrow(/2|opcoes/);
  expect(() => buildPost(quiz({ opcoes: [{ texto: 'a' }, { texto: 'b' }] }), project)).toThrow(/exatamente uma/);
  expect(() => buildPost(quiz({ opcoes: [{ texto: 'a', correta: true }, { texto: 'b', correta: true }] }), project)).toThrow(/exatamente uma/);
  expect(() => buildPost(quiz({ opcoes: [{ texto: 'a'.repeat(31), correta: true }, { texto: 'b' }] }), project)).toThrow(/30 caracteres/);
  expect(() => buildPost(quiz({ opcoes: [{ texto: 'A', correta: true }, { texto: 'a' }] }), project)).toThrow(/repetidas/);
  expect(() => buildPost(quiz({ opcoes: [{ texto: 'a', correta: true, midia: 'batman-1940' }, { texto: 'b', midia: 'batman-1940' }] }), project)).toThrow(/mesma imagem/);
  expect(() => buildPost(quiz({ gabaritoCard: true, gabarito: undefined }), project)).toThrow(/gabarito/);
  expect(() => buildPost({ tipo: 'enquete', pergunta: 'x?', opcoes: [{ texto: 'a', correta: true }, { texto: 'b' }] }, project)).toThrow(/Enquete não tem resposta certa/);
  expect(() => buildPost({ tipo: 'enquete', pergunta: 'x?', opcoes: [{ texto: 'a'.repeat(37) }, { texto: 'b' }] }, project)).toThrow(/36 caracteres/);
  expect(() => buildPost(quiz({ opcoes: [{ texto: 'a', correta: true }, { texto: 'b' }, { texto: 'c' }, { texto: 'd' }] }), { ...project, media: project.media.slice(0, 2) })).toThrow(/Faltam imagens/);
});

test('enquete: texto e/ou imagem; imagem automática só com midia "auto"', () => {
  const built = buildPost({ tipo: 'enquete', pergunta: 'O que você prefere?', opcoes: [{ texto: 'Herói perfeito', midia: 'superman-1938' }, { texto: 'Herói falho' }] }, project);
  expect(built.cards.filter(card => card.card === 'enquete-opcao' && card.limpo).map(card => card.midia)).toEqual(['media:superman-1938', undefined]);
  expect(built.cards.some(card => 'midia' in card && card.midia === undefined)).toBe(false);
  expect(built.pacotes.map(pack => pack.pasta)).toEqual(['pacote-youtube', 'pacote-instagram-facebook']);
  const auto = buildPost({ tipo: 'enquete', pergunta: 'x?', opcoes: [{ texto: 'a', midia: 'auto' }, { texto: 'b' }] }, project);
  expect(auto.escolhas).toHaveLength(1);
});

test('heurística casa palavras da opção e da pergunta com o nome e a obra da mídia', () => {
  const picks = chooseOptionImages(project, 'Qual vilão aparece em Gotham?', [{ texto: 'Joker' }, { texto: 'Goku' }, { texto: 'Superman' }]);
  expect([0, 1, 2].map(index => picks.get(index).id)).toEqual(['joker-cena', 'goku-saiyajin', 'superman-1938']);
  expect(picks.get(0).motivo).toMatch(/joker/);
  expect(new Set([...picks.values()].map(pick => pick.id)).size).toBe(3);
});
