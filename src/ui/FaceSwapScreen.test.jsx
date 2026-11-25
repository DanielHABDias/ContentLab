import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { App } from './App.jsx';
import { FaceSwapScreen } from './FaceSwapScreen.jsx';
import { QueueScreen } from './QueueScreen.jsx';
import { localApi } from './local-api.js';
vi.mock('./KitPreview.jsx', () => ({ ScenePlayer: () => null, BackgroundPlayer: () => null }));
vi.mock('./local-api.js', () => ({ OFFLINE_EVENT: 'contentlab:connection', localApi: {
  listProjects: vi.fn(async () => ({ projects: [] })), googleStatus: vi.fn(async () => ({ connected: false })),
  setupStatus: vi.fn(async () => ({ onboarding: { completedAt: 'now' }, essentialsReady: true, items: [] })),
  faceSwapStatus: vi.fn(), faceSwapConfigure: vi.fn(), faceSwapStart: vi.fn(), faceSwapReveal: vi.fn(),
  processingQueue: vi.fn(), chooseMedia: vi.fn(), chooseDirectory: vi.fn(), cancelProcessingJob: vi.fn(),
} }));
const config = { installation: '/fixture/FaceFusion', outputDirectory: '/fixture/Downloads', ready: true };
beforeEach(() => { vi.clearAllMocks(); localApi.faceSwapStatus.mockResolvedValue(config); localApi.processingQueue.mockResolvedValue({ jobs: [] }); });
test('user entry: sidebar opens independent tab, selects paths through native API, consents and submits', async () => {
  render(<App/>);
  fireEvent.click(screen.getByRole('button', { name: 'Troca de rosto' }));
  expect(await screen.findByRole('heading', { name: 'Troca de rosto', level: 1 })).toBeInTheDocument();
  const submit = screen.getByRole('button', { name: /Enviar troca de rosto/ }); expect(submit).toBeDisabled();
  await waitFor(() => expect(screen.getByText('/fixture/Downloads')).toBeInTheDocument());
  localApi.chooseMedia.mockResolvedValueOnce({ path: '/fixture/photo.png' }).mockResolvedValueOnce({ path: '/fixture/video.mp4' });
  fireEvent.click(screen.getByRole('button', { name: 'Escolher foto' })); await screen.findByText('/fixture/photo.png');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Escolher vídeo' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Escolher vídeo' })); await screen.findByText('/fixture/video.mp4');
  await waitFor(() => expect(screen.getByRole('checkbox')).toBeEnabled());
  fireEvent.click(screen.getByRole('checkbox')); await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit); await screen.findByRole('status');
  await waitFor(() => expect(localApi.faceSwapStart).toHaveBeenCalledWith({ source: '/fixture/photo.png', target: '/fixture/video.mp4', authorized: true, filename: undefined, outputDirectory: '/fixture/Downloads' }));
  expect(screen.getByText(/Trabalho enviado à fila/)).toBeInTheDocument();
});
test('native dialog cancellation preserves paths; destination persists and server errors remain visible', async () => {
  render(<FaceSwapScreen onOpenQueue={vi.fn()}/>); await screen.findByText('/fixture/Downloads');
  localApi.chooseMedia.mockResolvedValue({ path: null }); fireEvent.click(screen.getByRole('button', { name: 'Escolher foto' }));
  await waitFor(() => expect(localApi.chooseMedia).toHaveBeenCalled()); expect(screen.getByText('Nenhuma foto selecionada')).toBeInTheDocument();
  localApi.chooseDirectory.mockResolvedValue({ path: '/fixture/exports' }); localApi.faceSwapConfigure.mockResolvedValue({ ...config, outputDirectory: '/fixture/exports' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Alterar pasta' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Alterar pasta' })); await screen.findByText('/fixture/exports');
  expect(localApi.faceSwapConfigure).toHaveBeenCalledWith({ outputDirectory: '/fixture/exports' });
  localApi.chooseMedia.mockRejectedValue(new Error('Seletor indisponível'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Escolher foto' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Escolher foto' })); expect(await screen.findByRole('alert')).toHaveTextContent('Seletor indisponível');
});
test('queue distinguishes standalone jobs, displays failure/cancel states and reveals via the correct API', async () => {
  localApi.processingQueue.mockResolvedValue({ jobs: [
    { id: 'face_done', kind: 'face.swap', projectTitle: 'Troca de rosto', label: 'Resultado', state: 'completed', output: '/fixture/result.mp4' },
    { id: 'face_fail', kind: 'face.swap', projectTitle: 'Troca de rosto', label: 'Falha local', state: 'failed', error: 'Modelo ausente' },
    { id: 'face_cancel', kind: 'face.swap', projectTitle: 'Troca de rosto', label: 'Interrompido', state: 'cancelled' },
    { id: 'face_run', kind: 'face.swap', projectTitle: 'Troca de rosto', label: 'Processando', state: 'running', progress: { done: 30, total: 100, phase: 'CPU' } },
  ] });
  const open = vi.fn(); render(<QueueScreen onOpenProject={open}/>); await screen.findByText('Resultado');
  expect(screen.queryByRole('button', { name: /Abrir projeto/ })).not.toBeInTheDocument();
  expect(screen.getByText('Modelo ausente')).toBeInTheDocument(); expect(screen.getByText('Cancelado')).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '30');
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar arquivo' })); await waitFor(() => expect(localApi.faceSwapReveal).toHaveBeenCalledWith('face_done'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar trabalho' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar trabalho' })); await waitFor(() => expect(localApi.cancelProcessingJob).toHaveBeenCalledWith('face_run'));
});
