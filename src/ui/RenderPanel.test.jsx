import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { RenderPanel } from './RenderPanel.jsx';
import { localApi } from './local-api.js';
vi.mock('./local-api.js', () => ({ localApi: { renderJobs: vi.fn(), renderPresets: vi.fn(), chooseDirectory: vi.fn(), enqueueRender: vi.fn(), cancelRender: vi.fn() } }));
test.each([false, true])('shows visible render percentage and updates progress without reloading (MCP-first=%s)', async mcpFirst => {
  const job = { id: 'r', state: 'running', progress: .42, phase: 'Renderizando a composição', attempt: 1 };
  localApi.renderPresets.mockResolvedValue({ presets: [] });
  localApi.renderJobs.mockResolvedValueOnce({ jobs: [job] }).mockResolvedValue({ jobs: [{ ...job, state: 'completed', progress: 1, phase: 'Concluído', output: '/video.mp4' }] });
  render(<RenderPanel projectPath="/project" mcpFirst={mcpFirst}/>);
  expect(await screen.findByText('Renderizando · 42%')).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
  await waitFor(() => expect(screen.getByText('Concluído · 100%')).toBeInTheDocument(), { timeout: 2500 });
  expect(screen.getByRole('button', { name: 'Mostrar arquivo' })).toBeInTheDocument();
});

test('project panel shows only the running render or the most recent result', async () => {
  localApi.renderPresets.mockResolvedValue({ presets: [] });
  localApi.renderJobs.mockResolvedValue({ jobs: [
    { id: 'queued', state: 'queued', progress: 0, phase: 'Aguardando', attempt: 1 },
    { id: 'running', state: 'running', progress: .2, phase: 'Trabalho atual', attempt: 1 },
    { id: 'old', state: 'failed', progress: 0, phase: 'Erro antigo', attempt: 1 },
  ] });
  render(<RenderPanel projectPath="/another-project"/>);
  expect(await screen.findByText('Renderizando · 20%')).toBeInTheDocument();
  expect(screen.queryByText(/Erro antigo/)).not.toBeInTheDocument(); expect(screen.queryByText('Na fila · 0%')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Ver fila de processamento' })).toBeInTheDocument();
});

test('MCP-first keeps failure and queue access visible and manual recovery available', async () => {
  localApi.renderPresets.mockResolvedValue({ presets: [{ id: 'hd', label: 'HD', width: 1280, height: 720 }] });
  localApi.renderJobs.mockResolvedValue({ jobs: [{ id: 'r', state: 'failed', progress: .2, phase: 'Falha', error: 'Erro de teste', attempt: 1 }] });
  localApi.chooseDirectory.mockResolvedValue({ path: '/output' });
  localApi.enqueueRender.mockClear().mockResolvedValue({ id: 'new' });
  render(<RenderPanel projectPath="/project" mcpFirst/>);
  expect(await screen.findByText('Erro de teste')).toBeVisible();
  const queue = screen.getByRole('button', { name: 'Ver fila de processamento' });
  const openQueue = vi.fn(); window.addEventListener('contentlab:open-queue', openQueue);
  try { fireEvent.click(queue); expect(openQueue).toHaveBeenCalledTimes(1); }
  finally { window.removeEventListener('contentlab:open-queue', openQueue); }
  const disclosure = screen.getByText('Render manual (avançado)').closest('details');
  expect(disclosure.open).toBe(false);
  expect(localApi.enqueueRender).not.toHaveBeenCalled();
  disclosure.open = true;
  fireEvent.click(within(disclosure).getByRole('button', { name: 'Escolher' }));
  await within(disclosure).findByText('/output');
  fireEvent.click(within(disclosure).getByRole('button', { name: 'Adicionar à fila' }));
  await waitFor(() => expect(localApi.enqueueRender).toHaveBeenCalledTimes(1));
  expect(localApi.enqueueRender).toHaveBeenCalledWith({ path: '/project', outputDirectory: '/output', presetId: 'hd' });
});

test('MCP-first exposes cancel outside the manual controls', async () => {
  localApi.renderPresets.mockResolvedValue({ presets: [] });
  localApi.renderJobs.mockResolvedValue({ jobs: [{ id: 'r', state: 'running', progress: .2, phase: 'Render', attempt: 1 }] });
  localApi.cancelRender.mockClear().mockResolvedValue({});
  render(<RenderPanel projectPath="/project" mcpFirst/>);
  const cancel = await screen.findByRole('button', { name: 'Cancelar' });
  expect(cancel.closest('details')).toBeNull();
  fireEvent.click(cancel);
  await waitFor(() => expect(localApi.cancelRender).toHaveBeenCalledWith('r'));
});
