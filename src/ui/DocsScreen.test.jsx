import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DocsScreen } from './DocsScreen.jsx';
import { localApi } from './local-api.js';

vi.mock('./local-api.js', () => ({ localApi: { brandDocs: vi.fn(), brandFileUrl: vi.fn() } }));
vi.mock('./KitPreview.jsx', () => ({ ScenePlayer: () => <div>Scene</div>, PostPreview: ({ props }) => <div data-testid="post-preview">{props.titulo}</div>, BackgroundPlayer: ({kind, playing}) => <div data-testid="background" data-playing={playing ? 'true' : 'false'}>{kind}</div> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

test('background gallery stays still until requested, allows just one animation, and keeps Half-Tone naming', async () => {
  localApi.brandDocs.mockResolvedValue({ scenes: [], moods: [], backgrounds: ['papel', 'papel-dobras', 'halftone'], colors: [], captions: [], sound: [], sfx: [], rules: [] });
  render(<DocsScreen onBack={() => {}}/>);
  await waitFor(() => expect(screen.getAllByTestId('background')).toHaveLength(3));
  const playing = () => screen.getAllByTestId('background').filter(el => el.dataset.playing === 'true').map(el=>el.textContent);
  expect(playing()).toEqual([]);
  expect(screen.getByText('Half-Tone')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Animar fundo papel' })); expect(playing()).toEqual(['papel']);
  fireEvent.click(screen.getByRole('button', { name: 'Animar fundo papel-dobras' })); expect(playing()).toEqual(['papel-dobras']);
  fireEvent.click(screen.getByRole('button', { name: 'Pausar fundo papel-dobras' })); expect(playing()).toEqual([]);
});

test('a lista de cenas mostra só a descrição da cena escolhida, com busca e formato da prévia', async () => {
  localApi.brandDocs.mockResolvedValue({ scenes: [{ id: 'titulo', use: 'Palavra gigante na virada.', example: { palavras: ['A'] } }, { id: 'lista', use: 'Itens que entram um a um.', example: { itens: ['x'] } }, { id: 'telafinal', use: 'Fecha o vídeo.' }], moods: [], backgrounds: [], colors: [], captions: [], sound: [], sfx: [], rules: [] });
  render(<DocsScreen onBack={() => {}}/>);
  expect(await screen.findByText('Palavra gigante na virada.')).toBeInTheDocument();
  expect(screen.queryByText('Itens que entram um a um.')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'lista' }));
  expect(screen.getByText('Itens que entram um a um.')).toBeInTheDocument();
  expect(screen.queryByText('Palavra gigante na virada.')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /telafinal/ }));
  expect(screen.getByText('Esta cena não tem prévia ao vivo.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Buscar cena'), { target: { value: 'lis' } });
  expect(screen.queryByRole('button', { name: 'titulo' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '9:16 Short' }));
  expect(screen.getByRole('button', { name: '9:16 Short' })).toHaveAttribute('aria-pressed', 'true');
});

const emptyDocs = { scenes: [], moods: [], backgrounds: [], colors: [], captions: [], sound: [], sfx: [], rules: [] };

test('cards de post começam recolhidos e expandem com botão acessível (aria-expanded)', async () => {
  localApi.brandDocs.mockResolvedValue({ ...emptyDocs, posts: [{ id: 'capa', use: 'Capa do carrossel com gancho gigante. Decide se a pessoa desliza.', props: { titulo: 'gancho em *neon*', tom: 'amarelo | azul' }, example: { card: 'capa', titulo: 'Exemplo' } }, { id: 'lista', use: 'Itens em lista.', props: {}, example: { card: 'lista', titulo: 'Lista' } }], postRules: ['Regra A.'] });
  render(<DocsScreen onBack={() => {}}/>);
  const toggle = await screen.findByRole('button', { name: 'capa' });
  expect(screen.queryByText('Regra A.')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Regras dos posts (1)' }));
  expect(screen.getByText('Regra A.')).toBeInTheDocument();
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByText('Capa do carrossel com gancho gigante.')).toBeInTheDocument();
  expect(screen.queryByText('Prop')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Capa do carrossel com gancho gigante. Decide se a pessoa desliza.')).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Prop' })).toBeInTheDocument();
  expect(screen.getByText('gancho em *neon*')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'lista' })).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(screen.getByRole('button', { name: 'Expandir todos' }));
  expect(screen.getByRole('button', { name: 'lista' })).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Recolher todos' }));
  expect(screen.getByRole('button', { name: 'capa' })).toHaveAttribute('aria-expanded', 'false');
});

test('pacote de personagem aparece em tabelas e o JSON de exemplo fica recolhido e indentado', async () => {
  localApi.brandDocs.mockResolvedValue({ ...emptyDocs, character: { uso: 'Stop motion conforme o gesto.', pacote: 'pasta com os PNGs das poses e catalogo.json ({ tons: {} }), importada no projeto com character_import', tons: ['base', 'enfase'], campos: [{ campo: 'poses', tipo: 'objeto', obrigatorio: true, uso: 'Uma entrada por pose.' }], exemplo: { nome: 'Meu personagem', poses: { neutro: { arquivos: ['neutro.png'], gesto: 'braços cruzados', tons: ['base'] } } } } });
  render(<DocsScreen onBack={() => {}}/>);
  expect(await screen.findByRole('heading', { name: 'Pacote de personagem' })).toBeInTheDocument();
  expect(screen.getByText('Uma entrada por pose.')).toBeInTheDocument();
  expect(screen.getByRole('rowheader', { name: /neutro/ })).toBeInTheDocument();
  expect(screen.getByText('braços cruzados')).toBeInTheDocument();
  expect(document.body.textContent).not.toContain('{ tons');
  const toggle = screen.getByRole('button', { name: 'Ver catalogo.json de exemplo' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelector('pre')).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(document.querySelector('pre code').textContent).toContain('\n  "nome": "Meu personagem"');
});
