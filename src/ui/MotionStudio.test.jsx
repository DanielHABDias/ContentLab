import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { localApi } from './local-api.js';
import { FinalResult, MotionPanel, beatSummary } from './MotionStudio.jsx';
import { advanceBlocker } from './SceneFlow.jsx';

vi.mock('./local-api.js', () => ({ localApi: { productionOutputs: vi.fn(), revealOutput: vi.fn(), productionScenePreview: vi.fn() } }));

const outputs = { previews: [{ name: 'previas/previa-00105.png', second: 10.5, modifiedAt: '2026-11-13T20:00:00Z' }], renders: [{ name: 'knull-r119.mp4', modifiedAt: '2026-11-13T21:00:00Z' }, { name: 'knull-r116.mp4', modifiedAt: '2026-11-13T20:30:00Z' }], thumbnails: [{ name: 'thumbnails/thumbnail-A.png' }], delivery: false };
const details = {
  path: '/p',
  project: { revision: 3, media: [{ id: 'm1', role: 'music', name: 'trilha.mp3' }, { id: 't1', role: 'thumbnail', name: 'Thumbnail A' }], creative: { packaging: { thumbnailA: 't1' } },
    motion: { music: { mediaId: 'm1' }, beats: [{ id: 'b1', scene: 'titulo', at: 0, duration: 2, props: { palavras: ['GAIOLA.'] } }, { id: 'b2', scene: 'evidencia', at: 2, duration: 6, props: { midia: 'media:v', som: true, rotulo: 'VENOM 3' } }, { id: 'b3', scene: 'telafinal', at: 8, duration: 15, props: {} }] } },
};
beforeEach(() => { vi.resetAllMocks(); localApi.productionOutputs.mockResolvedValue(outputs); localApi.revealOutput.mockResolvedValue({}); });

test('a Edição no modo composição mostra o fluxo de cenas e deixa o resultado final para a Revisão', async () => {
  render(<MotionPanel details={details}/>);
  expect(screen.getByRole('list', { name: 'Fluxo de cenas' })).toBeInTheDocument();
  expect(screen.getAllByRole('listitem').filter(item => item.classList.contains('scene-node'))).toHaveLength(3);
  expect(screen.getByText('0 de 3 prontas')).toBeInTheDocument();
  expect(screen.getByText('Detalhes do plano')).toBeInTheDocument();
  expect(screen.getByText('0:23')).toBeInTheDocument();
  expect(screen.getByText('trilha.mp3')).toBeInTheDocument();
  expect(await screen.findByAltText('Prévia em 0:11')).toHaveAttribute('src', expect.stringContaining('previa-00105.png'));
  expect(screen.queryByLabelText('Vídeo final')).not.toBeInTheDocument();
  expect(screen.queryByText('Resultado final')).not.toBeInTheDocument();
  expect(screen.queryByText(/Roteiro em beats/)).not.toBeInTheDocument();
});

test('o resultado final abre as pastas do vídeo e das thumbnails', async () => {
  render(<FinalResult details={details}/>);
  (await screen.findByRole('button', { name: /Abrir pasta das thumbnails/ })).click();
  await waitFor(() => expect(localApi.revealOutput).toHaveBeenCalledWith('/p', 'thumbnails'));
  screen.getByRole('button', { name: /Abrir pasta do vídeo/ }).click();
  await waitFor(() => expect(localApi.revealOutput).toHaveBeenCalledWith('/p', 'output'));
});

test('o resumo do beat diz o que aparece na tela', () => {
  expect(beatSummary(details.project.motion.beats[0])).toBe('GAIOLA.');
  expect(beatSummary(details.project.motion.beats[1])).toBe('VENOM 3 · com o áudio original');
});

test('Short usa nós verticais no fluxo de cenas', async () => {
  const short = structuredClone(details);
  Object.assign(short.project, { type: 'short', aspectRatio: '9:16' });
  const { container } = render(<MotionPanel details={short}/>);
  await screen.findByAltText('Prévia em 0:11');
  expect(container.querySelector('.portrait-flow')).toBeInTheDocument();
  expect(container.querySelector('.portrait-previews')).toBeInTheDocument();
  expect(container.querySelector('.portrait-result')).not.toBeInTheDocument();
});

const scenes = (rows, active = false) => ({ ...outputs, scenePreviews: { revision: 3, active, scenes: rows } });
const approvalProps = (extra = {}) => ({ stage: { id: 'edit', state: 'active' }, missing: [], busy: false, onApprove: vi.fn(), onRequestChanges: vi.fn(), ...extra });

test.each([false, true])('falha vira nó em preto e branco com X e rótulo legível; clipe concluído abre no player e a falha pode ser reprocessada (MCP-first=%s)', async mcpFirst => {
  localApi.productionOutputs.mockResolvedValue(scenes([{ id: 'b1', state: 'completed', file: 'cenas/r3-b1.mp4' }, { id: 'b2', state: 'failed', error: 'Falha simulada' }]));
  localApi.productionScenePreview.mockResolvedValue({ id: 'job_preview' });
  const { container } = render(<MotionPanel details={details} mcpFirst={mcpFirst}/>);
  const failed = await screen.findByRole('button', { name: /Cena 2, Cena da obra, 0:02: falhou: Falha simulada/ });
  expect(failed).toBeInTheDocument();
  expect(container.querySelector('.scene-node.failed .pixel-x')).toBeInTheDocument();
  expect(screen.getByText('FALHOU')).toBeVisible();
  expect(screen.getByText('1 de 3 prontas')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Cena 1, .*concluída/ }));
  expect(screen.getByLabelText('Prévia da cena 1', { selector: 'video' })).toHaveAttribute('src', expect.stringContaining('r3-b1.mp4'));
  fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
  await waitFor(() => expect(localApi.productionScenePreview).toHaveBeenCalledWith({ path: '/p', baseRevision: 3, beatIds: ['b2'] }));
});

test.each([false, true])('Esc fecha o player e devolve o foco ao nó; setas movem o foco entre os nós (MCP-first=%s)', async mcpFirst => {
  localApi.productionOutputs.mockResolvedValue(scenes([{ id: 'b1', state: 'completed', file: 'cenas/r3-b1.mp4' }, { id: 'b2', state: 'pending' }, { id: 'b3', state: 'pending' }]));
  render(<MotionPanel details={details} mcpFirst={mcpFirst}/>);
  const first = await screen.findByRole('button', { name: /Cena 1, .*concluída/ });
  first.focus(); fireEvent.keyDown(first, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /Cena 2,/ }));
  first.focus(); fireEvent.click(first);
  const player = screen.getByRole('region', { name: 'Prévia da cena 1' });
  fireEvent.keyDown(player, { key: 'Escape' });
  await waitFor(() => expect(document.activeElement).toBe(first));
  expect(screen.queryByRole('region', { name: 'Prévia da cena 1' })).not.toBeInTheDocument();
});

test.each([false, true])('clipe de revisão antiga aparece como desatualizada e bloqueia o avançar com o motivo (MCP-first=%s)', async mcpFirst => {
  localApi.productionOutputs.mockResolvedValue(scenes([{ id: 'b1', state: 'pending', stale: true, file: 'cenas/r2-b1.mp4' }, { id: 'b2', state: 'pending' }, { id: 'b3', state: 'pending' }]));
  render(<MotionPanel details={details} mcpFirst={mcpFirst} approvalProps={approvalProps()}/>);
  expect(await screen.findByRole('button', { name: /Cena 1, .*desatualizada/ })).toBeInTheDocument();
  expect(screen.getByText('1 cena desatualizada')).toBeInTheDocument();
});

test.each([false, true])('avançar só libera com cenas prontas e render desta revisão, e aprova pelo mesmo caminho do gate (MCP-first=%s)', async mcpFirst => {
  const done = [{ id: 'b1', state: 'completed', file: 'a.mp4' }, { id: 'b2', state: 'completed', file: 'b.mp4' }, { id: 'b3', state: 'completed', file: 'c.mp4' }];
  localApi.productionOutputs.mockResolvedValue(scenes(done));
  const props = approvalProps();
  const view = render(<MotionPanel details={details} mcpFirst={mcpFirst} approvalProps={props}/>);
  const advance = await screen.findByRole('button', { name: /Aprovar cenas e ir para a Revisão/ });
  await screen.findByText('Falta o render final desta revisão');
  expect(advance).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(advance); expect(props.onApprove).not.toHaveBeenCalled();
  view.unmount(); vi.resetAllMocks();
  localApi.productionOutputs.mockResolvedValue({ ...scenes(done), renders: [{ name: 'knull-r3.mp4', modifiedAt: '2026-11-13T21:00:00Z' }] });
  const ok = approvalProps(); render(<MotionPanel details={details} mcpFirst={mcpFirst} approvalProps={ok}/>);
  await screen.findByText(/Tudo pronto/);
  fireEvent.click(screen.getByRole('button', { name: /Aprovar cenas e ir para a Revisão/ }));
  expect(ok.onApprove).toHaveBeenCalledTimes(1);
});

test('o motivo do bloqueio segue a prioridade falha, desatualizada, não gerada, em andamento, render', () => {
  const base = { hasCurrentRender: true, missing: [], open: true };
  expect(advanceBlocker({ ...base, rows: [{ state: 'failed' }, { state: 'failed' }], active: false })).toBe('2 cenas falharam');
  expect(advanceBlocker({ ...base, rows: [{ state: 'pending', stale: true }, { state: 'pending' }], active: false })).toBe('1 cena desatualizada');
  expect(advanceBlocker({ ...base, rows: [{ state: 'pending' }, { state: 'completed' }], active: false })).toBe('1 cena ainda não gerada');
  expect(advanceBlocker({ ...base, rows: [{ state: 'running' }], active: true })).toBe('Prévias em andamento');
  expect(advanceBlocker({ ...base, rows: [{ state: 'completed' }], active: false, hasCurrentRender: false })).toBe('Falta o render final desta revisão');
  expect(advanceBlocker({ ...base, rows: [{ state: 'completed' }], active: false })).toBeNull();
});

test.each([false, true])('prévias, aprovação e editor avançado preservam o acesso (MCP-first=%s)', async mcpFirst => {
  const props = approvalProps();
  render(<MotionPanel details={details} mcpFirst={mcpFirst} approvalProps={props} manualEditor={<p>Editor manual</p>}/>);
  const frame = await screen.findByAltText('Prévia em 0:11');
  expect(Boolean(frame.closest('details'))).toBe(!mcpFirst);
  const manual = screen.getByRole('button', { name: /Editar manualmente/ });
  const advance = screen.getByRole('button', { name: /Aprovar cenas e ir para a Revisão/ });
  expect(Boolean(advance.compareDocumentPosition(manual) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(mcpFirst);
  expect(manual).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByText('Editor manual')).not.toBeInTheDocument();
  fireEvent.click(manual);
  expect(screen.getByText('Editor manual')).toBeInTheDocument();
  fireEvent.click(manual);
  expect(screen.queryByText('Editor manual')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Pedir mudanças' }));
  expect(props.onRequestChanges).toHaveBeenCalledTimes(1);
  expect(props.onApprove).not.toHaveBeenCalled();
});

test('a abertura cinematográfica usa o quadro da própria cena e abre sem clipe de prévia', async () => {
  const cinematic = structuredClone(details);
  cinematic.project.motion.beats[0].scene = 'apresentacaoPersonagem';
  cinematic.project.motion.beats[0].props = { modo: 'cartaz', titulo: 'DESTINO' };
  localApi.productionOutputs.mockResolvedValue({ ...outputs, previews: [
    { name: 'previas/previa-00009.png', second: 0.9 }, ...outputs.previews,
  ] });
  const { container } = render(<MotionPanel details={cinematic}/>);
  const card = screen.getByRole('button', { name: /Cena 1, Apresentação de personagem/ });
  await waitFor(() => expect(card.querySelector('img')).toHaveAttribute('src', expect.stringContaining('previa-00009.png')));
  expect(container.querySelector('#scene-node-b2 img')).toBeNull();
  fireEvent.click(card);
  expect(screen.getByAltText('Quadro da cena 1')).toBeInTheDocument();
  fireEvent.error(card.querySelector('img'));
  expect(card.querySelector('img')).toBeNull();
});
