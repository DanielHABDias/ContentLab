import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { QueueScreen } from './QueueScreen.jsx';
import { localApi } from './local-api.js';
vi.mock('./local-api.js', () => ({ localApi: { processingQueue: vi.fn(), setQueueShutdown: vi.fn(), clearProcessingHistory: vi.fn(), cancelProcessingJob: vi.fn(), cancelProcessingQueue: vi.fn(), retryRender: vi.fn(), revealRender: vi.fn() } }));

test('shows mixed jobs, cancellation controls and clears only the finished history', async () => {
  const running = { id: 'render_one', kind: 'render', label: 'Render One', projectTitle: 'Vídeo um', projectPath: '/one', state: 'running', progress: .4 };
  const queued = { id: 'job_two', kind: 'transcription', label: 'Transcrição', projectTitle: 'Vídeo dois', projectPath: '/two', state: 'queued', queuePosition: 1 };
  const failed = { id: 'job_failed', kind: 'voice.generate', label: 'Voz', projectTitle: 'Vídeo três', state: 'failed', error: 'Falha na geração' };
  let jobs = [running, queued, failed]; localApi.processingQueue.mockImplementation(async () => ({ jobs }));
  localApi.clearProcessingHistory.mockImplementation(async () => { jobs = jobs.filter(job => ['queued', 'running'].includes(job.state)); });
  render(<QueueScreen onOpenProject={vi.fn()}/>);
  expect(await screen.findByText('Vídeo dois')).toBeInTheDocument(); expect(screen.getByText('Aguardando · posição 1')).toBeInTheDocument();
  expect(screen.getByText('Falha na geração')).toBeInTheDocument(); expect(screen.getAllByRole('button', { name: 'Cancelar trabalho' })).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Limpar histórico' }));
  await waitFor(() => expect(screen.queryByText('Falha na geração')).not.toBeInTheDocument());
  expect(screen.getByText('Vídeo um')).toBeInTheDocument(); expect(screen.getByText('Vídeo dois')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar todos' })); await waitFor(() => expect(localApi.cancelProcessingQueue).toHaveBeenCalledTimes(1));
});


test('checkbox is off by default, shows the countdown, and offers an explicit cancel', async () => {
  let shutdown = { enabled: false, supported: true, phase: 'off' };
  localApi.processingQueue.mockImplementation(async () => ({ jobs: [], shutdown }));
  localApi.setQueueShutdown.mockImplementation(async enabled => {
    shutdown = enabled ? { enabled: true, supported: true, phase: 'countdown', remainingSeconds: 298 } : { enabled: false, supported: true, phase: 'off' };
    return shutdown;
  });
  render(<QueueScreen onOpenProject={vi.fn()}/>);
  const checkbox = screen.getByRole('checkbox', { name: /Desligar o computador 5 minutos/ });
  await waitFor(() => expect(checkbox).toBeEnabled());
  expect(checkbox).not.toBeChecked();
  fireEvent.click(checkbox); await waitFor(() => expect(checkbox).toBeChecked());
  expect(await screen.findByText('4:58')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar desligamento' }));
  await waitFor(() => expect(checkbox).not.toBeChecked());
  expect(localApi.setQueueShutdown).toHaveBeenLastCalledWith(false);
});

test('mostra estimativa do pipeline, tempo decorrido, duração final e timestamps sem inventar medidas', async () => {
  localApi.processingQueue.mockResolvedValue({ jobs: [
    {id:'p',kind:'production.pipeline',label:'Lote do canal',projectTitle:'Produção',projectPath:'/p',state:'queued',queuePosition:1,estimatedSeconds:125,estimateSource:'heuristica'},
    {id:'r',kind:'render',label:'Render',projectTitle:'Em execução',projectPath:'/r',state:'running',estimatedSeconds:120,remainingSeconds:65,elapsedSeconds:55,startedAt:'2026-12-29T12:00:00Z'},
    {id:'c',kind:'voice.generate',label:'Voz',projectTitle:'Finalizado',projectPath:'/c',state:'completed',durationSeconds:94,startedAt:'2026-12-29T12:00:00Z',finishedAt:'2026-12-29T12:01:34Z'},
    {id:'f',kind:'production.pipeline',label:'Interrompido',projectTitle:'Sem medição',projectPath:'/f',state:'failed',code:'INTERRUPTED',interruptedAt:'2026-12-29T12:05:00Z'}
  ]});
  render(<QueueScreen onOpenProject={vi.fn()}/>);
  expect((await screen.findAllByText('Produção completa',{selector:'.muted'})).length).toBe(2);
  expect(screen.getByText('≈ 3 min')).toBeInTheDocument();
  expect(screen.getByText('55 s')).toBeInTheDocument();
  expect(screen.getByText('1 min 34 s')).toBeInTheDocument();
  expect(screen.getByText('Interrupção detectada')).toBeInTheDocument();
  expect(screen.getByText('Não registrada')).toBeInTheDocument();
});
