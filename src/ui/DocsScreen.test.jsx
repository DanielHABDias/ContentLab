import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DocsScreen } from './DocsScreen.jsx';
import { localApi } from './local-api.js';

vi.mock('./local-api.js', () => ({ localApi: { brandDocs: vi.fn(), brandFileUrl: vi.fn() } }));
vi.mock('./KitPreview.jsx', () => ({ ScenePlayer: () => <div>Scene</div>, BackgroundPlayer: ({kind, playing}) => <div data-testid="background" data-playing={playing ? 'true' : 'false'}>{kind}</div> }));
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
