import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOTION_KIT } from '../motion/kit-catalog.js';

/**
 * Documentação do kit de motion (aba Documentação da interface, mesmo núcleo para CLI/MCP):
 * cenas com exemplos tocáveis, fundos, regras de legenda e som e os SFX. Só lê arquivos do próprio kit.
 */
export const KIT_ROOT = import.meta.url.startsWith('file:') ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/kit') : path.join(process.cwd(), 'assets/kit');

/** Onde cada som entra. */
const SFX_USE = {
  whoosh: 'Corte seco para cena nova (alterna com swish).',
  swish: 'Corte seco para cena nova (alterna com whoosh).',
  'whoosh-rapido': 'Cortes de ritmo acelerado.',
  'whoosh-lento': 'Transição longa, voo de câmera, entrada de capítulo (~1 s antes).',
  impact: 'Palavra gigante, título ou virada, no quadro em que bate.',
  sub: 'Camada grave junto do impact, só nas viradas fortes.',
  pop: 'Personagem entra no aparte, balão estala, caixinha ou recorte aparece.',
  tick: 'Cada degrau de um número subindo.',
  ding: 'Valor final de um número.',
  type: 'Texto sendo digitado.',
  camera: 'Painel da HQ ou frame da obra entrando.',
  riser: 'Tensão antes da revelação; termina no corte.',
  'boom-sintetico': 'Impacto grave sintetizado (~0,75 s), outro timbre além do impact. Compare na mesma cena.',
  'ding-sintetico': 'Valor final ou acerto, sintetizado (~0,65 s), outro timbre além do ding.',
  'riser-sintetico': 'Subida de tensão sintetizada (1,5 s); termina no corte. Outro timbre além do riser.',
  'whoosh-longo-sintetico': 'Passagem longa sintetizada (~1,2 s) para transição de câmera, outro timbre além do whoosh-lento.',
  'whoosh-curto-sintetico': 'Passagem curta sintetizada (~0,28 s) para corte seco, outro timbre além do whoosh.',
  'impacto-grave-eco': 'Impacto de cinema com eco longo (~2,4 s) na revelação ou virada máxima. Sintetizado; no máximo 1 a cada 1–2 min.',
  'queda-grave': 'Reação de desânimo, voz grave descendente (~1,25 s), em piada de decepção. Meme: no máximo 1 a cada 1–2 min.',
  'erro-duplo': 'Dois bipes de erro de sistema (~0,62 s) para “errado”, “não é bem assim”. Outro timbre além do error.',
  'arranhao-disco': 'Arranhão de disco que para (~1,1 s): interrupção, “pera aí”, mudança brusca de assunto.',
  'trombone-triste': 'Wah-wah descendente (~2,45 s) para fracasso cômico. Meme: no máximo 1 a cada 1–2 min.',
  'buzina-tripla': 'Buzina de ar em três toques (~1,85 s) para comemoração exagerada. Meme: no máximo 1 a cada 1–2 min.',
  'boing-elastico': 'Mola de desenho (~0,95 s): pulo, quique, objeto ou personagem que salta.',
  grilos: 'Silêncio constrangedor (~2,5 s, estéreo), depois de piada sem graça ou pergunta sem resposta.',
  'fanfarra-curta': 'Tá-dá curto (~1,45 s) para revelação, conquista ou apresentação.',
  'bip-censura': 'Bip de 1 kHz (0,8 s) cobrindo palavrão ou spoiler; corte o comprimento conforme a palavra.',
  'clang-metal': 'Pancada metálica (~1,8 s): espada, armadura, objeto de metal ou golpe seco de efeito.',
  registradora: 'Caixa registradora (~1,25 s) para dinheiro, bilheteria, orçamento ou lucro.',
  'stinger-suspense': 'Golpe dramático dissonante (~2,5 s, estéreo) para revelação sombria ou reviravolta.',
  swipe: 'Passagem de dedo na tela (~0,42 s, esquerda para direita): troca de card, lista ou tela.',
  'moeda-8bit': 'Moeda de jogo retrô (~0,6 s): ponto ganho, acerto, item coletado.',
  'game-over-8bit': 'Fim de jogo retrô (~1,65 s): derrota, plano que deu errado.',
  'laser-8bit': 'Disparo de laser retrô (~0,32 s): tiro, raio, ataque de energia em tom de jogo.',
  'riser-reverso': 'Prato invertido que cresce até o corte; comece ~2,9 s antes da revelação.',
  glitch: 'Erro, “não é bem assim”.',
  error: 'Erro, “não é bem assim”.',
  clique: 'Caixinha de inscrição ou like sendo clicada.',
  sino: 'Sininho, notificação, “acertou”. Meme: no máximo 1 a cada 1–2 min.',
  explosao: 'Revelação enorme. Meme: no máximo 1 a cada 1–2 min.',
  tapa: 'Piada física, correção seca.',
  'tapa-eco': 'Tapa de meme, com eco. No máximo 1 a cada 1–2 min.',
};

const SFX_ORIGIN = new Set(['clique', 'sino', 'explosao', 'tapa', 'tapa-eco', 'whoosh-rapido', 'whoosh-lento', 'pop', 'whoosh', 'swish', 'camera', 'sub', 'impact']);
/** Sons escolhidos pelo criador do canal (Pixabay gratuito e acervo próprio); ver licenses/THIRD_PARTY.md. */
const SFX_CREATOR = new Set(['ding', 'riser', 'riser-reverso', 'error', 'type']);
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Ficam fora das prévias da documentação as cenas que só fazem sentido com vídeo real (pausa, faixas tocando) ou com WebGL. */
const NO_PREVIEW = new Set([]);
const FILES = { font: { anton: 'fonts/Anton-Regular.ttf' } };

export const CAPTION_RULES = [
  'Short (9:16): legenda palavra a palavra o tempo todo, acima da interface do Shorts.',
  'Vídeo longo (16:9): legenda só no gancho dos primeiros segundos e nos apartes do personagem.',
];

export const SOUND_RULES = [
  'Um som por evento na tela; no máximo dois em camada (impact + sub).',
  'O mesmo som não repete em trocas seguidas.',
  'Perto da fala, volume entre 0,3 e 0,5; mais alto só em pausas e viradas.',
  'O render final sai sem metadados.',
];

/** Troca as referências `media:<id>` do exemplo por imagens de demonstração do kit (`demo0`…`demo2`; `demoRecorte` para o PNG recortado: `recorte`, `personagem`, `grupo`). */
const withDemoMedia = (value, state = { n: 0 }, key = '', parent = '') => {
  if (Array.isArray(value)) return value.map(item => withDemoMedia(item, state, key, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, withDemoMedia(item, state, name, key)]));
  // PNGs recortados: `recorte`, `personagem` e o `midia` de cada item de `personagens`.
  if (typeof value === 'string' && value.startsWith('media:')) return key === 'recorte' || key === 'personagem' || key === 'grupo' || /recorte/.test(value) || parent === 'personagem' || (parent === 'personagens' && key === 'midia') ? 'media:demoRecorte' : `media:demo${state.n++ % 3}`;
  return value;
};

/** Extras com `variantes` (caixinhas, onda sonora) aparecem como `extra:variante`, por cima de uma cena da obra em tela cheia. */
const EXTRA_HOST = { scene: 'evidencia', example: { midia: 'media:demo0', cheia: true, movimento: 'entrar', moldura: false } };
const extraPreviews = kit => Object.entries(kit.extras || {}).flatMap(([tipo, extra]) => Object.entries(extra?.variantes || {}).map(([name, variant]) => ({
  id: `${tipo}:${name}`, scene: EXTRA_HOST.scene, use: extra.regra || '', example: { ...withDemoMedia(EXTRA_HOST.example), extras: [{ tipo, ...withDemoMedia(variant.exemplo) }] }, ...(variant.previa?.segundos > 0 ? { seconds: Number(variant.previa.segundos) } : {}),
})));

/** Transições entre beats com `variantes` aparecem como `transicao:<variante>`: dois ou três beats do exemplo, contíguos. */
const transicaoPreviews = kit => Object.entries(kit.transicoes?.tipos || {}).flatMap(([, tipo]) => Object.entries(tipo?.variantes || {}).map(([name, variant]) => ({
  id: `transicao:${name}`, scene: 'transicao', use: variant.uso || tipo.uso || '', example: { beats: withDemoMedia(variant.exemplo?.beats || []) }, seconds: Number(variant.previa?.segundos) || (variant.exemplo?.beats || []).reduce((sum, beat) => sum + beat.duration, 0),
})));

/** Cards de post (KitPost, 1080×1080) como `post:<card>`: estáticos, com as mídias de demonstração do kit. */
const postPreviews = kit => Object.entries(kit.posts?.cards || {}).map(([id, card]) => ({ id, use: card.uso, props: card.props, example: withDemoMedia(card.exemplo) }));

/** Formato do pacote de personagem (catalogo.json + PNGs), para a Documentação mostrar em tabela e com um exemplo legível. */
const CHARACTER_FIELDS = [
  { campo: 'catalogo.json', tipo: 'arquivo', obrigatorio: true, uso: 'Fica na pasta do pacote (ou em poses/), junto dos PNGs das poses.' },
  { campo: 'nome', tipo: 'texto', obrigatorio: false, uso: 'Nome do personagem do projeto.' },
  { campo: 'tons', tipo: 'objeto', obrigatorio: false, uso: 'Cada tom da fala com a descrição de quando usá-lo.' },
  { campo: 'poses', tipo: 'objeto', obrigatorio: true, uso: 'Uma entrada por pose (de 1 a 80). A chave é o nome da pose, em minúsculas e com hífen.' },
  { campo: 'poses.<pose>.arquivos', tipo: 'lista de PNG', obrigatorio: true, uso: 'De 1 a 12 PNGs com fundo transparente. Com mais de um, o kit alterna entre eles (stop motion).' },
  { campo: 'poses.<pose>.gesto', tipo: 'texto', obrigatorio: false, uso: 'O que o personagem faz na pose. Orienta a escolha conforme a intenção da fala.' },
  { campo: 'poses.<pose>.olhos', tipo: 'texto', obrigatorio: false, uso: 'Para onde o personagem olha.' },
  { campo: 'poses.<pose>.tons', tipo: 'lista de tons', obrigatorio: false, uso: 'Tons da fala em que a pose combina.' },
  { campo: 'poses.<pose>.especial', tipo: 'verdadeiro/falso', obrigatorio: false, uso: 'Pose usada só quando o gatilho aparece na fala.' },
  { campo: 'poses.<pose>.gatilhos', tipo: 'lista de palavras', obrigatorio: false, uso: 'Palavras que liberam a pose especial.' },
];
const CHARACTER_EXAMPLE = {
  nome: 'Meu personagem',
  tons: { base: 'fala neutra, sem destaque', enfase: 'ponto que merece peso', piada: 'tirada de humor' },
  poses: {
    neutro: { arquivos: ['neutro-1.png', 'neutro-2.png'], gesto: 'braços cruzados, olhar firme', tons: ['base'] },
    apontando: { arquivos: ['apontando.png'], gesto: 'dedo em riste para a tela', tons: ['enfase'] },
    risada: { arquivos: ['risada.png'], gesto: 'mão na barriga, rindo', tons: ['piada'] },
    investigativo: { arquivos: ['investigativo.png'], gesto: 'lupa na mão', tons: ['enfase'], especial: true, gatilhos: ['pista'] },
  },
};
const characterDocs = poses => poses && { uso: poses.uso, pacote: poses.pacote, tons: poses.tons || [], campos: CHARACTER_FIELDS, exemplo: CHARACTER_EXAMPLE };

export class BrandDocs {
  constructor({ root = KIT_ROOT, kit = MOTION_KIT } = {}) { this.root = root; this.kit = kit; }

  async docs() {
    const sfx = await Promise.all((this.kit.sfx || []).map(async name => ({ name, use: SFX_USE[name] || '', origin: SFX_ORIGIN.has(name) ? 'CC0 (Freesound)' : SFX_CREATOR.has(name) ? 'Pixabay / acervo do criador' : 'Original (procedural)', available: await exists(path.join(this.root, 'sfx', `${name}.wav`)) })));
    return {
      schema: 'contentlab-brand-docs-v2',
      // Cada cena entra uma vez; as variantes (`variantes` no catálogo: outro modo da mesma cena) entram como `cena:variante`.
      scenes: [...Object.entries(this.kit.cenas || {}).flatMap(([id, scene]) => [[id, scene, id], ...Object.entries(scene.variantes || {}).map(([name, variant]) => [`${id}:${name}`, variant, id])]).map(([id, scene, component]) => ({ id, ...(component !== id ? { scene: component } : {}), use: scene.uso, ...(NO_PREVIEW.has(component) || !scene.exemplo ? {} : { example: withDemoMedia(scene.exemplo) }), ...(scene.previa?.segundos > 0 ? { seconds: Number(scene.previa.segundos) } : {}) })), ...extraPreviews(this.kit), ...transicaoPreviews(this.kit)],
      posts: postPreviews(this.kit),
      postRules: this.kit.posts?.regras || [],
      moods: this.kit.humores || [],
      backgrounds: this.kit.fundos || [],
      colors: ['amarelo', 'vermelho', 'azul', 'branco', 'tinta'],
      rules: this.kit.regras || [],
      captions: CAPTION_RULES,
      sound: SOUND_RULES,
      sfx,
      character: characterDocs(this.kit.poses) || null,
    };
  }

  /** Só nomes do catálogo, validados por regex; o caminho nunca vem do cliente. */
  async file({ kind, name }) {
    const value = String(name || '');
    if (!NAME.test(value)) throw new Error('Nome de arquivo inválido');
    let file;
    if (kind === 'sfx') {
      if (!(this.kit.sfx || []).includes(value)) throw new Error('Som fora do catálogo do kit');
      file = path.join(this.root, 'sfx', `${value}.wav`);
    } else if (kind === 'font' && FILES.font[value]) file = path.join(this.root, FILES.font[value]);
    else throw new Error('Tipo de arquivo inválido');
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) throw new Error('Arquivo do kit não encontrado em assets/kit');
    return { file, size: info.size, contentType: kind === 'sfx' ? 'audio/wav' : 'font/ttf' };
  }
}

async function exists(file) { return Boolean((await stat(file).catch(() => null))?.isFile()); }
