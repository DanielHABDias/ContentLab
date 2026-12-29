import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { App } from './App.jsx';
import { localApi } from './local-api.js';

vi.mock('./ThumbnailLivePreview.jsx', () => ({ ThumbnailLivePreview: () => <div data-testid="thumb-preview"/> }));
vi.mock('./KitPreview.jsx', () => ({ ScenePlayer: ({ scene, vertical }) => <div data-testid="scene-player">{scene} {vertical ? '9:16' : '16:9'}</div>, BackgroundPlayer: ({ kind, tint }) => <div data-testid="background-player">{[kind, tint].filter(Boolean).join(' ')}</div> }));
vi.mock('./local-api.js', () => ({ OFFLINE_EVENT: 'contentlab:connection', localApi: { googleStatus: vi.fn(async()=>({connected:false,prepared:false,projects:[]})), googleArchive: vi.fn(), googleConnector: vi.fn(), listProjects: vi.fn(), openProject: vi.fn(), createProject: vi.fn(), chooseDirectory: vi.fn(), choosePackage: vi.fn(), chooseMedia: vi.fn(), inspectPackage: vi.fn(), importPackage: vi.fn(), importMedia: vi.fn(), runProjectAction: vi.fn(), renderPresets: vi.fn(), renderJobs: vi.fn(), enqueueRender: vi.fn(), cancelRender: vi.fn(), retryRender: vi.fn(), revealRender: vi.fn(), renderLog: vi.fn(), forgetProject: vi.fn(), revealProject: vi.fn(), renameProject: vi.fn(), changeProjectId: vi.fn(), duplicateProject: vi.fn(), exportProject: vi.fn(), deleteProject: vi.fn(), restoreProject: vi.fn(), projectActivities: vi.fn(), cancelProjectActivities: vi.fn(), setupStatus: vi.fn(), setupJobs: vi.fn(), setupInstall: vi.fn(), setupPause: vi.fn(), setupResume: vi.fn(), setupCancel: vi.fn(), setupOnboarding: vi.fn(), relocateProject: vi.fn(), getSettings: vi.fn(), about: vi.fn(), serverWork: vi.fn(), productionSlides: vi.fn(), productionAssemble: vi.fn(), productionThumbnails: vi.fn(), productionDeliverable: vi.fn(), productionLive: vi.fn(async () => ({ revision: 0, agentWaiting: null })), productionOutputs: vi.fn(async () => ({ renders: [], thumbnails: [] })), revealOutput: vi.fn(), shutdown: vi.fn(), updateStatus: vi.fn(), updateCheck: vi.fn(), updateApply: vi.fn(), updateRollback: vi.fn(), updateConfigure: vi.fn(), validateFolder: vi.fn(), updateSettings: vi.fn(), storageUsage: vi.fn(), storageOrphans: vi.fn(), storageCleanup: vi.fn(), storagePublishedPreview: vi.fn(), storagePublishedCleanup: vi.fn(), planMigration: vi.fn(), startMigration: vi.fn(), storageJobs: vi.fn(), cancelMigration: vi.fn(), backupRegistry: vi.fn(), registryBackups: vi.fn(), restoreRegistry: vi.fn(), importFiles: vi.fn(), importUrl: vi.fn(), mediaUsage: vi.fn(), removeMedia: vi.fn(), createCut: vi.fn(), removeCut: vi.fn(), transcribe: vi.fn(), transcript: vi.fn(), saveTranscript: vi.fn(), searchTranscripts: vi.fn(), jobs: vi.fn(), cancelJob: vi.fn(), upload: vi.fn(), brandDocs: vi.fn(), brandFileUrl: (kind, name) => `/api/v1/brand/file?kind=${kind}&name=${name}` } }));

function setupStatus(overrides = {}) {
  const items = [
    { id: 'ffmpeg', label: 'FFmpeg', group: 'essential', kind: 'system', required: true, ready: true, detected: 'ffmpeg 6' },
    { id: 'zenity', label: 'Diálogo nativo (zenity)', group: 'essential', kind: 'system', required: true, ready: true, detected: '4.0' },
    { id: 'whisper-large-v3', label: 'Pesos Whisper large-v3', group: 'ai', kind: 'download', required: false, ready: false, installable: true, consent: true, downloadBytes: 3095033483, license: 'MIT', origin: 'https://huggingface.co/ggerganov/whisper.cpp', version: 'ggml-large-v3' },
    { id: 'omnivoice-gguf', label: 'OmniVoice (voz clonada)', group: 'ai', kind: 'python', required: false, ready: false, installable: true, consent: true, downloadBytes: 7.5 * 1024 ** 3, license: 'Apache-2.0', runtime: { status: 'ready', device: 'cpu', torchBuild: 'cpu', threads: 9, memoryLimitBytes: 12.4 * 1024 ** 3, estimate: { realtimeFactor: 25.4, source: 'referência' }, reasons: [], warnings: ['Radeon RX 580 não tem suporte do ROCm. Usando CPU.'] } },
  ];
  return { platform: { os: 'linux', arch: 'x64', distro: 'Zorin OS 18', packageManager: 'apt' }, hardware: { cpu: { model: 'AMD Ryzen 5 5500', threads: 12 }, memory: { totalBytes: 15.5 * 1024 ** 3, availableBytes: 13 * 1024 ** 3 }, gpus: [{ name: 'Radeon RX 580' }] }, toolsDirectory: '/app/.tools', freeBytes: 80 * 1024 ** 3, essentialsReady: true, onboarding: { completedAt: null, dismissedAt: null }, items, jobs: [], ...overrides };
}

function realDetails(overrides = {}) {
  const ids = ['brief', 'packaging', 'script', 'media', 'narration', 'edit', 'review'];
  const project = { schema: 'contentlab-project-v1', id: 'meu_projeto', title: 'Meu projeto', type: 'long', aspectRatio: '16:9', mode: 'review', revision: 1, stages: ids.map((id, index) => ({ id, state: index ? 'pending' : 'active', revision: 0, approvedRevision: null, dependsOn: index ? [ids[index - 1]] : [] })), media: [], timeline: { schema: 'contentlab-timeline-v1', fps: 30, durationInFrames: 300, aspectRatio: '16:9', safeArea: { top: .05, right: .05, bottom: .08, left: .05 }, tracks: [] }, creative: { brief: { thesis: '', audience: '', promise: '', notes: '' }, script: { hook: '', development: '', payoff: '', visual: '', sources: '' }, packaging: { titleA: '', titleB: '', description: '', tags: '', seo: '', thumbnailMediaId: null } }, ...overrides };
  return { project, path: '/tmp/meu_projeto', history: [{ id: 'one', type: 'project.created', revision: 1 }], card: { id: project.id, title: project.title, type: project.type, aspectRatio: project.aspectRatio, revision: project.revision, stage: 'brief', progress: 0, path: '/tmp/meu_projeto' } };
}

beforeEach(() => { vi.clearAllMocks(); localApi.updateStatus.mockResolvedValue({ installed: false, reason: 'Modo desenvolvimento: atualize com git pull.' }); localApi.about.mockResolvedValue({ app: { name: 'Content Lab', version: '2.0.0' }, system: { platform: 'linux', arch: 'x64', node: 'v22', cpus: 12, memoryGb: 15.5 }, nativeDialog: { available: true, tool: 'zenity' }, paths: { data: '~/.local/share/contentlab' }, dependencies: [], projects: { known: 0 }, generatedAt: '2026-11-12T00:00:00Z' }); localApi.setupStatus.mockResolvedValue(setupStatus({ onboarding: { completedAt: '2026-11-11T00:00:00Z', dismissedAt: null } })); localApi.listProjects.mockResolvedValue({ projects: [] }); localApi.chooseDirectory.mockResolvedValue({ path: null }); localApi.choosePackage.mockResolvedValue({ path: null }); localApi.renderPresets.mockResolvedValue({ presets: [{ id: 'full-hd', label: 'Full HD', width: 1920, height: 1080 }] }); localApi.renderJobs.mockResolvedValue({ jobs: [] }); });

test('primeira execução fica vazia e não injeta exemplos', async () => {
  render(<App/>); expect(await screen.findByText(/nenhum projeto recente/i)).toBeInTheDocument(); expect(screen.queryByText(/batman|omnitrix|heróis falham/i)).not.toBeInTheDocument();
});

test('MCP-first muda apenas o acesso global à timeline de motion e persiste na abertura direta', async () => {
  const key = 'contentlab:mcp-first';
  const previous = localStorage.getItem(key);
  const url = window.location.href;
  const details = realDetails({ motion: { beats: [{ id: 'a', scene: 'titulo', at: 0, duration: 2 }] } });
  let view;
  try {
    localStorage.removeItem(key);
    window.history.replaceState(null, '', `?project=${encodeURIComponent(details.path)}`);
    localApi.openProject.mockResolvedValue(details);
    localApi.editState = vi.fn(async () => ({ edit: {}, components: [] }));
    localApi.editFrame = vi.fn(async () => ({ name: 'frame.png' }));
    view = render(<App/>);
    await screen.findByRole('heading', { name: 'Meu projeto' });
    expect(localApi.openProject).toHaveBeenCalledWith(details.path);
    const header = () => within(document.querySelector('.project-header'));
    const advanced = () => screen.getByText('Ferramentas avançadas').closest('details');
    const openAdvanced = () => { fireEvent.click(advanced().querySelector('summary')); expect(advanced().open).toBe(true); };
    expect(header().getByRole('button', { name: 'Timeline' })).toBeInTheDocument();
    openAdvanced();
    const preference = screen.getByLabelText('Apresentação MCP-first');
    expect(preference).not.toBeChecked();
    fireEvent.click(preference);
    expect(preference).toBeChecked();
    expect(header().queryByRole('button', { name: 'Timeline' })).not.toBeInTheDocument();
    expect(within(advanced()).getByRole('button', { name: 'Timeline' })).toBeInTheDocument();
    expect(localStorage.getItem(key)).toBe('1');
    view.unmount();
    view = render(<App/>);
    await screen.findByRole('heading', { name: 'Meu projeto' });
    expect(header().queryByRole('button', { name: 'Timeline' })).not.toBeInTheDocument();
    expect(advanced().open).toBe(false);
    openAdvanced();
    fireEvent.click(within(advanced()).getByRole('button', { name: 'Timeline' }));
    expect(await screen.findByRole('heading', { name: 'Timeline' })).toBeInTheDocument();
    expect(localApi.editState).toHaveBeenCalledWith(details.path);
    fireEvent.click(screen.getByRole('button', { name: 'Fluxo do projeto' }));
    openAdvanced();
    fireEvent.click(screen.getByLabelText('Apresentação MCP-first'));
    expect(header().getByRole('button', { name: 'Timeline' })).toBeInTheDocument();
    expect(localStorage.getItem(key)).toBe('0');
    expect(localApi.runProjectAction).not.toHaveBeenCalled();
  } finally {
    view?.unmount();
    window.history.replaceState(null, '', url);
    if (previous === null) localStorage.removeItem(key); else localStorage.setItem(key, previous);
    delete localApi.editState;
    delete localApi.editFrame;
  }
});

test('projeto existente sem motion mantém a timeline principal com MCP-first ativo', async () => {
  const key = 'contentlab:mcp-first';
  const previous = localStorage.getItem(key);
  let view;
  try {
    localStorage.setItem(key, '1');
    const details = realDetails();
    localApi.listProjects.mockResolvedValue({ projects: [details.card] });
    localApi.openProject.mockResolvedValue(details);
    view = render(<App/>);
    fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
    await screen.findByRole('heading', { name: 'Meu projeto' });
    expect(within(document.querySelector('.project-header')).getByRole('button', { name: 'Timeline' })).toBeInTheDocument();
    expect(screen.queryByText('Ferramentas avançadas')).not.toBeInTheDocument();
    expect(localStorage.getItem(key)).toBe('1');
    expect(localApi.runProjectAction).not.toHaveBeenCalled();
  } finally {
    view?.unmount();
    if (previous === null) localStorage.removeItem(key); else localStorage.setItem(key, previous);
  }
});

test('preferência MCP-first do workspace chega à revisão de motion sem gravar no projeto', async () => {
  const key = 'contentlab:mcp-first';
  const previous = localStorage.getItem(key);
  let view;
  try {
    localStorage.removeItem(key);
    localApi.setupStatus.mockResolvedValue(gatedSetup(['ffmpeg', 'ffprobe', 'zenity']));
    const details = realDetails({ stages: stageAt('edit'), motion: { beats: [{ id: 'a', scene: 'titulo', at: 0, duration: 2, props: {} }] } });
    localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
    view = render(<App/>);
    fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
    fireEvent.click(await screen.findByText('Ferramentas avançadas'));
    fireEvent.click(screen.getByLabelText('Apresentação MCP-first'));
    fireEvent.click(screen.getByRole('button', { name: /continuar/i }));
    const advance = await screen.findByRole('button', { name: /Aprovar cenas e ir para a Revisão/ });
    const manual = screen.getByRole('button', { name: /Editar manualmente/ });
    expect(Boolean(advance.compareDocumentPosition(manual) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(localApi.runProjectAction).not.toHaveBeenCalled();
  } finally {
    view?.unmount();
    if (previous === null) localStorage.removeItem(key); else localStorage.setItem(key, previous);
  }
});

test.each([
  { motion: true, enabled: true, video: true, first: true },
  { motion: true, enabled: false, video: true, first: false },
  { motion: false, enabled: true, video: true, first: false },
  { motion: true, enabled: true, video: false, first: true },
])('Revisão conserva o resultado e a ordem adequada: %j', async ({ motion, enabled, video, first }) => {
  const key = 'contentlab:mcp-first';
  const previous = localStorage.getItem(key);
  let view;
  try {
    localStorage.setItem(key, enabled ? '1' : '0');
    const details = realDetails({ stages: stageAt('review'), ...(motion ? { motion: { beats: [{ id: 'a', scene: 'titulo', at: 0, duration: 2 }] } } : {}) });
    details.project.media = [{ id: 'thumb', role: 'thumbnail' }];
    details.project.creative.packaging.thumbnailA = 'thumb';
    const renders = video ? [{ name: 'meu_projeto-r1.mp4', modifiedAt: '2026-11-13T21:00:00Z' }, { name: 'meu_projeto-r0.mp4', modifiedAt: '2026-11-13T20:00:00Z' }] : [];
    localApi.productionOutputs.mockResolvedValue({ renders, thumbnails: [{ name: 'thumbnails/thumbnail-A.png' }], delivery: true });
    localApi.setupStatus.mockResolvedValue(gatedSetup(['ffmpeg', 'ffprobe', 'zenity']));
    localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
    view = render(<App/>);
    fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
    fireEvent.click(await screen.findByRole('button', { name: /editar projeto/i }));
    fireEvent.click(await screen.findByRole('button', { name: /continuar/i }));
    const result = await screen.findByRole('heading', { name: 'Resultado final' });
    const resources = screen.getByRole('heading', { name: 'Recursos desta etapa' });
    expect(Boolean(result.compareDocumentPosition(resources) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(first);
    expect(screen.getAllByRole('heading', { name: 'Resultado final' })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Render do projeto' })).toBeInTheDocument();
    expect(screen.getByAltText('Thumbnail A')).toBeInTheDocument();
    if (video) {
      expect(screen.getByLabelText('Vídeo final')).toHaveAttribute('src', expect.stringContaining('meu_projeto-r1.mp4'));
      fireEvent.click(screen.getByText('Versões anteriores (1)'));
      expect(screen.getByRole('link', { name: 'meu_projeto-r0.mp4' })).toHaveAttribute('href', expect.stringContaining('meu_projeto-r0.mp4'));
    } else {
      expect(screen.getByText('Nenhum vídeo renderizado ainda.')).toBeInTheDocument();
      expect(screen.queryByLabelText('Vídeo final')).not.toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Abrir pasta de entrega' }));
    await waitFor(() => expect(localApi.revealOutput).toHaveBeenCalledWith(details.path, 'entrega'));
    expect(localApi.runProjectAction).not.toHaveBeenCalled();
  } finally {
    view?.unmount();
    localApi.productionOutputs.mockResolvedValue({ renders: [], thumbnails: [] });
    if (previous === null) localStorage.removeItem(key); else localStorage.setItem(key, previous);
  }
});


test('cria projeto real pela API e abre o workflow', async () => {
  localApi.createProject.mockResolvedValue(realDetails()); render(<App/>); await screen.findByText(/nenhum projeto recente/i); fireEvent.click(screen.getByRole('button', { name: /novo projeto/i })); fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Meu projeto' } }); fireEvent.click(screen.getByRole('button', { name: /criar projeto/i })); expect(await screen.findByRole('heading', { name: 'Meu projeto' })).toBeInTheDocument(); expect(localApi.createProject).toHaveBeenCalledWith(expect.objectContaining({ title: 'Meu projeto', type: 'long', mode: 'autonomous', pauseAt: [] })); expect(localApi.createProject.mock.calls[0][0]).not.toHaveProperty('narrationBy');
});

test('configurar persiste e continuar abre a etapa real', async () => {
  const details = realDetails(); localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details); localApi.runProjectAction.mockImplementation(async input => realDetails({ ...details.project, revision: 2, title: input.action.title || details.project.title })); render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i })); fireEvent.click(await screen.findByRole('button', { name: /configurar/i })); fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Projeto atualizado' } }); fireEvent.click(screen.getByRole('button', { name: /salvar/i })); await waitFor(() => expect(localApi.runProjectAction).toHaveBeenCalledWith(expect.objectContaining({ action: expect.objectContaining({ type: 'project.update', title: 'Projeto atualizado' }) }))); fireEvent.click(screen.getByRole('button', { name: /continuar/i })); expect(screen.getByRole('heading', { name: /^ideia$/i })).toBeInTheDocument(); expect(screen.getByRole('tab', { name: /ideia/i })).toHaveAttribute('aria-selected', 'true'); expect(screen.queryByRole('tab', { name: /roteiro/i })).not.toBeInTheDocument();
});

test('aprovação usa operação persistente em vez de estado simulado', async () => {
  const details = realDetails({ creative: { ...realDetails().project.creative, brief: { thesis: 'Tese', audience: 'Público', promise: 'Promessa', notes: '' } } }); localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details); localApi.runProjectAction.mockResolvedValue(realDetails({ ...details.project, revision: 2 })); render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i })); fireEvent.click(await screen.findByRole('button', { name: /aprovar e seguir/i })); await waitFor(() => expect(localApi.runProjectAction).toHaveBeenCalledWith({ path: '/tmp/meu_projeto', baseRevision: 1, action: { type: 'stage.approve', stageId: 'brief', expectedRevision: 0 } }));
});

test('modo autônomo executa job da etapa sem aprovar silenciosamente', async () => {
  const details = realDetails({ mode: 'autonomous' });
  localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  localApi.runProjectAction.mockResolvedValue(realDetails({ ...details.project, revision: 2, workflowJobs: [{ id: 'job_one', stageId: 'brief', state: 'waiting_input', baseRevision: 1, operationId: 'op_one', inputs: ['project@1'], outputs: ['missing:tese'], log: ['Faltam: tese'], stopReason: 'missing_artifacts', createdAt: 'x', finishedAt: 'x' }] }));
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  expect(await screen.findByText(/nunca publica automaticamente/i)).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: /executar etapa atual/i }));
  await waitFor(() => expect(localApi.runProjectAction).toHaveBeenCalledWith(expect.objectContaining({ action: expect.objectContaining({ type: 'workflow.run', stageId: 'brief', jobId: expect.stringMatching(/^job_/) }) })));
  expect(await screen.findByText(/faltam: tese/i)).toBeInTheDocument();
});

test('conflito oferece comparar e recarregar sem sobrescrever', async () => {
  const details = realDetails({ creative: { ...realDetails().project.creative, brief: { thesis: 'Tese', audience: 'Público', promise: 'Promessa', notes: '' } } });
  localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  localApi.runProjectAction.mockRejectedValue(Object.assign(new Error('Conflito de revisão: esperado 1, atual 2'), { code: 'REVISION_CONFLICT', details: { expected: 1, actual: 2 } }));
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i })); await screen.findByRole('heading', { name: 'Meu projeto' }); fireEvent.click(screen.getByRole('button', { name: /aprovar e seguir/i }));
  expect(await screen.findByText(/esperado 1, atual 2/i)).toBeInTheDocument(); fireEvent.click(screen.getByText('Comparar')); expect(screen.getByText(/sua base: revisão 1/i)).toBeInTheDocument();
  localApi.openProject.mockResolvedValue(realDetails({ ...details.project, revision: 2 })); fireEvent.click(screen.getByRole('button', { name: /recarregar/i }));
  await waitFor(() => expect(localApi.openProject).toHaveBeenLastCalledWith('/tmp/meu_projeto'));
});

function cardWith(overrides = {}) { return { ...realDetails().card, status: 'ready', sizeBytes: 2048, modifiedAt: '2026-11-10T10:00:00Z', openedAt: '2026-11-11T10:00:00Z', ...overrides }; }
async function openMenu(item) { fireEvent.click(await screen.findByRole('button', { name: /ações de meu projeto/i })); fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: item })); }

test('cartão mostra tamanho e datas; remover de Recentes só chama o registro', async () => {
  localApi.listProjects.mockResolvedValue({ projects: [cardWith()] }); localApi.forgetProject.mockResolvedValue({ removed: 1 });
  render(<App/>); expect(await screen.findByText(/2 KB · modificado/)).toBeInTheDocument();
  await openMenu(/remover de recentes/i);
  await waitFor(() => expect(localApi.forgetProject).toHaveBeenCalledWith('/tmp/meu_projeto'));
  expect(localApi.deleteProject).not.toHaveBeenCalled();
  expect(await screen.findByText(/a pasta continua em \/tmp\/meu_projeto/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /abrir meu projeto/i })).not.toBeInTheDocument();
});

test('excluir exige o ID exato, remove o cartão e permite desfazer pela lixeira', async () => {
  const card = cardWith(); localApi.listProjects.mockResolvedValue({ projects: [card] });
  localApi.deleteProject.mockResolvedValue({ id: 'meu_projeto', title: 'Meu projeto', path: card.path, deleted: true, method: 'trash', restorable: true });
  localApi.restoreProject.mockResolvedValue({ ...realDetails(), card });
  render(<App/>); await openMenu(/excluir projeto/i);
  const dialog = screen.getByRole('alertdialog', { name: /excluir projeto/i });
  expect(within(dialog).getByText('/tmp/meu_projeto')).toBeInTheDocument();
  const submit = within(dialog).getByRole('button', { name: /mover para a lixeira/i });
  expect(submit).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText(/para confirmar/i), { target: { value: 'meu_projet' } }); expect(submit).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText(/para confirmar/i), { target: { value: 'meu_projeto' } }); fireEvent.click(submit);
  await waitFor(() => expect(localApi.deleteProject).toHaveBeenCalledWith({ path: '/tmp/meu_projeto', confirmation: 'meu_projeto', mode: 'trash' }));
  expect(await screen.findByText(/movido para a lixeira/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /abrir meu projeto/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /desfazer/i }));
  expect(await screen.findByRole('button', { name: /abrir meu projeto/i })).toBeInTheDocument();
  expect(localApi.restoreProject).toHaveBeenCalledWith('/tmp/meu_projeto');
});

test('exclusão com render ativo oferece cancelar e não fecha em falso sucesso', async () => {
  localApi.listProjects.mockResolvedValue({ projects: [cardWith()] });
  localApi.deleteProject.mockRejectedValue(Object.assign(new Error('ocupado'), { code: 'PROJECT_BUSY', details: { activities: [{ kind: 'render', cancellable: true }] } }));
  localApi.cancelProjectActivities.mockResolvedValue({ cancelled: 1, remaining: 0 }); localApi.projectActivities.mockResolvedValue({ activities: [] });
  render(<App/>); await openMenu(/excluir projeto/i);
  fireEvent.change(screen.getByLabelText(/para confirmar/i), { target: { value: 'meu_projeto' } }); fireEvent.click(screen.getByRole('button', { name: /mover para a lixeira/i }));
  expect(await screen.findByText(/operações em andamento neste projeto: render/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /cancelar operações/i }));
  await waitFor(() => expect(localApi.cancelProjectActivities).toHaveBeenCalledWith('/tmp/meu_projeto'));
  expect(await screen.findByRole('button', { name: /mover para a lixeira/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /abrir meu projeto/i })).toBeInTheDocument();
});

test('sem lixeira, exclusão permanente exige segunda confirmação', async () => {
  localApi.listProjects.mockResolvedValue({ projects: [cardWith()] });
  localApi.deleteProject.mockRejectedValueOnce(Object.assign(new Error('Lixeira indisponível'), { code: 'TRASH_UNAVAILABLE' })).mockResolvedValueOnce({ id: 'meu_projeto', title: 'Meu projeto', path: '/tmp/meu_projeto', deleted: true, method: 'permanent', restorable: false });
  render(<App/>); await openMenu(/excluir projeto/i);
  fireEvent.change(screen.getByLabelText(/para confirmar/i), { target: { value: 'meu_projeto' } }); fireEvent.click(screen.getByRole('button', { name: /mover para a lixeira/i }));
  const permanent = await screen.findByRole('button', { name: /excluir permanentemente/i });
  expect(screen.getByRole('button', { name: /exportar backup/i })).toBeInTheDocument();
  expect(permanent).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/excluir permanentemente/i), { target: { value: 'EXCLUIR meu_projeto' } }); fireEvent.click(permanent);
  await waitFor(() => expect(localApi.deleteProject).toHaveBeenLastCalledWith({ path: '/tmp/meu_projeto', confirmation: 'meu_projeto', mode: 'permanent', permanentConfirmation: 'EXCLUIR meu_projeto', backupPath: null }));
  expect(await screen.findByText(/excluído permanentemente/i)).toBeInTheDocument();
});

test('projeto ausente não abre e só permite remover dos Recentes', async () => {
  localApi.listProjects.mockResolvedValue({ projects: [{ id: 'meu_projeto', title: 'Meu projeto', path: '/sumiu/meu_projeto', status: 'missing', problem: 'Pasta não encontrada' }] });
  render(<App/>); expect(await screen.findByText(/pasta não encontrada/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /abrir meu projeto/i })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /ações de meu projeto/i }));
  const menu = screen.getByRole('menu');
  expect(within(menu).getByRole('menuitem', { name: /excluir/i })).toBeDisabled();
  expect(within(menu).getByRole('menuitem', { name: /remover de recentes/i })).toBeEnabled();
  fireEvent.keyDown(menu, { key: 'Escape' }); expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

test('renomear muda só o título sem trocar o ID', async () => {
  const card = cardWith(); localApi.listProjects.mockResolvedValue({ projects: [card] });
  localApi.renameProject.mockResolvedValue({ ...realDetails({ title: 'Novo nome', revision: 2 }), card: { ...card, title: 'Novo nome', revision: 2 } });
  render(<App/>); await openMenu(/renomear/i);
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Novo nome' } }); fireEvent.click(screen.getByRole('button', { name: /salvar/i }));
  await waitFor(() => expect(localApi.renameProject).toHaveBeenCalledWith({ path: '/tmp/meu_projeto', baseRevision: 1, title: 'Novo nome' }));
  expect(localApi.changeProjectId).not.toHaveBeenCalled();
  expect(await screen.findByRole('button', { name: /abrir novo nome/i })).toBeInTheDocument();
});

test('exportar usa a pasta escolhida e cancelar o seletor não exporta', async () => {
  localApi.listProjects.mockResolvedValue({ projects: [cardWith()] }); localApi.exportProject.mockResolvedValue({ path: '/backups/meu_projeto-r1.zip' });
  render(<App/>); await openMenu(/exportar zip/i);
  fireEvent.click(screen.getByRole('button', { name: /^escolher$/i })); await waitFor(() => expect(localApi.chooseDirectory).toHaveBeenCalled()); expect(localApi.exportProject).not.toHaveBeenCalled();
  localApi.chooseDirectory.mockResolvedValue({ path: '/backups' }); fireEvent.click(screen.getByRole('button', { name: /^escolher$/i })); await screen.findByText('/backups'); fireEvent.click(screen.getByRole('button', { name: /^exportar$/i }));
  expect(await screen.findByText('Exportado: /backups/meu_projeto-r1.zip')).toBeInTheDocument();
  expect(localApi.exportProject).toHaveBeenCalledWith({ path: '/tmp/meu_projeto', outputDirectory: '/backups', format: 'zip', includeRenders: false, includeCache: false });
});

test('primeira execução abre o assistente; “Agora não” é salvo e volta aos projetos', async () => {
  localApi.setupStatus.mockResolvedValue(setupStatus()); localApi.setupOnboarding.mockResolvedValue({});
  render(<App/>); expect(await screen.findByRole('heading', { name: /prepare seu computador/i })).toBeInTheDocument();
  expect(screen.getByText(/essenciais prontos/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /agora não/i }));
  await waitFor(() => expect(localApi.setupOnboarding).toHaveBeenCalledWith('dismissed'));
  expect(await screen.findByRole('heading', { name: /projetos locais/i })).toBeInTheDocument();
  expect(localApi.setupInstall).not.toHaveBeenCalled();
});

test('instalar recursos de IA exige seleção e consentimento com tamanho e licença', async () => {
  localApi.setupStatus.mockResolvedValue(setupStatus()); localApi.setupInstall.mockResolvedValue([]);
  render(<App/>); await screen.findByRole('heading', { name: /prepare seu computador/i });
  const install = screen.getByRole('button', { name: /instalar recursos de ia/i }); expect(install).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/pesos whisper large-v3/i));
  expect(screen.getByText(/antes de baixar/i).closest('p').textContent).toMatch(/2,9 GB.*MIT/);
  expect(install).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/autorizo o download/i)); fireEvent.click(install);
  await waitFor(() => expect(localApi.setupInstall).toHaveBeenCalledWith({ ids: ['whisper-large-v3'], consent: ['whisper-large-v3'] }));
  expect(screen.getByText(/AMD Ryzen 5 5500 · 12 núcleos · RAM 15,5 GB \(13 GB livres\) · Radeon RX 580/)).toBeInTheDocument();
  expect(screen.getByText(/processador \(CPU\) · PyTorch cpu · 9 núcleos · limite de memória 12,4 GB · ~25,4 s por segundo de áudio \(referência\)/)).toBeInTheDocument();
  expect(screen.getByText(/RX 580 não tem suporte do ROCm/)).toBeInTheDocument();
});

test('essenciais ausentes mostram o comando do sistema e bloqueiam “Começar a usar”', async () => {
  const status = setupStatus({ essentialsReady: false }); status.items[1] = { ...status.items[1], ready: false, systemCommand: 'sudo apt install zenity' };
  localApi.setupStatus.mockResolvedValue(status);
  render(<App/>); await screen.findByRole('heading', { name: /prepare seu computador/i });
  expect(screen.getByRole('button', { name: /começar a usar/i })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /instalar essenciais/i }));
  expect(screen.getAllByText('sudo apt install zenity').length).toBeGreaterThan(0);
});

test('download pausado oferece retomar e falha oferece tentar novamente', async () => {
  const status = setupStatus({ onboarding: { completedAt: 'x', dismissedAt: null }, jobs: [{ id: 'j1', itemId: 'whisper-large-v3', label: 'Pesos Whisper large-v3', state: 'paused', phase: 'Pausado; o progresso foi preservado', received: 100, total: 1000 }] });
  localApi.setupStatus.mockResolvedValue(status); localApi.setupResume.mockResolvedValue({});
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /dependências/i }));
  expect(await screen.findByText(/progresso foi preservado/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /retomar/i }));
  await waitFor(() => expect(localApi.setupResume).toHaveBeenCalledWith({ jobId: 'j1' }));
});

function stageAt(activeId) {
  const ids = ['brief', 'script', 'packaging', 'media', 'narration', 'edit', 'review'];
  const index = ids.indexOf(activeId);
  return ids.map((id, position) => ({ id, state: position < index ? 'approved' : position === index ? 'active' : 'pending', revision: 1, approvedRevision: position < index ? 1 : null, dependsOn: position ? [ids[position - 1]] : [] }));
}
function gatedSetup(ready) {
  const base = setupStatus({ onboarding: { completedAt: 'x', dismissedAt: null } });
  const extra = [
    { id: 'ffprobe', label: 'FFprobe', group: 'essential', required: true },
    { id: 'yt-dlp', label: 'yt-dlp', group: 'ai', installable: true, consent: true, downloadBytes: 41166968, license: 'Unlicense' },
    { id: 'whisper-cli', label: 'whisper.cpp (whisper-cli)', group: 'ai', installable: true, consent: true, license: 'MIT' },
  ];
  base.items = [...base.items, ...extra].map(item => ({ ...item, ready: ready.includes(item.id) }));
  base.essentialsReady = ['ffmpeg', 'ffprobe', 'zenity'].every(id => ready.includes(id));
  return base;
}

test('etapa sem dependência obrigatória fica bloqueada e leva à tela de dependências', async () => {
  const details = realDetails({ stages: stageAt('media') });
  localApi.setupStatus.mockResolvedValue(gatedSetup(['zenity'])); localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  expect(await screen.findAllByText(/requer dependências/i)).not.toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: /continuar/i }));
  expect(await screen.findByRole('heading', { name: /etapa bloqueada/i })).toBeInTheDocument();
  expect(screen.getByText(/precisa de FFmpeg e FFprobe/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /renderizar/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /instalar dependências/i }));
  expect(await screen.findByRole('heading', { name: /prepare seu computador/i })).toBeInTheDocument();
  expect(await screen.findByText(/necessário para continuar/i)).toHaveTextContent(/FFmpeg, FFprobe/);
});

test('recurso bloqueado dentro da etapa abre dependências com o item já marcado', async () => {
  const details = realDetails({ stages: stageAt('media') });
  localApi.setupStatus.mockResolvedValue(gatedSetup(['ffmpeg', 'ffprobe', 'zenity'])); localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  fireEvent.click(await screen.findByRole('button', { name: /continuar/i }));
  const features = await screen.findByRole('list', { name: /recursos desta etapa/i });
  expect(within(features).getByText('Importar mídia local').closest('li')).toHaveTextContent('Disponível');
  expect(within(features).getByText('Importar vídeo por URL').closest('li')).toHaveTextContent(/Bloqueado: requer yt-dlp/);
  expect(within(features).getByText('Transcrever em português').closest('li')).toHaveTextContent(/whisper.cpp \(whisper-cli\) e Pesos Whisper large-v3/);
  fireEvent.click(within(features).getByRole('button', { name: /desbloquear importar vídeo por url/i }));
  expect(await screen.findByLabelText('yt-dlp')).toBeChecked();
  expect(screen.getByLabelText(/pesos whisper large-v3/i)).not.toBeChecked();
});

test('render bloqueado oferece configurar as dependências', async () => {
  const details = realDetails({ stages: stageAt('review') });
  localApi.setupStatus.mockResolvedValue(gatedSetup(['ffprobe', 'zenity'])); localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  fireEvent.click(await screen.findByRole('button', { name: /editar projeto/i }));
  fireEvent.click(await screen.findByRole('button', { name: /continuar/i }));
  expect(await screen.findByText(/precisa de ffmpeg/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /instalar dependências/i }));
  expect(await screen.findByRole('heading', { name: /prepare seu computador/i })).toBeInTheDocument();
});

test('projeto com a edição concluída abre na apresentação, com o que copiar', async () => {
  const details = realDetails({ stages: stageAt('review') });
  details.project.creative.packaging = { ...details.project.creative.packaging, titleA: 'Título de teste A', titleB: 'Título de teste B', description: 'Descrição de teste', tags: 'um, dois' };
  localApi.setupStatus.mockResolvedValue(gatedSetup([])); localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  const writeText = vi.fn(async () => {}); Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  expect(await screen.findByText('Título de teste A')).toBeInTheDocument();
  expect(screen.getByText('Descrição de teste')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /copiar título b/i }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('Título de teste B'));
  fireEvent.click(screen.getByRole('button', { name: /editar projeto/i }));
  expect(await screen.findByRole('button', { name: /apresentação/i })).toBeInTheDocument();
});

function settingsFixture() {
  const root = path => ({ path, exists: true, isDefault: true });
  return { revision: 3, roots: { projects: root('/data/projects'), media: root('/data/media'), renderCache: root('/data/render'), tools: root('/app/.tools'), renderOutput: { path: null, exists: null } }, limits: { cacheMaxBytes: null, minFreeBytes: 2 * 1024 ** 3 }, migratable: ['media', 'renderCache', 'tools'], recoveredFrom: null, registryRecovery: null };
}
function mockSettings() {
  localApi.getSettings.mockResolvedValue(settingsFixture());
  localApi.storageUsage.mockResolvedValue({ categories: { projects: { bytes: 1024, count: 1, path: '/data/projects' }, objects: { bytes: 5 * 1024 ** 2, path: '/data/media/objects' }, cuts: { bytes: 2048, path: '/data/media/cuts' } }, derivedBytes: 2048, freeBytes: 50 * 1024 ** 3, warnings: [], unanalyzedProjects: 0 });
  localApi.storageJobs.mockResolvedValue({ jobs: [] }); localApi.registryBackups.mockResolvedValue({ backups: [] });
}

test('mudar cache com dados abre migração assistida com plano antes de mover', async () => {
  mockSettings(); localApi.chooseDirectory.mockResolvedValue({ path: '/disco2/cache' }); localApi.validateFolder.mockResolvedValue({ writable: true });
  localApi.updateSettings.mockRejectedValue(Object.assign(new Error('decida'), { code: 'MIGRATION_DECISION_REQUIRED', details: { kind: 'media', usedBytes: 5000 } }));
  localApi.planMigration.mockResolvedValue({ kind: 'media', source: '/data/media', target: '/disco2/cache', files: 12, bytes: 5 * 1024 ** 2, freeBytes: 10 * 1024 ** 3, sufficient: true, conflicts: [], notRelocatable: null });
  localApi.startMigration.mockResolvedValue({ id: 'm1', state: 'running' });
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /configurações/i }));
  expect(await screen.findByText('5 MB')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /alterar cache de mídia/i }));
  const dialog = await screen.findByRole('dialog', { name: /mover dados/i });
  expect(within(dialog).getByText(/12 arquivos · 5 MB/)).toBeInTheDocument();
  expect(localApi.validateFolder).toHaveBeenCalledWith('/disco2/cache');
  fireEvent.click(within(dialog).getByRole('button', { name: /migrar dados/i }));
  await waitFor(() => expect(localApi.startMigration).toHaveBeenCalledWith({ kind: 'media', target: '/disco2/cache', removeSource: false }));
});

test('limpar derivados pede confirmação e não remove nada se cancelado', async () => {
  mockSettings(); localApi.storageCleanup.mockResolvedValue({ removed: ['cortes'], bytes: 2048 });
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /configurações/i }));
  fireEvent.click(await screen.findByRole('button', { name: /limpar derivados/i }));
  fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Limpar derivados' })).getByRole('button', { name: 'Cancelar' }));
  expect(localApi.storageCleanup).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /limpar derivados/i }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Limpar' }));
  await waitFor(() => expect(localApi.storageCleanup).toHaveBeenCalledWith({}));
  expect(await screen.findByText(/liberado 2 KB/i)).toBeInTheDocument();
});

test('projeto movido pode ser relocalizado pelo menu', async () => {
  const missing = { id: 'meu_projeto', title: 'Meu projeto', path: '/antigo/meu_projeto', status: 'missing', problem: 'Pasta não encontrada' };
  localApi.listProjects.mockResolvedValue({ projects: [missing] }); localApi.chooseDirectory.mockResolvedValue({ path: '/novo/meu_projeto' });
  localApi.relocateProject.mockResolvedValue({ ...realDetails(), path: '/novo/meu_projeto', card: { ...cardWith(), path: '/novo/meu_projeto' } });
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /ações de meu projeto/i }));
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /localizar pasta/i }));
  await waitFor(() => expect(localApi.relocateProject).toHaveBeenCalledWith({ path: '/antigo/meu_projeto', newPath: '/novo/meu_projeto' }));
  expect(await screen.findByRole('button', { name: /abrir meu projeto/i })).toBeEnabled();
});

test('voz clonada em computador sem RAM suficiente não pode ser marcada e explica o motivo', async () => {
  const status = setupStatus();
  status.items = status.items.map(item => item.id === 'omnivoice-gguf' ? { ...item, installable: false, problem: 'Este computador não comporta o modelo', runtime: { ...item.runtime, status: 'unsupported', reasons: ['São necessários cerca de 13 GB de RAM no total; este computador tem 8 GB.'] } } : item);
  localApi.setupStatus.mockResolvedValue(status);
  render(<App/>); await screen.findByRole('heading', { name: /prepare seu computador/i });
  expect(screen.queryByLabelText(/omnivoice-gguf/i)).not.toBeInTheDocument();
  expect(screen.getByText(/este computador tem 8 GB/)).toBeInTheDocument();
});

function mediaDetails() {
  const media = { id: 'media_abc', kind: 'audio', uri: '/cache/a.wav', sha256: 'a'.repeat(64), rights: 'owned', name: 'fala.wav', source: { type: 'file', value: '/home/fala.wav' }, metadata: { durationSeconds: 3, sizeBytes: 2048, width: null, height: null, videoCodec: null, audioCodec: 'pcm_s16le', sampleRate: 48000 }, cuts: [], transcript: { status: 'raw', model: 'whisper-large-v3', language: 'pt', segments: 2, updatedAt: 'x' } };
  const details = realDetails({ media: [media], stages: stageAt('media') });
  return { ...details, mediaStatus: [{ id: 'media_abc', available: true }] };
}
async function openMedia(details) {
  localApi.setupStatus.mockResolvedValue(gatedSetup(['ffmpeg', 'ffprobe', 'zenity', 'whisper-cli', 'whisper-large-v3']));
  localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details); localApi.jobs.mockResolvedValue({ jobs: [] });
  localApi.transcript.mockResolvedValue({ transcript: { raw: [{ start: 0, end: 1.5, text: 'Olá mundo' }, { start: 1.5, end: 3, text: 'teste' }], current: [{ start: 0, end: 1.5, text: 'Olá mundo' }, { start: 1.5, end: 3, text: 'teste' }], revised: null, revision: 0, srt: '1' } });
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  fireEvent.click(await screen.findByRole('button', { name: /mídias locais/i }));
}

test('mídias: importa vários arquivos e mostra detalhes reais da mídia', async () => {
  const details = mediaDetails(); localApi.chooseMedia.mockResolvedValue({ paths: ['/a.wav', '/b.mp4'] }); localApi.importFiles.mockResolvedValue({ id: 'job_1', state: 'running' });
  await openMedia(details);
  expect(await screen.findByText(/Áudio · 0:03,0/)).toBeInTheDocument();
  expect(screen.getByText(/2 KB · Própria · transcrição bruta/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Visualizar fala.wav' }));
  expect(screen.getByText('/home/fala.wav')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Fechar prévia' }));
  fireEvent.click(screen.getByRole('button', { name: /importar arquivos/i }));
  await waitFor(() => expect(localApi.importFiles).toHaveBeenCalledWith({ path: '/tmp/meu_projeto', sources: ['/a.wav', '/b.mp4'], rights: 'pending' }));
  expect(localApi.chooseMedia).toHaveBeenCalledWith('Importar mídias', true);
});

test('mídias: remover mostra os usos antes de desassociar', async () => {
  const details = mediaDetails(); localApi.mediaUsage.mockResolvedValue({ thumbnail: true, clips: [{ trackId: 'v', clipId: 'c' }], total: 2 }); localApi.removeMedia.mockResolvedValue({});
  await openMedia(details);
  fireEvent.click(await screen.findByRole('button', { name: /remover fala.wav/i }));
  const dialog = await screen.findByRole('alertdialog', { name: /remover do projeto/i });
  expect(within(dialog).getByText(/thumbnail da embalagem e 1 clip/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: /desassociar e remover/i }));
  await waitFor(() => expect(localApi.removeMedia).toHaveBeenCalledWith({ path: '/tmp/meu_projeto', baseRevision: 1, mediaId: 'media_abc', detachUsages: true }));
});

test('mídias: URL exige confirmar direitos; transcrição editada salva revisão', async () => {
  const details = mediaDetails(); localApi.saveTranscript.mockResolvedValue({ revision: 1 });
  localApi.setupStatus.mockResolvedValue(gatedSetup(['ffmpeg', 'ffprobe', 'zenity', 'yt-dlp', 'whisper-cli', 'whisper-large-v3']));
  localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details); localApi.jobs.mockResolvedValue({ jobs: [] });
  localApi.transcript.mockResolvedValue({ transcript: { raw: [{ start: 0, end: 1.5, text: 'Olá mundo' }], current: [{ start: 0, end: 1.5, text: 'Olá mundo' }], revised: null, revision: 0, srt: '1' } });
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i })); fireEvent.click(await screen.findByRole('button', { name: /mídias locais/i }));
  const form = await screen.findByRole('form', { name: /importar por url/i });
  fireEvent.change(within(form).getByPlaceholderText(/https/), { target: { value: 'https://exemplo.com/v' } });
  expect(within(form).getByRole('button', { name: /baixar/i })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Visualizar fala.wav' }));
  const segment = await screen.findByLabelText('Trecho 1');
  expect(screen.getByRole('button', { name: /salvar revisão/i })).toBeDisabled();
  fireEvent.change(segment, { target: { value: 'Olá, mundo!' } });
  expect(screen.getByText(/Original: Olá mundo/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /salvar revisão/i }));
  await waitFor(() => expect(localApi.saveTranscript).toHaveBeenCalledWith({ path: '/tmp/meu_projeto', mediaId: 'media_abc', baseRevision: 0, segments: [{ start: 0, end: 1.5, text: 'Olá, mundo!' }] }));
});

test('pedir mudanças abre diálogo acessível, exige motivo e devolve o foco', async () => {
  const details = realDetails(); localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details); localApi.runProjectAction.mockResolvedValue(realDetails({ ...details.project, revision: 2 }));
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  const opener = await screen.findByRole('button', { name: /pedir mudanças/i }); opener.focus(); fireEvent.click(opener);
  const dialog = screen.getByRole('dialog', { name: 'Pedir mudanças' });
  expect(within(dialog).getByLabelText(/o que precisa mudar/i)).toHaveFocus();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Pedir mudanças' }));
  expect(within(dialog).getByRole('alert')).toHaveTextContent(/escreva o motivo/i);
  expect(localApi.runProjectAction).not.toHaveBeenCalled();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Pedir mudanças' })).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
  fireEvent.click(opener);
  fireEvent.change(screen.getByLabelText(/o que precisa mudar/i), { target: { value: 'Tese fraca' } });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Pedir mudanças' }));
  await waitFor(() => expect(localApi.runProjectAction).toHaveBeenCalledWith(expect.objectContaining({ action: { type: 'stage.request_changes', stageId: 'brief', reason: 'Tese fraca' } })));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('inventário: telas principais não têm controle sem nome acessível e servidor fora do ar avisa', async () => {
  const { auditControls } = await import('./a11y-audit.js');
  const OFFLINE_EVENT = 'contentlab:connection';
  const details = realDetails(); localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details); mockSettings();
  const { container } = render(<App/>);
  await screen.findByRole('button', { name: /abrir meu projeto/i });
  expect(auditControls(container)).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: /abrir meu projeto/i }));
  await screen.findByRole('button', { name: /pedir mudanças/i });
  expect(auditControls(container)).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: /configurações/i }));
  await screen.findByRole('heading', { name: /sobre e diagnóstico/i });
  expect(auditControls(container)).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: /dependências/i }));
  await waitFor(() => expect(auditControls(container)).toEqual([]));
  const { act } = await import('react');
  act(() => { window.dispatchEvent(new CustomEvent(OFFLINE_EVENT, { detail: { online: false } })); });
  expect(screen.getByText(/sem conexão com o servidor local/i)).toBeInTheDocument();
  act(() => { window.dispatchEvent(new CustomEvent(OFFLINE_EVENT, { detail: { online: true } })); });
  expect(screen.queryByText(/sem conexão com o servidor local/i)).not.toBeInTheDocument();
});

test('desligar mostra o trabalho em andamento, confirma e encerra tudo', async () => {
  localApi.serverWork.mockResolvedValue({ work: [{ kind: 'render', label: 'Render meu_projeto', resumes: true }] }); localApi.shutdown.mockResolvedValue({ shuttingDown: true });
  render(<App/>); await screen.findByText(/nenhum projeto recente/i);
  fireEvent.click(screen.getByRole('button', { name: /desligar/i }));
  const dialog = await screen.findByRole('alertdialog', { name: /desligar o content lab/i });
  expect(dialog.closest('.dialog-backdrop-top-layer')?.parentElement).toBe(document.body);
  expect(within(dialog).getByText(/render meu_projeto — continua quando você abrir de novo/i)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Interromper e desligar' }));
  await waitFor(() => expect(localApi.shutdown).toHaveBeenCalledWith(true));
  expect(await screen.findByRole('heading', { name: /content lab desligado/i })).toBeInTheDocument();
  expect(screen.getByText(/npm run app/)).toBeInTheDocument();
});

test('a confirmação de desligamento usa a camada modal nativa quando disponível', async () => {
  const methods = HTMLDialogElement.prototype;
  const showModal = vi.fn(function () { this.setAttribute('open', ''); });
  const close = vi.fn(function () { this.removeAttribute('open'); });
  const originalShowModal = Object.getOwnPropertyDescriptor(methods, 'showModal');
  const originalClose = Object.getOwnPropertyDescriptor(methods, 'close');
  Object.defineProperties(methods, { showModal: { value: showModal, configurable: true }, close: { value: close, configurable: true } });
  try {
    localApi.serverWork.mockResolvedValue({ work: [] });
    render(<App/>);
    fireEvent.click(screen.getByRole('button', { name: /^desligar$/i }));
    const dialog = await screen.findByRole('alertdialog', { name: /desligar o content lab/i });
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog.parentElement).toBe(document.body);
    expect(showModal).toHaveBeenCalledOnce();
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('alertdialog', { name: /desligar o content lab/i })).toBeNull();
    expect(close).toHaveBeenCalledOnce();
    expect(localApi.shutdown).not.toHaveBeenCalled();
  } finally {
    if (originalShowModal) Object.defineProperty(methods, 'showModal', originalShowModal); else delete methods.showModal;
    if (originalClose) Object.defineProperty(methods, 'close', originalClose); else delete methods.close;
  }
});

test('edição oferece montar a timeline automaticamente e recarrega o projeto', async () => {
  const details = realDetails({ stages: stageAt('edit') });
  localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  localApi.productionAssemble.mockResolvedValue({ revision: 9, durationSeconds: 55.9, visualClips: 6, captions: 18 });
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  fireEvent.click(await screen.findByRole('button', { name: /continuar/i }));
  const panel = (await screen.findByRole('heading', { name: /produção assistida/i })).closest('section');
  expect(within(panel).getByText(/montar timeline automaticamente/i)).toBeInTheDocument();
  fireEvent.click(within(panel).getByRole('button', { name: 'Executar: Montar timeline automaticamente' }));
  await waitFor(() => expect(localApi.productionAssemble).toHaveBeenCalledWith({ path: '/tmp/meu_projeto' }));
  expect(await within(panel).findByText(/6 clip\(s\), 18 legenda\(s\), 55.9 s/)).toBeInTheDocument();
  localApi.productionAssemble.mockResolvedValue({ revision: 10, durationSeconds: 55.9, visualClips: 0, sceneClips: 6, images: 4, music: false, sfx: false, captions: 18 });
  fireEvent.click(within(panel).getByRole('button', { name: 'Executar: Montar no estilo HQ' }));
  await waitFor(() => expect(localApi.productionAssemble).toHaveBeenLastCalledWith({ path: '/tmp/meu_projeto', scenes: 'auto', music: false, sfx: false }));
  expect(await within(panel).findByText(/6 cena\(s\) com 4 imagem\(ns\), 18 legenda\(s\)/)).toBeInTheDocument();
});

test('novo projeto: só dois modos de produção, sem escolha de narração, Esc fecha e título vazio avisa', async () => {
  localApi.createProject.mockResolvedValue(realDetails()); render(<App/>); await screen.findByText(/nenhum projeto recente/i);
  fireEvent.click(screen.getByRole('button', { name: /novo projeto/i })); expect(screen.getByRole('dialog', { name: 'Novo vídeo' })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' }); expect(screen.queryByRole('dialog', { name: 'Novo vídeo' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /novo projeto/i })); fireEvent.click(screen.getByRole('button', { name: /criar projeto/i }));
  expect(await screen.findByText(/dê um título ao vídeo/i)).toBeInTheDocument(); expect(localApi.createProject).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Short do herói' } }); fireEvent.click(screen.getByLabelText(/short · 9:16/i));
  expect(screen.getAllByRole('radio', { name: /automático|etapa por etapa/i })).toHaveLength(2);
  expect(screen.queryByLabelText(/voz de ia/i)).not.toBeInTheDocument(); expect(screen.queryByLabelText(/eu gravo/i)).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText(/etapa por etapa/i));
  fireEvent.click(screen.getByRole('button', { name: /criar projeto/i }));
  await waitFor(() => expect(localApi.createProject).toHaveBeenCalledWith(expect.objectContaining({ title: 'Short do herói', type: 'short', aspectRatio: '9:16', mode: 'review', pauseAt: [] })));
});

test('abas do editor andam com as setas', async () => {
  const opened = realDetails().project.stages.map(stage => ({ ...stage, state: ['brief', 'packaging'].includes(stage.id) ? 'approved' : stage.id === 'script' ? 'active' : 'pending' }));
  const details = realDetails({ stages: opened }); localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i })); fireEvent.click(await screen.findByRole('button', { name: /continuar/i }));
  const brief = screen.getByRole('tab', { name: /ideia/i }); fireEvent.click(brief); fireEvent.keyDown(brief, { key: 'ArrowRight' });
  expect(screen.getByRole('tab', { name: /título e thumbnail/i })).toHaveAttribute('aria-selected', 'true'); expect(screen.getByRole('tabpanel')).toBeInTheDocument();
});

test('documentação toca os sons do kit, mostra cenas e fundos com cor e não tem poses', async () => {
  const play = vi.fn().mockResolvedValue(); const pause = vi.fn(); const created = [];
  vi.stubGlobal('Audio', vi.fn(function Audio(src) { this.src = src; this.play = play; this.pause = pause; created.push(this); }));
  localApi.brandDocs.mockResolvedValue({ scenes: [{ id: 'titulo', use: 'Gancho', example: { palavras: ['OI'] } }, { id: 'aparte', use: 'Aparte' }], moods: ['feliz'], backgrounds: ['estrelas', 'meio-tom'], colors: ['amarelo', 'azul'], rules: ['Regra'], captions: ['Short (9:16): legenda o tempo todo.'], sound: ['Um som por evento.'], sfx: [{ name: 'whoosh', use: 'Corte', origin: 'Original (procedural)', available: true }, { name: 'sino', use: 'Sininho', origin: 'CC0', available: true }] });
  render(<App/>); fireEvent.click(screen.getByRole('button', { name: /documentação/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'sino' }));
  expect(created[0].src).toBe('/api/v1/brand/file?kind=sfx&name=sino'); expect(play).toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'sino' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'titulo' })).toHaveAttribute('aria-current', 'true');
  expect(await screen.findByTestId('scene-player')).toHaveTextContent('titulo 16:9');
  fireEvent.click(screen.getByRole('button', { name: '9:16 Short' })); expect(await screen.findByTestId('scene-player')).toHaveTextContent('titulo 9:16');
  fireEvent.click(screen.getByLabelText('Azul')); expect(screen.getAllByTestId('background-player').map(item => item.textContent)).toEqual(['estrelas', 'meio-tom azul']);
  expect(screen.getByRole('button', { name: /aparte/ })).toBeInTheDocument(); // cena sem prévia continua na lista, marcada
  expect(screen.queryByRole('img')).not.toBeInTheDocument(); // sem galeria de poses
  expect(screen.getByText(/legenda o tempo todo/i)).toBeInTheDocument();
  vi.unstubAllGlobals();
});

test('mostra quando a IA espera a decisão e recarrega o que ela mudou', async () => {
  const details = realDetails(); const changed = realDetails({ ...details.project, revision: 2, title: 'Mudado pela IA' });
  localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValueOnce(details).mockResolvedValue(changed);
  localApi.productionLive.mockResolvedValue({ revision: 2, agentWaiting: { stageId: 'brief', since: '2026-01-01T00:00:00Z' } });
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  expect(await screen.findByRole('heading', { name: 'Mudado pela IA' })).toBeInTheDocument();
  expect(await screen.findByText(/a ia está esperando você revisar/i)).toBeInTheDocument();
});

test('configurações escolhem e persistem o modo de voz usado nas duas telas', async () => {
  mockSettings();
  localApi.updateSettings.mockResolvedValue({ ...settingsFixture(), revision: 4, voice: { mode: 'omnivoice', compute:'auto', language:'Portuguese', privateTest:true } });
  render(<App/>);
  fireEvent.click(await screen.findByRole('button', { name: /configurações/i }));
  expect(await screen.findByRole('radio', { name: /gravação manual/i })).toBeChecked();

  fireEvent.click(screen.getByRole('radio', { name: /OmniVoice GGUF/i }));
  fireEvent.click(screen.getByRole('checkbox',{name:/confirmo que este motor/i}));
  fireEvent.click(screen.getByRole('button', { name: /salvar modo de voz/i }));
  await waitFor(() => expect(localApi.updateSettings).toHaveBeenCalledWith({ baseRevision: 3, voice: { mode: 'omnivoice', compute:'auto', language:'Portuguese', privateTest:true,precision:'BF16' } }));
  expect(await screen.findByText('Modo de voz salvo.')).toBeInTheDocument();
});

test('etapa aprovada abre só para ver: conteúdo visível, nada salvo e sem aprovar', async () => {
  const base = realDetails();
  const stages = base.project.stages.map(stage => ({ ...stage, state: stage.id === 'brief' ? 'approved' : stage.id === 'packaging' ? 'active' : 'pending' }));
  const details = realDetails({ stages, creative: { ...base.project.creative, brief: { thesis: 'Tese aprovada', audience: 'Público', promise: 'Promessa', notes: '' } } });
  localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Ver Ideia' }));
  const thesis = screen.getByDisplayValue('Tese aprovada');
  expect(thesis).toHaveAttribute('readonly');
  fireEvent.change(thesis, { target: { value: 'Outra' } });
  expect(screen.getAllByText('Só visualização').length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: /aprovar e seguir/i })).not.toBeInTheDocument();
  await new Promise(resolve => setTimeout(resolve, 700));
  expect(localApi.runProjectAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /ir para a etapa atual/i }));
  expect(screen.getByRole('heading', { name: /título e thumbnail/i })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /aprovar e seguir/i })).toBeInTheDocument();
});


test('áudio final sem transcrição bloqueia aprovação da Narração', async () => {
  const base = realDetails();
  const stages = base.project.stages.map((stage, index) => ({ ...stage, state: index < 4 ? 'approved' : index === 4 ? 'active' : 'pending' }));
  const media = [{ id: 'media_voice', kind: 'audio', role: 'narration', transcript: null }];
  const initial = realDetails({ stages, narrationBy: 'creator', narrationMediaId: 'media_voice', media });
  const advanced = realDetails({ ...initial.project, revision: 2, stages: stages.map(stage => ({ ...stage, state: stage.id === 'narration' ? 'approved' : stage.id === 'edit' ? 'active' : stage.state })) });
  localApi.listProjects.mockResolvedValue({ projects: [initial.card] });
  localApi.openProject.mockResolvedValue(initial);
  localApi.productionLive.mockResolvedValue({ revision: 1, agentWaiting: null });
  localApi.runProjectAction.mockResolvedValue(advanced);
  render(<App/>);
  fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  expect(await screen.findByRole('button', { name: /aprovar e seguir/i })).toBeDisabled();
  expect(localApi.runProjectAction).not.toHaveBeenCalled();
  expect(await screen.findByText('Para aprovar, falta: transcrição palavra por palavra da narração.')).toBeInTheDocument();
});

test('mostra três recentes e pesquisa todos os projetos pelo nome sem exigir acentos', async () => {
  localApi.listProjects.mockResolvedValue({ projects: Array.from({ length: 5 }, (_, index) => cardWith({ id: `project_${index}`, title: index === 4 ? 'Narração do Venom' : `Projeto ${index}`, path: `/tmp/project_${index}`, openedAt: `2026-11-${10 + index}T12:00:00Z` })) });
  render(<App/>);
  await screen.findByRole('button', { name: 'Abrir Narração do Venom' });
  expect(screen.getAllByRole('button', { name: /^Retomar / })).toHaveLength(3);
  expect(screen.getAllByRole('button', { name: /^Abrir (Projeto|Narração)/ })).toHaveLength(5);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Pesquisar por nome' }), { target: { value: 'narracao' } });
  expect(screen.getByRole('button', { name: 'Abrir Narração do Venom' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Abrir Projeto 0' })).not.toBeInTheDocument();
});

test('clicar na miniatura abre o editor da versão e Esc o fecha', async () => {
  const base = realDetails();
  const stages = base.project.stages.map(stage => ({ ...stage, state: stage.id === 'brief' ? 'approved' : stage.id === 'packaging' ? 'active' : 'pending' }));
  const details = realDetails({ stages });
  localApi.listProjects.mockResolvedValue({ projects: [details.card] }); localApi.openProject.mockResolvedValue(details);
  render(<App/>); fireEvent.click(await screen.findByRole('button', { name: /abrir meu projeto/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Ver Ideia' })); fireEvent.click(screen.getByRole('button', { name: /ir para a etapa atual/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Editar thumbnail A' }));
  expect(await screen.findByTestId('thumb-preview')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('dialog', { hidden: true }), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByTestId('thumb-preview')).not.toBeInTheDocument());
});


test('Liberar espaço na home pede prévia e confirmação; cancelar não apaga nada', async () => {
  localApi.storagePublishedPreview.mockResolvedValue({ token: 'preview-token', projects: [{ id: '1', name: 'Publicado', count: 2, bytes: 128 }], bytes: 128, ignored: [] });
  localApi.storagePublishedCleanup.mockResolvedValue({ count: 2, bytes: 128, ignored: [] });
  render(<App/>);
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Liberar espaço' }));
  await screen.findByRole('heading', { name: 'Projetos locais' });
  open();
  expect(screen.getByRole('spinbutton')).toHaveValue(7);
  fireEvent.click(screen.getByRole('button', { name: 'Ver prévia' }));
  await screen.findByText('Publicado: 2 itens, 128 bytes');
  expect(localApi.storagePublishedPreview).toHaveBeenLastCalledWith({ days: 7 });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(localApi.storagePublishedCleanup).not.toHaveBeenCalled();
  open();
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '10' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ver prévia' }));
  fireEvent.click(await screen.findByRole('button', { name: /confirmar remoção/i }));
  expect(localApi.storagePublishedPreview).toHaveBeenLastCalledWith({ days: 10 });
  expect(localApi.storagePublishedCleanup).toHaveBeenCalledExactlyOnceWith({ token: 'preview-token' });
  expect(await screen.findByText('Liberação concluída: 128 bytes removidos.')).toBeInTheDocument();
});
