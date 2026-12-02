import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App.jsx';
import { PostsScreen } from './PostsScreen.jsx';
import { PostEditor } from './PostEditor.jsx';
import { prune, withDefaults } from './post-types.js';
import { localApi } from './local-api.js';
vi.mock('./KitPreview.jsx', () => ({ ScenePlayer: () => null, BackgroundPlayer: () => null, PostPreview: () => null }));
vi.mock('./local-api.js', () => ({ OFFLINE_EVENT: 'contentlab:connection', localApi: {
  listProjects: vi.fn(), openProject: vi.fn(), googleStatus: vi.fn(async () => ({ connected: false })), setupStatus: vi.fn(async () => ({ onboarding: { completedAt: 'now' }, essentialsReady: true, items: [] })),
  postList: vi.fn(), postGet: vi.fn(), postCreate: vi.fn(), postSave: vi.fn(), postDelete: vi.fn(), postReveal: vi.fn(), postGenerate: vi.fn(), postMediaImport: vi.fn(), postMediaRemove: vi.fn(), postUpload: vi.fn(), chooseMedia: vi.fn(),
} }));

const summary = (extra = {}) => ({ id: 'quiz-batman', name: 'Quiz do Batman', tipo: 'quiz', updatedAt: '2026-12-02T10:00:00Z', mediaCount: 2, generatedCount: 0, stale: false, cover: null, link: null, ...extra });
const media = [{ id: 'img_a', name: 'batman.png', url: '/m/a', rights: 'owned', metadata: { width: 800, height: 450 } }, { id: 'img_b', name: 'joker.png', url: '/m/b', rights: 'pending', metadata: { width: 800, height: 450 } }];
const detail = (extra = {}) => ({ ...summary(), conteudo: {}, media, generated: null, legendaTexto: '', outputPath: '/dados/posts/quiz-batman/output', ...extra });
const generated = { at: '2026-12-02T10:05:00Z', tipo: 'quiz', legenda: true, previas: [], pacotes: [
  { nome: 'YouTube (nativo)', pasta: 'pacote-youtube', arquivos: [{ name: 'pacote-youtube/pergunta.png', url: '/f/yt-pergunta' }, { name: 'pacote-youtube/opcao-A.png', url: '/f/yt-a' }] },
  { nome: 'Instagram e Facebook (imagens)', pasta: 'pacote-instagram-facebook', arquivos: [{ name: 'pacote-instagram-facebook/01-pergunta.png', url: '/f/ig-1' }] }] };

beforeEach(() => { vi.clearAllMocks(); localApi.listProjects.mockResolvedValue({ projects: [{ path: '/p/batman', title: 'Vídeo do Batman', status: 'ready' }] }); localApi.postList.mockResolvedValue({ posts: [], directory: '/dados/posts' }); });
afterEach(cleanup);

test('a barra lateral tem a aba Posts ao lado de Projetos, com lista vazia e criação de post', async () => {
  render(<App/>);
  const nav = screen.getByRole('navigation', { name: 'Principal' }); const buttons = within(nav).getAllByRole('button').map(button => button.textContent.trim());
  expect(buttons.slice(0, 2)).toEqual(['Projetos', 'Posts']);
  fireEvent.click(within(nav).getByRole('button', { name: 'Posts' }));
  expect(await screen.findByRole('heading', { name: 'Posts', level: 1 })).toBeInTheDocument();
  expect(await screen.findByText('Nenhum post ainda.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Posts' })).toHaveAttribute('aria-current', 'page');
  localApi.postCreate.mockResolvedValue(detail()); localApi.postGet.mockResolvedValue(detail());
  fireEvent.click(screen.getByRole('button', { name: /Novo post/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Novo post' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Criar post' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Dê um nome ao post');
  expect(localApi.postCreate).not.toHaveBeenCalled();
  fireEvent.change(within(dialog).getByLabelText('Nome'), { target: { value: 'Quiz do Batman' } });
  fireEvent.click(within(dialog).getByRole('radio', { name: /Quiz/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Criar post' }));
  await waitFor(() => expect(localApi.postCreate).toHaveBeenCalledWith({ name: 'Quiz do Batman', tipo: 'quiz' }));
  expect(await screen.findByRole('heading', { name: 'Quiz do Batman', level: 1 })).toBeInTheDocument();
});

test('lista os posts, renomeia e só apaga depois da confirmação', async () => {
  let posts = [summary({ stale: true, generatedCount: 6 }), summary({ id: 'carrossel', name: 'Carrossel um', tipo: 'carrossel' })];
  localApi.postList.mockImplementation(async () => ({ posts, directory: '/dados/posts' }));
  localApi.postSave.mockImplementation(async ({ id, name }) => { posts = posts.map(post => (post.id === id ? { ...post, name } : post)); return detail({ name }); });
  localApi.postDelete.mockImplementation(async id => { posts = posts.filter(post => post.id !== id); return { id, deleted: true }; });
  render(<PostsScreen/>);
  expect(await screen.findByRole('button', { name: 'Abrir Quiz do Batman' })).toBeInTheDocument();
  expect(screen.getByText('Mudou depois da geração')).toBeInTheDocument(); expect(screen.getByText(/6 cards gerados/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Renomear Carrossel um' }));
  const rename = await screen.findByRole('dialog', { name: 'Renomear post' });
  fireEvent.change(within(rename).getByLabelText('Nome'), { target: { value: 'Carrossel dois' } }); fireEvent.click(within(rename).getByRole('button', { name: 'Renomear' }));
  await waitFor(() => expect(localApi.postSave).toHaveBeenCalledWith({ id: 'carrossel', name: 'Carrossel dois' }));
  expect(await screen.findByRole('button', { name: 'Abrir Carrossel dois' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Apagar Carrossel dois' }));
  const confirm = await screen.findByRole('alertdialog', { name: 'Apagar post' }); expect(localApi.postDelete).not.toHaveBeenCalled();
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancelar' })); expect(localApi.postDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Apagar Carrossel dois' }));
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Apagar post' })).getByRole('button', { name: 'Mover para a lixeira' }));
  await waitFor(() => expect(localApi.postDelete).toHaveBeenCalledWith('carrossel'));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Abrir Carrossel dois' })).not.toBeInTheDocument());
  expect(screen.getByRole('status')).toHaveTextContent('movido para a lixeira');
});

test('quiz: formulário com respostas e imagem por resposta, salva o rascunho limpo, gera e mostra os dois pacotes rotulados', async () => {
  localApi.postGet.mockResolvedValue(detail()); localApi.postSave.mockImplementation(async input => detail({ ...input }));
  render(<PostEditor id="quiz-batman" onBack={() => {}} onMissing={() => {}}/>);
  expect(await screen.findByRole('heading', { name: 'Quiz do Batman', level: 1 })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: /Quiz/ })).toBeChecked();
  expect(screen.getAllByRole('radio', { name: 'Resposta certa' })).toHaveLength(2);
  fireEvent.change(screen.getByRole('textbox', { name: /^Pergunta/ }), { target: { value: 'Quem criou o Batman?' } });
  fireEvent.change(screen.getByRole('textbox', { name: /^Resposta A/ }), { target: { value: 'Bob Kane' } }); fireEvent.change(screen.getByRole('textbox', { name: /^Resposta B/ }), { target: { value: 'Stan Lee' } });
  fireEvent.change(screen.getByLabelText(/Imagem da resposta A/), { target: { value: 'img_a' } });
  expect(screen.getByAltText('Prévia: batman.png')).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('radio', { name: 'Resposta certa' })[0]);
  fireEvent.change(screen.getByRole('textbox', { name: /^Gabarito/ }), { target: { value: 'Bob Kane, em 1939.' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /card de gabarito/ }));
  fireEvent.change(screen.getByRole('textbox', { name: /^Legenda/ }), { target: { value: 'Comenta' } }); fireEvent.change(screen.getByRole('textbox', { name: /^Hashtags/ }), { target: { value: '#quiz, batman ' } });
  fireEvent.change(screen.getByLabelText('Cor do neon'), { target: { value: 'azul' } });
  await waitFor(() => expect(localApi.postSave).toHaveBeenCalled(), { timeout: 3000 });
  localApi.postGenerate.mockResolvedValue({ post: detail({ generated, generatedCount: 3, legendaTexto: 'Comenta\n\n#quiz #batman' }) });
  fireEvent.click(screen.getByRole('button', { name: /Gerar post/ }));
  expect(await screen.findByRole('heading', { name: 'YouTube (nativo)' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Instagram e Facebook (imagens)' })).toBeInTheDocument();
  const last = localApi.postSave.mock.calls.at(-1)[0];
  expect(last).toEqual({ id: 'quiz-batman', tipo: 'quiz', conteudo: { pergunta: 'Quem criou o Batman?', opcoes: [{ texto: 'Bob Kane', midia: 'img_a', correta: true }, { texto: 'Stan Lee', correta: false }], gabarito: 'Bob Kane, em 1939.', gabaritoCard: true, legenda: 'Comenta', hashtags: ['quiz', 'batman'], tom: 'azul' } });
  expect(localApi.postGenerate).toHaveBeenCalledWith('quiz-batman');
  expect(screen.getByAltText('Prévia pacote-youtube/pergunta.png')).toHaveAttribute('src', expect.stringContaining('/f/yt-pergunta'));
  expect(screen.getAllByRole('link', { name: /em tamanho real/ })).toHaveLength(3);
});

test('geração com erro mostra o aviso; copiar legenda e abrir a pasta usam as ações do post', async () => {
  localApi.postGet.mockResolvedValue(detail({ conteudo: { pergunta: 'x?', opcoes: [{ texto: 'a', midia: 'img_b', correta: true }, { texto: 'b' }] }, generated, stale: true, legendaTexto: 'Legenda pronta #quiz' }));
  localApi.postGenerate.mockRejectedValue(Object.assign(new Error('Confirme os direitos antes de usar: img_b'), { code: 'RIGHTS_PENDING' }));
  const writeText = vi.fn(async () => {}); Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  render(<PostEditor id="quiz-batman" onBack={() => {}} onMissing={() => {}}/>);
  expect(await screen.findByText(/O conteúdo mudou depois desta geração/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Gerar de novo/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Confirme os direitos antes de usar: img_b');
  expect(screen.getByRole('button', { name: /Gerar de novo/ })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: /Copiar legenda/ })); await waitFor(() => expect(writeText).toHaveBeenCalledWith('Legenda pronta #quiz'));
  expect(await screen.findByText('Legenda copiada.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Abrir pasta dos arquivos/ })); await waitFor(() => expect(localApi.postReveal).toHaveBeenCalledWith('quiz-batman', 'output'));
});

test('biblioteca: importa do computador com os direitos escolhidos, altera direitos e remove com confirmação; carrossel e divulgação têm seus campos', async () => {
  localApi.postGet.mockResolvedValue(detail({ tipo: 'carrossel', conteudo: {} }));
  localApi.chooseMedia.mockResolvedValue({ paths: ['/pc/um.png', '/pc/dois.jpg'] });
  localApi.postMediaImport.mockResolvedValue({ ...detail({ tipo: 'carrossel' }), results: [{ status: 'imported' }, { source: '/pc/dois.jpg', status: 'failed', error: 'Formato não suportado' }], imported: 1, updated: 0, duplicates: 0, failed: 1 });
  localApi.postSave.mockImplementation(async input => detail({ tipo: 'carrossel', ...input }));
  localApi.postMediaRemove.mockResolvedValue({ ...detail({ tipo: 'carrossel', media: [media[1]] }), detached: 0 });
  render(<PostEditor id="quiz-batman" onBack={() => {}} onMissing={() => {}}/>);
  expect(await screen.findByRole('heading', { name: /Card 1 · Capa/ })).toBeInTheDocument(); expect(screen.getByRole('heading', { name: /Card 2 · Conteúdo/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Adicionar card$/ })); expect(await screen.findByRole('heading', { name: /Card 3/ })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Direitos das novas imagens/), { target: { value: 'owned' } });
  fireEvent.click(screen.getByRole('button', { name: /Importar do computador/ }));
  await waitFor(() => expect(localApi.postMediaImport).toHaveBeenCalledWith({ id: 'quiz-batman', sources: ['/pc/um.png', '/pc/dois.jpg'], rights: 'owned' }));
  expect(await screen.findByText(/dois.jpg: Formato não suportado/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Direitos de joker.png'), { target: { value: 'licensed' } });
  await waitFor(() => expect(localApi.postSave).toHaveBeenCalledWith({ id: 'quiz-batman', mediaRights: { img_b: 'licensed' } }));
  fireEvent.click(screen.getByRole('button', { name: 'Remover joker.png' }));
  expect(localApi.postMediaRemove).not.toHaveBeenCalled();
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Remover imagem' })).getByRole('button', { name: 'Remover' }));
  await waitFor(() => expect(localApi.postMediaRemove).toHaveBeenCalledWith({ id: 'quiz-batman', mediaId: 'img_b' }));
  fireEvent.click(screen.getByRole('radio', { name: /Divulgação de vídeo/ }));
  expect(screen.getByRole('heading', { name: 'Divulgação do vídeo' })).toBeInTheDocument(); expect(screen.getByRole('textbox', { name: /^Título do post/ })).toBeInTheDocument();
});

test('vínculo opcional com projeto de vídeo e importação de mídia de um projeto', async () => {
  localApi.postGet.mockResolvedValue(detail());
  localApi.postSave.mockImplementation(async input => detail({ link: input.link ? { path: input.link.path, title: 'Vídeo do Batman' } : null }));
  localApi.openProject.mockResolvedValue({ project: { media: [{ id: 'cena-1', kind: 'image', name: 'cena.png' }, { id: 'v1', kind: 'video', name: 'clip.mp4' }] } });
  localApi.postMediaImport.mockResolvedValue({ ...detail(), results: [], imported: 1, updated: 0, duplicates: 0, failed: 0 });
  render(<PostEditor id="quiz-batman" onBack={() => {}} onMissing={() => {}}/>);
  const link = await screen.findByLabelText('Projeto'); expect(screen.getByText(/O post existe sem vídeo/)).toBeInTheDocument();
  await waitFor(() => expect(within(link).getByRole('option', { name: 'Vídeo do Batman' })).toBeInTheDocument());
  fireEvent.change(link, { target: { value: '/p/batman' } });
  await waitFor(() => expect(localApi.postSave).toHaveBeenCalledWith({ id: 'quiz-batman', link: { path: '/p/batman' } }));
  fireEvent.click(screen.getByRole('button', { name: /Usar mídia de um projeto/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Usar mídia de um projeto' });
  fireEvent.change(within(dialog).getByLabelText('Projeto'), { target: { value: '/p/batman' } });
  expect(await within(dialog).findByRole('checkbox', { name: /cena.png/ })).toBeInTheDocument(); expect(within(dialog).queryByText('clip.mp4')).not.toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Copiar imagens' })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /cena.png/ })); fireEvent.click(within(dialog).getByRole('button', { name: 'Copiar 1 imagem' }));
  await waitFor(() => expect(localApi.postMediaImport).toHaveBeenCalledWith({ id: 'quiz-batman', fromProject: { path: '/p/batman', mediaIds: ['cena-1'] } }));
});

test('prune tira campos vazios mas mantém cards e opções por preencher; withDefaults semeia o formulário', () => {
  expect(prune({ titulo: ' ', tom: '', cards: [{ titulo: 'A', itens: ['x', ' ', ''] }, {}], opcoes: [{ texto: 'a', correta: false }], video: { midia: '' }, gabaritoCard: false })).toEqual({ cards: [{ titulo: 'A', itens: ['x'] }, {}], opcoes: [{ texto: 'a', correta: false }], gabaritoCard: false });
  expect(withDefaults('quiz', {}).opcoes).toHaveLength(2); expect(withDefaults('carrossel', { cards: [{ titulo: 'a' }] }).cards).toHaveLength(2); expect(withDefaults('divulgacao', {})).toEqual({});
});
