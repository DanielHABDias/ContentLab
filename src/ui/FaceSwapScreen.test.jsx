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
  faceSwapInstall: vi.fn(), setupResume: vi.fn(), faceSwapSelect: vi.fn(), faceSwapMediaUrl: id => `/api/v1/face-swap/media?job=${id}`, faceSwapStatus: vi.fn(), faceSwapConfigure: vi.fn(), faceSwapStart: vi.fn(), faceSwapReveal: vi.fn(),
  processingQueue: vi.fn(), chooseMedia: vi.fn(), chooseDirectory: vi.fn(), cancelProcessingJob: vi.fn(),
} }));
const profiles = [
  { id: 'hyperswap-1a', level: 'Médio', name: 'HyperSwap 1a', description: 'Rostos bem visíveis', available: true },
  { id: 'hyperswap-1a-xseg', level: 'Avançado', name: 'HyperSwap 1a + XSeg', description: 'Máscara de oclusão', available: true },
  { id: 'hyperswap-1a-512', level: 'Alta qualidade', name: 'HyperSwap 1a 512 + XSeg', available: false, issue: 'Peso XSeg ausente' },
];
const config = { outputDirectory: '/fixture/Downloads', ready: true, modelId: 'hyperswap-1a', profiles };
beforeEach(() => { vi.clearAllMocks(); localApi.faceSwapStatus.mockResolvedValue(config); localApi.processingQueue.mockResolvedValue({ jobs: [] }); });
test('user entry: sidebar opens independent tab, selects paths through native API, previews media and submits without a confirmation field', async () => {
  render(<App/>);
  fireEvent.click(screen.getByRole('button', { name: 'Troca de rosto' }));
  expect(await screen.findByRole('heading', { name: 'Troca de rosto', level: 1 })).toBeInTheDocument();
  const submit = screen.getByRole('button', { name: /Enviar troca de rosto/ }); expect(submit).toBeDisabled();
  await waitFor(() => expect(screen.getByText('/fixture/Downloads')).toBeInTheDocument());
  localApi.faceSwapSelect.mockResolvedValueOnce({ id: 'photo', path: '/fixture/photo.png', url: '/api/v1/face-swap/media?selection=photo' }).mockResolvedValueOnce({ id: 'video', path: '/fixture/video.mp4', url: '/api/v1/face-swap/media?selection=video' });
  fireEvent.click(screen.getByRole('button', { name: 'Escolher foto' })); await screen.findByText('/fixture/photo.png');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Escolher vídeo' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Escolher vídeo' })); await screen.findByText('/fixture/video.mp4');
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.getByAltText('Foto de origem selecionada')).toHaveAttribute('src', '/api/v1/face-swap/media?selection=photo');
  expect(screen.getByLabelText('Vídeo de entrada selecionado')).toHaveAttribute('controls');
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit); await screen.findByRole('status');
  await waitFor(() => expect(localApi.faceSwapStart).toHaveBeenCalledWith({ sourceId: 'photo', targetId: 'video', filename: undefined, outputDirectory: '/fixture/Downloads', modelId: 'hyperswap-1a' }));
  expect(screen.getByText(/Trabalho enviado à fila/)).toBeInTheDocument();
});
test('previews an unavailable profile, explains its issue and blocks sending even with both inputs', async () => {
  localApi.faceSwapConfigure.mockResolvedValue({ ...config, modelId: 'hyperswap-1a-xseg' });
  localApi.faceSwapSelect.mockResolvedValueOnce({ id: 'photo', path: '/fixture/photo.png', url: '/photo' }).mockResolvedValueOnce({ id: 'video', path: '/fixture/video.mp4', url: '/video' });
  render(<FaceSwapScreen onOpenQueue={vi.fn()}/>);
  const blocked = await screen.findByRole('button', { name: 'HyperSwap 1a 512 + XSeg, Alta qualidade' });
  expect(blocked).toBeEnabled();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Escolher Python' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Escolher foto' })); await screen.findByText('/fixture/photo.png');
  fireEvent.click(screen.getByRole('button', { name: 'Escolher vídeo' })); await screen.findByText('/fixture/video.mp4');
  const send = screen.getByRole('button', { name: /Enviar troca de rosto/ });
  expect(send).toBeEnabled();
  fireEvent.click(blocked);
  expect(blocked).toHaveAttribute('aria-pressed', 'true');
  expect(send).toBeDisabled();
  expect(send).toHaveAccessibleDescription('Peso XSeg ausente');
  expect(localApi.faceSwapConfigure).not.toHaveBeenCalled();
  fireEvent.submit(send.closest('form'));
  expect(localApi.faceSwapStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'HyperSwap 1a + XSeg, Avançado' }));
  expect(await screen.findByText('Máscara de oclusão')).toBeVisible();
  expect(localApi.faceSwapConfigure).toHaveBeenCalledWith({ modelId: 'hyperswap-1a-xseg' });
  await waitFor(() => expect(send).toBeEnabled());
});
test('native dialog cancellation preserves paths; destination persists and server errors remain visible', async () => {
  render(<FaceSwapScreen onOpenQueue={vi.fn()}/>); await screen.findByText('/fixture/Downloads');
  localApi.faceSwapSelect.mockResolvedValue({ id: null, path: null }); fireEvent.click(screen.getByRole('button', { name: 'Escolher foto' }));
  await waitFor(() => expect(localApi.faceSwapSelect).toHaveBeenCalled()); expect(screen.getByText('Nenhuma foto selecionada')).toBeInTheDocument();
  localApi.chooseDirectory.mockResolvedValue({ path: '/fixture/exports' }); localApi.faceSwapConfigure.mockResolvedValue({ ...config, outputDirectory: '/fixture/exports' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Alterar pasta' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Alterar pasta' })); await screen.findByText('/fixture/exports');
  expect(localApi.faceSwapConfigure).toHaveBeenCalledWith({ outputDirectory: '/fixture/exports' });
  localApi.faceSwapSelect.mockRejectedValue(new Error('Seletor indisponível'));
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

test('shows stage-specific measured frame bars and a local MP4 player for completed jobs', async () => {
  localApi.processingQueue.mockResolvedValue({ jobs: [
    { id: 'prepare', kind: 'face.swap', label: 'Preparando', state: 'running', progress: { stage: 'preparing', phase: 'Lendo timestamps', done: 0, total: null } },
    { id: 'frames', kind: 'face.swap', label: 'Composição', state: 'running', progress: { stage: 'processing', phase: 'Compondo rostos', done: 3, total: 10 } },
    { id: 'encode', kind: 'face.swap', label: 'Encoder', state: 'running', progress: { stage: 'encoding', phase: 'Codificando MP4', done: 7, total: 10 } },
    { id: 'result', kind: 'face.swap', label: 'Final', state: 'completed', output: '/fixture/result.mp4' },
  ] });
  render(<FaceSwapScreen onOpenQueue={vi.fn()}/>);
  const preparation = await screen.findByRole('progressbar', { name: 'Preparando vídeo' }); expect(preparation).not.toHaveAttribute('value');
  expect(screen.getByRole('progressbar', { name: 'Quadros · Processamento' })).toHaveAttribute('value', '3');
  expect(screen.getByRole('progressbar', { name: 'Quadros · Codificação' })).toHaveAttribute('value', '7');
  expect(screen.getByText('3 / 10 quadros')).toBeInTheDocument();
  const player = screen.getByLabelText('Resultado de Final'); expect(player).toHaveAttribute('controls'); expect(player).toHaveAttribute('src', '/api/v1/face-swap/media?job=result');
});

test('unavailable card installs on demand, shows failure and retries without enabling submission', async () => {
  const blocked = { ...profiles[2], installable: true, missingModels: ['xseg_1.onnx'] };
  localApi.faceSwapStatus.mockResolvedValue({ ...config, profiles: [...profiles.slice(0, 2), blocked], installJobs: [] });
  localApi.faceSwapInstall.mockImplementation(async () => {
    localApi.faceSwapStatus.mockResolvedValue({ ...config, profiles: [...profiles.slice(0, 2), blocked], installJobs: [{ id: 'setup_fixture', itemId: 'face-xseg_1', label: 'XSeg', state: 'failed', phase: 'Falhou', error: 'SHA-256 inválido', total: 100, received: 100 }] });
  });
  render(<FaceSwapScreen/>);
  fireEvent.click(await screen.findByRole('button', { name: 'HyperSwap 1a 512 + XSeg, Alta qualidade' }));
  fireEvent.click(screen.getByRole('button', { name: 'Baixar e instalar' }));
  expect(await screen.findByText(/SHA-256 inválido/)).toBeVisible();
  expect(localApi.faceSwapInstall).toHaveBeenCalledWith({ modelId: 'hyperswap-1a-512' });
  expect(screen.getByRole('button', { name: /Enviar troca de rosto/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
  await waitFor(() => expect(localApi.setupResume).toHaveBeenCalledWith({ jobId: 'setup_fixture' }));
});
