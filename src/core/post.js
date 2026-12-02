import { z } from 'zod';

/**
 * Posts 1:1 (1080×1080) para YouTube Comunidade, Instagram e Facebook. Este módulo é puro: valida o pedido,
 * escolhe a imagem de cada opção de quiz e monta a lista de cards (props do `KitPost`) e os textos. A renderização e
 * a gravação ficam em `ProductionOperations.post`. O Content Lab só gera arquivos; quem publica é a pessoa.
 */
export const POST_TYPES = ['carrossel', 'divulgacao', 'quiz', 'enquete'];
export const POST_CARDS = ['capa', 'conteudo', 'lista', 'citacao', 'fecho', 'divulgacao', 'quiz-pergunta', 'quiz-opcao', 'quiz-gabarito', 'enquete-pergunta', 'enquete-opcao'];
const CAROUSEL_CARDS = ['capa', 'conteudo', 'lista', 'citacao', 'fecho'];
export const POST_LIMITS = { carrosselCards: 10, opcoes: [2, 4], titulo: 70, texto: 220, itens: 5, item: 60, pergunta: 120, opcaoQuiz: 30, opcaoEnquete: 36, gabarito: 300, selo: 18, chamada: 40, legenda: 2200, hashtags: 15 };
const LETTERS = 'ABCD';

const tom = z.enum(['amarelo', 'vermelho', 'azul', 'branco', 'verde']);
const fundo = z.enum(['solido', 'espiral', 'quadrinhos', 'gradiente', 'grade-neon']);
const mediaId = z.string().regex(/^[\w.-]+$/);
const look = { tom: tom.optional(), fundo: fundo.optional(), pose: z.string().max(60).optional(), humor: z.string().max(20).optional() };

export const postCardSchema = z.object({
  card: z.enum(CAROUSEL_CARDS).optional().describe('capa | conteudo | lista | citacao | fecho. Padrão: o primeiro do carrossel é capa, o último é fecho se tiver chamada, os demais conteudo.'),
  titulo: z.string().max(POST_LIMITS.titulo).optional().describe('Texto grande; *palavra* brilha em neon; \\n quebra a linha.'),
  texto: z.string().max(POST_LIMITS.texto).optional(), itens: z.array(z.string().max(POST_LIMITS.item)).max(POST_LIMITS.itens).optional().describe('Só em lista.'),
  autor: z.string().max(40).optional().describe('Só em citacao.'), midia: mediaId.optional().describe('Id de uma imagem da biblioteca do post (post_media_import devolve os ids) ou de uma mídia do projeto vinculado.'), midiaFundo: mediaId.optional(),
  selo: z.string().max(POST_LIMITS.selo).optional(), chamada: z.string().max(POST_LIMITS.chamada).optional(), foco: z.string().max(40).optional(), zoom: z.number().min(1).max(3).optional(), ...look,
}).strict();

const opcao = z.object({ texto: z.string().trim().min(1), midia: z.union([mediaId, z.literal('auto')]).optional().describe('Id da imagem da opção. No quiz, sem midia a escolha é automática (heurística); prefira escolher você com media_list/media_search.'), correta: z.boolean().optional() }).strict();

export const postInputSchema = z.object({
  tipo: z.enum(POST_TYPES),
  nome: z.string().max(60).optional().describe('Nome do post novo (padrão: tipo + título); ignorado se o post já existe.'),
  titulo: z.string().max(POST_LIMITS.titulo).optional().describe('Divulgação: título curto do post (padrão: título A do projeto).'),
  cards: z.array(postCardSchema).min(1).max(POST_LIMITS.carrosselCards).optional().describe('Carrossel: de 2 a 10 cards. Divulgação: cards extras depois do principal (carrossel de divulgação).'),
  video: z.object({ thumbnail: z.enum(['A', 'B']).optional(), midia: mediaId.optional().describe('Imagem da divulgação (padrão: a thumbnail A do projeto).'), chamada: z.string().max(POST_LIMITS.chamada).optional(), selo: z.string().max(POST_LIMITS.selo).optional() }).strict().optional().describe('Divulgação: de onde vem a imagem do vídeo.'),
  pergunta: z.string().max(POST_LIMITS.pergunta).optional().describe('Quiz e enquete.'),
  opcoes: z.array(opcao).min(2).max(4).optional().describe('Quiz e enquete: 2 a 4 opções. Quiz: exatamente uma com correta=true; texto até 30 caracteres (limite do YouTube com imagem). Enquete: texto até 36.'),
  gabarito: z.string().max(POST_LIMITS.gabarito).optional().describe('Quiz: explicação da resposta certa (vai no pacote do YouTube e no card de gabarito).'),
  gabaritoCard: z.boolean().default(false).describe('Quiz: gera também o card de gabarito para Instagram/Facebook.'),
  legenda: z.string().max(POST_LIMITS.legenda).optional(), hashtags: z.array(z.string().max(40)).max(POST_LIMITS.hashtags).optional(),
  ...look,
}).strict();

const fail = (message, code = 'POST_INVALID', details) => Object.assign(new Error(message), { code, ...(details ? { details } : {}) });
export const fold = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const STOP = new Set('a o as os um uma de do da dos das em no na nos nas por para com sem que e ou se mas mais como ao foi era qual quem quando onde seu sua ele ela isso esse essa este esta voce'.split(' '));
const words = text => fold(text).split(/[^a-z0-9]+/).filter(word => word.length >= 3 && !STOP.has(word));

/** Parte do que as pessoas veem no card, sem as marcas de destaque. */
const clean = text => String(text || '').replace(/\*/g, '');
const slugify = text => fold(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'post';

/** Imagens que servem de evidência: não são slide, thumbnail, fundo nem personagem, e têm direitos resolvidos. */
export const pickableImages = project => project.media.filter(item => item.kind === 'image' && !['slide', 'thumbnail', 'background', 'character'].includes(item.role) && item.rights !== 'pending');

/**
 * Escolha automática de imagem por opção. Só existe porque a IA nem sempre escolhe: a heurística casa as palavras da
 * opção (peso 3) e da pergunta (peso 1) com o nome do arquivo, a obra e a origem da mídia; sem casamento, vai a
 * próxima imagem ainda não usada. Nunca repete imagem. O agente deve preferir escolher com media_list/media_search.
 */
export function chooseOptionImages(project, pergunta, opcoes, taken = new Set()) {
  // A biblioteca do próprio post (library: 'post') tem prioridade; as mídias de um projeto vinculado só entram se o post não tem imagens.
  const all = pickableImages(project); const own = all.filter(item => item.library === 'post');
  const pool = (own.length ? own : all).filter(item => !taken.has(item.id));
  const used = new Set(taken); const questionWords = new Set(words(pergunta)); const picks = new Map();
  const needed = opcoes.map((option, index) => ({ option, index })).filter(({ option }) => !option.midia || option.midia === 'auto');
  const free = pool.filter(item => !used.has(item.id));
  if (free.length < needed.length) throw fail(`Faltam imagens: ${needed.length} opções sem imagem e só ${free.length} imagens livres (com direitos confirmados e ainda sem uso). Confirme os direitos das imagens do post, importe mais (post_media_import) ou escolha a imagem de cada opção.`, 'MEDIA_INSUFFICIENT');
  const tags = item => new Set(words([item.name, item.obra, item.source?.type === 'url' ? item.source.value : String(item.source?.value || '').split('/').pop()].filter(Boolean).join(' ')));
  const scored = [];
  for (const { option, index } of needed) {
    const own = new Set(words(option.texto));
    for (const item of free) {
      const tag = tags(item); let score = 0; const hit = [];
      for (const word of tag) { if (own.has(word)) { score += 3; hit.push(word); } else if (questionWords.has(word)) { score += 1; hit.push(word); } }
      scored.push({ index, id: item.id, score, hit, order: free.indexOf(item) });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  for (const row of scored) {
    if (picks.has(row.index) || used.has(row.id) || row.score === 0) continue;
    picks.set(row.index, { id: row.id, motivo: `casou: ${row.hit.join(', ')}` }); used.add(row.id);
  }
  for (const { index } of needed) {
    if (picks.has(index)) continue;
    const item = free.find(candidate => !used.has(candidate.id)); picks.set(index, { id: item.id, motivo: 'sem casamento de palavras: próxima imagem livre' }); used.add(item.id);
  }
  return picks;
}

const checkLength = (value, max, label) => { if (value && clean(value).length > max) throw fail(`${label} passa de ${max} caracteres (${clean(value).length}). Encurte: post bom se lê em 1 segundo no celular.`, 'POST_TEXT_LONG'); };

/** Valida, escolhe imagens e monta cards e textos. Não renderiza nem grava. */
export function buildPost(raw, project) {
  const parsed = postInputSchema.safeParse(raw);
  if (!parsed.success) throw fail(parsed.error.issues.map(issue => `${issue.path.join('.') || 'pedido'}: ${issue.message}`).join('; '));
  const input = parsed.data; const style = { tom: input.tom, fundo: input.fundo, pose: input.pose, humor: input.humor };
  const media = id => project.media.find(item => item.id === id);
  const explicit = new Set(); const cards = []; const pacotes = []; const escolhas = [];
  const ref = id => { if (!id) return undefined; explicit.add(id); return `media:${id}`; };
  const base = { ...Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined)) };
  let name = input.nome ? slugify(input.nome) : '';
  const push = (card, file) => { cards.push({ ...base, ...card, file }); };
  const texts = { legenda: input.legenda || '', hashtags: (input.hashtags || []).map(tag => `#${String(tag).replace(/^#+/, '').replace(/\s+/g, '')}`).filter(tag => tag.length > 1), youtube: null };

  if (input.tipo === 'carrossel' || input.tipo === 'divulgacao') {
    const extra = input.cards || [];
    if (input.tipo === 'carrossel' && (extra.length < 2)) throw fail('Carrossel precisa de 2 a 10 cards (gancho na capa, desenvolvimento, fecho com chamada).', 'POST_INVALID');
    const mainCount = input.tipo === 'divulgacao' ? 1 : 0; const total = mainCount + extra.length;
    if (total > POST_LIMITS.carrosselCards) throw fail(`No máximo ${POST_LIMITS.carrosselCards} cards (limite do YouTube Comunidade); veio ${total}.`);
    if (input.tipo === 'divulgacao') {
      const packaging = project.creative?.packaging || {};
      const thumbId = input.video?.midia || (input.video?.thumbnail === 'B' ? packaging.thumbnailB : packaging.thumbnailA || packaging.thumbnailMediaId);
      if (!thumbId) throw fail('Sem imagem para a divulgação: vincule um projeto de vídeo com thumbnail (thumbnails_generate) ou informe video.midia (imagem da biblioteca do post).', 'MEDIA_MISSING');
      const title = input.titulo || input.video?.titulo || (packaging.titleA || '').trim();
      if (!title) throw fail('Informe o título curto do post (titulo): ele é a chamada principal da divulgação.');
      checkLength(title, POST_LIMITS.titulo, 'titulo');
      push({ card: 'divulgacao', titulo: title.toUpperCase(), midia: ref(thumbId), chamada: input.video?.chamada || 'ASSISTE AGORA', selo: input.video?.selo || 'NOVO VÍDEO', numero: total > 1 ? 1 : undefined, total: total > 1 ? total : undefined }, `01-divulgacao.png`);
    }
    extra.forEach((card, index) => {
      const position = mainCount + index; const last = position === total - 1;
      const kind = card.card || (input.tipo === 'carrossel' && index === 0 ? 'capa' : last && card.chamada ? 'fecho' : 'conteudo');
      if (!kind) throw fail('Card sem tipo.');
      if (!CAROUSEL_CARDS.includes(kind)) throw fail(`Tipo de card inválido no carrossel: ${kind}`);
      checkLength(card.titulo, POST_LIMITS.titulo, `cards[${index}].titulo`); checkLength(card.texto, POST_LIMITS.texto, `cards[${index}].texto`);
      if (!card.titulo && !card.texto && !(card.itens || []).length) throw fail(`cards[${index}] precisa de titulo, texto ou itens.`);
      if (kind === 'lista' && !(card.itens || []).length) throw fail(`cards[${index}] é lista e precisa de itens.`);
      if (kind === 'capa' && !card.titulo) throw fail(`cards[${index}] é capa e precisa de titulo (o gancho).`);
      if (kind === 'fecho' && !card.chamada) throw fail(`cards[${index}] é fecho e precisa de chamada (ex.: SEGUE O CANAL).`);
      const { card: _kind, midia, midiaFundo, titulo, ...rest } = card;
      push({ ...rest, card: kind, titulo: titulo ? titulo.toUpperCase().replace(/\*([^*]+)\*/g, (_, word) => `*${word}*`) : titulo, midia: ref(midia), midiaFundo: ref(midiaFundo), numero: position + 1, total }, `${String(position + 1).padStart(2, '0')}-${kind}.png`);
    });
    name ||= slugify(`${input.tipo} ${input.titulo || extra[0]?.titulo || ''}`);
    pacotes.push({ nome: 'Todas as plataformas', pasta: '', arquivos: cards.map(card => card.file) });
  } else {
    const [min, max] = POST_LIMITS.opcoes; const quiz = input.tipo === 'quiz';
    if (!input.pergunta?.trim()) throw fail(`${quiz ? 'Quiz' : 'Enquete'} precisa de pergunta.`);
    const options = input.opcoes || [];
    if (options.length < min || options.length > max) throw fail(`${quiz ? 'Quiz' : 'Enquete'} precisa de ${min} a ${max} opções; veio ${options.length}.`);
    const limit = quiz ? POST_LIMITS.opcaoQuiz : POST_LIMITS.opcaoEnquete;
    options.forEach((option, index) => checkLength(option.texto, limit, `opcoes[${index}].texto (${quiz ? 'resposta de quiz com imagem' : 'legenda de enquete com imagem'} no YouTube)`));
    checkLength(input.pergunta, POST_LIMITS.pergunta, 'pergunta');
    if (new Set(options.map(option => fold(option.texto))).size !== options.length) throw fail('Opções repetidas.');
    let right = -1;
    if (quiz) {
      const rights = options.map((option, index) => (option.correta ? index : -1)).filter(index => index >= 0);
      if (rights.length !== 1) throw fail(`Quiz precisa de exatamente uma opção com correta=true; vieram ${rights.length}.`, 'POST_INVALID');
      right = rights[0];
    } else if (options.some(option => option.correta)) throw fail('Enquete não tem resposta certa: remova correta.');
    if (input.gabarito) checkLength(input.gabarito, POST_LIMITS.gabarito, 'gabarito');
    // Imagens: as explícitas valem; no quiz, o resto é escolhido por heurística; na enquete, só com midia "auto".
    const given = new Set(options.map(option => option.midia).filter(id => id && id !== 'auto'));
    if (given.size !== options.filter(option => option.midia && option.midia !== 'auto').length) throw fail('A mesma imagem em duas opções: cada resposta precisa da sua.');
    const autoNeeded = options.map((option, index) => ({ option, index })).filter(({ option }) => (quiz ? !option.midia : option.midia === 'auto'));
    let picks = new Map();
    if (autoNeeded.length) picks = chooseOptionImages(project, input.pergunta, autoNeeded.map(item => item.option), given);
    const images = options.map((option, index) => {
      const auto = autoNeeded.findIndex(item => item.index === index);
      if (auto >= 0) { const pick = picks.get(auto); escolhas.push({ opcao: LETTERS[index], texto: option.texto, midia: pick.id, motivo: pick.motivo }); return pick.id; }
      return option.midia && option.midia !== 'auto' ? option.midia : undefined;
    });
    name ||= slugify(`${input.tipo} ${input.pergunta}`);
    const q = quiz ? 'quiz' : 'enquete'; const rightLetter = right >= 0 ? LETTERS[right] : '';
    // Pacote do YouTube: pergunta + uma imagem 1:1 por opção (a enquete/quiz é montada na plataforma).
    push({ card: `${q}-pergunta`, titulo: input.pergunta.toUpperCase(), limpo: true }, 'pacote-youtube/pergunta.png');
    options.forEach((option, index) => push({ card: `${q}-opcao`, letra: LETTERS[index], texto: option.texto.toUpperCase(), midia: ref(images[index]), limpo: true }, `pacote-youtube/opcao-${LETTERS[index]}.png`));
    // Pacote Instagram/Facebook: pergunta com as opções, uma imagem por opção, chamada para comentar e gabarito opcional.
    const withKey = quiz && input.gabaritoCard; const total = 1 + options.length + (withKey ? 1 : 0);
    push({ card: `${q}-pergunta`, titulo: input.pergunta.toUpperCase(), itens: options.map(option => option.texto), chamada: quiz ? 'COMENTA A RESPOSTA' : 'COMENTA A SUA ESCOLHA', numero: 1, total }, 'pacote-instagram-facebook/01-pergunta.png');
    options.forEach((option, index) => push({ card: `${q}-opcao`, letra: LETTERS[index], texto: option.texto.toUpperCase(), midia: ref(images[index]), numero: index + 2, total }, `pacote-instagram-facebook/${String(index + 2).padStart(2, '0')}-opcao-${LETTERS[index]}.png`));
    if (withKey) {
      if (!input.gabarito) throw fail('gabaritoCard exige o texto do gabarito (gabarito).');
      push({ card: 'quiz-gabarito', letra: rightLetter, titulo: `RESPOSTA: ${rightLetter}`, texto: input.gabarito, midia: ref(images[right]), chamada: 'ACERTOU? CONTA AÍ', numero: total, total }, `pacote-instagram-facebook/${String(total).padStart(2, '0')}-gabarito.png`);
    }
    texts.youtube = [`${quiz ? 'QUIZ' : 'ENQUETE'} NO YOUTUBE (Comunidade > ${quiz ? 'Quiz' : 'Enquete'})`, '', `Pergunta: ${input.pergunta}`, ...options.map((option, index) => `${LETTERS[index]}) ${option.texto}${index === right ? '   <- resposta certa' : ''}   [imagem: opcao-${LETTERS[index]}.png]`), ...(quiz && input.gabarito ? ['', `Explicação (até 500 caracteres): ${input.gabarito}`] : []), '', `Monte na plataforma: adicione cada imagem na opção correspondente e digite o texto de cada opção.`].join('\n');
    pacotes.push({ nome: 'YouTube (nativo)', pasta: 'pacote-youtube', arquivos: cards.filter(card => card.file.startsWith('pacote-youtube')).map(card => card.file) }, { nome: 'Instagram e Facebook (imagens)', pasta: 'pacote-instagram-facebook', arquivos: cards.filter(card => card.file.startsWith('pacote-instagram')).map(card => card.file) });
  }

  const missing = [...explicit].filter(id => !media(id));
  if (missing.length) throw fail(`Mídia não está na biblioteca do post: ${missing.join(', ')}`, 'MEDIA_MISSING');
  const pending = [...explicit].filter(id => media(id)?.rights === 'pending');
  if (pending.length) throw fail(`Confirme os direitos antes de usar: ${pending.join(', ')}`, 'RIGHTS_PENDING');
  for (const card of cards) for (const key of ['midia', 'midiaFundo']) if (card[key] === undefined) delete card[key];
  const caption = [texts.legenda, texts.hashtags.join(' '), texts.youtube].filter(Boolean).join('\n\n');
  return { slug: name, tipo: input.tipo, cards, pacotes, escolhas, legenda: caption ? `${caption}\n` : '', textoYoutube: texts.youtube };
}

/** Campos de conteúdo de um post (tudo do pedido menos o tipo e o nome): é o que a tela edita e o post.json guarda. */
export const POST_CONTENT_KEYS = Object.keys(postInputSchema.shape).filter(key => !['tipo', 'nome'].includes(key));
export const MEDIA_RIGHTS = ['pending', 'owned', 'licensed', 'authorized'];
