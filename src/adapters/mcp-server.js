#!/usr/bin/env node
import { thumbnailVariantSchema } from '../core/thumbnail.js';
import { postInputSchema } from '../core/post.js';
import { editScript, scriptChapters, scriptChaptersSchema, scriptEditSchema } from '../core/script.js';
// MCP do Content Lab: o agente comanda o app real (mesmo núcleo, pastas e Recentes da interface)
// pela API local. Trabalhos longos (narração, render, importação) devolvem um jobId na hora;
// narração/importação podem usar `job_wait`; render é envio à fila e fim do turno.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { FLOW_STAGES } from '../core/contracts.js';
import { registerMediaTools } from './mcp-media-tools.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.CONTENTLAB_PORT || 4173);
const base = `http://127.0.0.1:${port}/api/v1`;
const headers = { 'content-type': 'application/json', 'x-contentlab-client': '1' };
const TERMINAL = new Set(['completed', 'failed', 'cancelled']);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

class AppError extends Error { constructor(message, code, details) { super(message); this.code = code; this.details = details; } }
async function api(route, body, { method = body === undefined ? 'GET' : 'POST' } = {}) {
  let response;
  try { response = await fetch(`${base}${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new AppError('O Content Lab não está aberto. Use a ferramenta contentlab_start.', 'APP_OFFLINE'); }
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new AppError(value.error || `Falha ${response.status}`, value.code || null, value.details);
  return value;
}
async function running() { try { return (await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } }
const text = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
const failure = error => ({ isError: true, content: [{ type: 'text', text: JSON.stringify({ error: error.message, code: error.code || null, details: error.details || null }) }] });
const tool = (server, name, description, inputSchema, handler) => server.registerTool(name, { description, inputSchema }, async (args, extra) => { try { return text(await handler(args, extra)); } catch (error) { return failure(error); } });

const projectPath = z.string().describe('Caminho da pasta do projeto (campo `path` de project_create/project_list).');
const stageId = z.enum(FLOW_STAGES);

async function summary(path) { return api('/production/summary', { path }); }
async function currentStage(path, wanted) { const value = await summary(path); const stage = wanted ? value.stages.find(item => item.id === wanted) : value.currentStage; if (!stage) throw new AppError('Não há etapa ativa: o projeto está concluído', 'NO_ACTIVE_STAGE'); return { value, stageId: stage.id }; }
async function openProject(path) { return api('/projects/open', { path }); }

async function findJob(path, jobId) {
  if (jobId.startsWith('render_')) { const job = (await api('/render/jobs', { path })).jobs.find(item => item.id === jobId); return job && { id: job.id, kind: 'render', state: job.state, progress: job.progress, phase: job.phase, error: job.error, output: job.output }; }
  const job = (await api(`/jobs?path=${encodeURIComponent(path)}`)).jobs.find(item => item.id === jobId);
  return job && { id: job.id, kind: job.kind, state: job.state, progress: job.progress, phase: job.progress?.phase, error: job.error, result: job.result };
}

export function createMcpServer() {
  const server = new McpServer({ name: 'content-lab', version: '2.1.0' }, { instructions: [
    'Content Lab produz vídeos localmente (ideia → título e thumbnail → roteiro → mídia → narração → edição → render). Nunca publica nada.',
    'A pessoa acompanha pelo app: logo depois de project_create (ou ao retomar um projeto), chame contentlab_open com o path do projeto. Ele abre o projeto no navegador padrão dela, e a tela se atualiza sozinha enquanto você trabalha.',
    'Modo composição (jeito principal): o vídeo inteiro é uma composição Remotion do kit de motion do Content Lab (ritmo e movimento conforme a função, personagem do projeto em poses quando útil, cenas da obra, som em eventos relevantes). Leia motion_kit. Fluxo: importe CENAS DAS OBRAS citadas (imagens/vídeos com direitos confirmados, nomes de arquivo descritivos como batman-1940.jpg ajudam a casar com a fala) e uma trilha licenciada (media_import_files com role music); narração + narration_transcribe; motion_plan_auto; motion_preview e abra os PNG; ajuste com motion_plan_set (mais evidência da obra onde a fala cita algo, menos texto genérico); render_start. Vídeo sem narração: escreva os beats direto em motion_plan_set com narration=false. Não invente falas canônicas de personagens. A etapa Edição do app mostra ao vivo o plano, as prévias e o vídeo renderizado; quando a pessoa voltar ao chat, depois de conferir o render concluído e as thumbnails, conclua a Edição (stage_approve em autonomous, ou stage_wait_decision em review) para a pessoa conferir o resultado final na Revisão, com as pastas do vídeo e das thumbnails.',
    'Roteiro: prefira creative_write com script.chapters para a primeira versão; depois script_get e script_edit para mudanças locais. Cada capítulo tem id, title e blocks; cada bloco tem id, type (narration, scene, direction), title e text. Só narration.text é falado; títulos, cenas, direção e fontes nunca entram na voz. scene descreve o trecho audiovisual: não insere sozinho áudio original nem pausa na composição. Confira e monte esses trechos explicitamente antes de certificar o render.',
    'Fluxo típico: contentlab_start → project_create → contentlab_open → creative_write (brief) → aprovar/aguardar → creative_write (packaging: títulos) → aprovar/aguardar → creative_write (script) → … → media_import_files (imagens do assunto; trilha licenciada com role music) → narration_generate + job_wait → narration_assemble + job_wait → narration_transcribe + job_wait → motion_plan_auto → motion_preview → motion_plan_set (ajustes) → thumbnails_generate → render_start → avisar que entrou na fila e encerrar o turno. Quando a pessoa voltar: job_status → conferir o render concluído → deliverable_build → project_export.',
    'Antes de project_create, combine o fluxo com a pessoa (uma pergunta só): tudo automático até o render (mode autonomous) ou etapa por etapa, esperando o OK dela a cada uma (mode review). Nos dois casos ela pode voltar numa etapa depois. Nas esperas, avise no chat o que revisar e use stage_wait_decision: o app mostra o aviso, e o botão Aprovar e seguir (ou Pedir mudanças) devolve a decisão para você. A espera não trava a conversa: se a pessoa aprovar pelo chat, use stage_approve com userApproved=true e siga.',
    'Quem narra é decidido na ETAPA NARRAÇÃO, não ao criar o projeto: narrationBy começa null. Ao chegar nela, chame voice_options. Com perfil de voz gravado, confirme com a pessoa e use project_flow_set narrationBy="ai" antes de narration_generate. Sem perfil, a voz de IA fica bloqueada: narrationBy só pode ser "creator" — peça para ela gravar a própria voz na etapa Narração do app (ou gravar o perfil em “Minha voz”, cerca de 60 s de leitura, se quiser a voz clonada), espere e rode narration_transcribe. A narração por IA é sempre a voz clonada da própria pessoa; não existe voz genérica.',
    'Em cada etapa: preencha o que project_get indica como `missing`. Se o projeto está em modo `review`, chame stage_wait_decision e espere a pessoa aprovar no app; só use stage_approve com userApproved=true quando a pessoa aprovar no chat. Em modo `autonomous` (a pessoa pediu para não aprovar), use stage_approve direto.',
    'Montar a narração NÃO transcreve sozinho: a pessoa pode tratar o áudio fora antes. Quando o áudio final estiver definido, rode narration_transcribe + job_wait (Whisper large-v3 completo, tempos por palavra) e leia narration_transcript (paginado) antes de editar. Se a transcrição falhar ou faltar dependência, o áudio é preservado; corrija e rode de novo. A aprovação de Narração e a conclusão da edição exigem a transcrição pronta do áudio final.',
    'Narração, montagem, transcrição e importação devolvem jobId: use job_wait enquanto necessário. Render, transcrição, voz de IA e montagem WAV compartilham a fila global FIFO, com um trabalho por vez. queue_list mostra a fila de todos os projetos; os controles também ficam na aba Fila de processamento. Render é diferente: render_start só envia à fila. Confirme o envio, avise brevemente e encerre o turno, inclusive no modo autonomous. Não use job_wait para acompanhar render, não consulte porcentagens repetidamente, não durma para acompanhar, não crie monitor e não prometa retorno automático. O app renderiza em segundo plano; espere a pessoa voltar ao chat. Nessa nova interação, consulte job_status uma vez; se ainda estiver rodando, informe e encerre. A voz clonada é lenta (~30 s por segundo de fala em CPU): avise antes de começar e dê o tempo estimado.',
  ].join('\n') });

  tool(server, 'contentlab_status', 'Diz se o Content Lab está aberto, a versão, dependências prontas, vozes e perfis disponíveis.', {}, async () => {
    if (!(await running())) return { running: false, hint: 'Use contentlab_start para abrir o app.' };
    const [about, setup] = await Promise.all([api('/about'), api('/setup/status')]);
    const ready = id => setup.items.find(item => item.id === id)?.ready || false;
    const profiles = (await api('/narration/profiles-list', {}).catch(() => ({ profiles: [] }))).profiles;
    return { running: true, url: `http://127.0.0.1:${port}/`, version: about.app.version, essentialsReady: setup.essentialsReady, narration: { cloned: ready('voxcpm2'), profiles }, transcription: ready('whisper-cli') && ready('whisper-large-v3'), urlImport: ready('yt-dlp'), missingOptional: setup.items.filter(item => !item.ready && !item.required).map(item => ({ id: item.id, label: item.label })) };
  });

  tool(server, 'contentlab_start', 'Abre o Content Lab em segundo plano (interface + API) se ainda não estiver aberto. Não abre o navegador a menos que openBrowser=true.', { openBrowser: z.boolean().default(false) }, async ({ openBrowser }) => {
    if (await running()) return { running: true, alreadyRunning: true, url: `http://127.0.0.1:${port}/` };
    const child = spawn(process.execPath, [path.join(root, 'scripts', 'start.mjs'), ...(openBrowser ? [] : ['--no-browser'])], { cwd: root, stdio: 'ignore', env: { ...process.env, CONTENTLAB_PORT: String(port) } });
    await new Promise(resolve => child.on('exit', resolve));
    for (let attempt = 0; attempt < 40 && !(await running()); attempt += 1) await sleep(250);
    if (!(await running())) throw new AppError('O Content Lab não abriu; veja .contentlab/logs/server.log', 'START_FAILED');
    return { running: true, url: `http://127.0.0.1:${port}/` };
  });

  tool(server, 'contentlab_open', 'Abre o Content Lab no navegador padrão da pessoa, direto no projeto (path), para ela acompanhar o trabalho e aprovar etapas. Liga o app se ele estiver desligado.', { path: projectPath.optional() }, async ({ path: project }) => {
    if (!(await running())) {
      const child = spawn(process.execPath, [path.join(root, 'scripts', 'start.mjs'), '--no-browser'], { cwd: root, stdio: 'ignore', env: { ...process.env, CONTENTLAB_PORT: String(port) } });
      await new Promise(resolve => child.on('exit', resolve));
      for (let attempt = 0; attempt < 40 && !(await running()); attempt += 1) await sleep(250);
      if (!(await running())) throw new AppError('O Content Lab não abriu; veja .contentlab/logs/server.log', 'START_FAILED');
    }
    const url = `http://127.0.0.1:${port}/${project ? `?project=${encodeURIComponent(project)}` : ''}`;
    const [command, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
    const opener = spawn(command, args, { detached: true, stdio: 'ignore' });
    const opened = await new Promise(resolve => { opener.once('error', () => resolve(false)); opener.once('spawn', () => resolve(true)); });
    opener.unref();
    return opened ? { opened: true, url } : { opened: false, url, hint: 'Não consegui abrir o navegador: passe este endereço para a pessoa abrir.' };
  });

  tool(server, 'contentlab_stop', 'Desliga o Content Lab. Sem force, recusa e lista o trabalho em andamento.', { force: z.boolean().default(false) }, async ({ force }) => api('/server/shutdown', { force }));

  tool(server, 'project_list', 'Lista os projetos dos Recentes (productionId VD_0003/SH_0004, título, tipo, etapa, estado de publicação none/scheduled/published, caminho).', {}, async () => ({ projects: (await api('/projects')).projects.map(item => ({ id: item.id, productionId: item.productionId ?? null, title: item.title, type: item.type, aspectRatio: item.aspectRatio, stage: item.stage, status: item.status, publicationState: item.publicationState ?? 'none', publishedAt: item.publishedAt ?? null, path: item.path })) }));

  const flowFields = {
    mode: z.enum(['review', 'autonomous']).describe('"autonomous": vai da ideia ao render sozinho e entrega; "review": para ao fim de cada etapa e espera o OK da pessoa'),
    narrationBy: z.enum(['ai', 'creator']).describe('Decidido na etapa Narração. "ai": voz clonada da própria pessoa (exige perfil gravado em “Minha voz”); "creator": ela grava os takes no app e o agente não gera voz'),
  };
  const flowOf = project => ({ mode: project.mode, narrationBy: project.narrationBy ?? null });

  tool(server, 'project_create', 'Cria um projeto real (aparece nos Recentes do app) com ID de produção próprio (productionId: VD_0003 para longo, SH_0004 para Short; uma sequência só, nunca reutilizada, imutável; não digite número no título) e o fluxo combinado com a pessoa: tudo automático até o render ou etapa por etapa. Quem narra NÃO se decide aqui: fica para a etapa Narração.', {
    title: z.string().min(1).max(120), type: z.enum(['long', 'short']), aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5']).optional(),
    mode: flowFields.mode.default('review'),
  }, async ({ title, type, aspectRatio, mode }) => { const created = await api('/projects/create', { title, type, aspectRatio: aspectRatio || (type === 'short' ? '9:16' : '16:9'), mode }); return { path: created.path, id: created.project.id, productionId: created.project.productionId ?? null, revision: created.project.revision, ...flowOf(created.project), aspectRatio: created.project.aspectRatio }; });

  tool(server, 'project_flow_set', 'Muda o fluxo de um projeto: o modo (automático ou etapa por etapa) e, na etapa Narração, quem narra. narrationBy="ai" é recusado enquanto não houver perfil de voz gravado.', { path: projectPath, mode: flowFields.mode.optional(), narrationBy: flowFields.narrationBy.optional() }, async ({ path, ...changes }) => {
    const { project } = await openProject(path);
    const updated = await api('/projects/action', { path, baseRevision: project.revision, action: { type: 'project.update', ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)) } });
    return { revision: updated.project.revision, ...flowOf(updated.project) };
  });

  tool(server, 'project_publication_set', 'Registra, ou desfaz, a publicação do projeto: marcação manual da pessoa. O Content Lab nunca publica nem agenda no YouTube; isto só guarda o que ela fez lá. Só use quando a pessoa disser que o vídeo já está no ar ou que já agendou. publishedAt AAAA-MM-DD pode ser FUTURA: published=true com data depois de hoje (data local) = “agendado”; quando o dia chega, vira “publicado” sozinho, sem nova chamada. null = data desconhecida (conta como publicado). Publicados e agendados somem do filtro “Em produção”.', { path: projectPath, published: z.boolean(), publishedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), url: z.string().url().nullable().optional() }, async ({ path, ...value }) => {
    const { project } = await openProject(path);
    const updated = await api('/projects/action', { path, baseRevision: project.revision, action: { type: 'publication.set', ...value } });
    return { revision: updated.project.revision, publication: updated.project.publication, publicationState: updated.card?.publicationState ?? 'none' };
  });

  tool(server, 'project_get', 'Resumo do projeto: etapa atual e o que falta, estados das etapas, pedidos de mudança, textos, mídias e timeline.', { path: projectPath }, async ({ path }) => summary(path));

  tool(server, 'creative_write', 'Escreve/atualiza ideia (brief), roteiro (script) e embalagem (packaging). Campos omitidos são mantidos.', {
    path: projectPath,
    brief: z.object({ thesis: z.string(), audience: z.string(), promise: z.string(), notes: z.string() }).partial().optional(),
    script: z.object({ chapters: scriptChaptersSchema.describe('Capítulos ordenados com blocos narration (só fala), scene (descrição de cena/som original, não narrada) e direction (instruções, não narradas). Títulos nunca são narrados.'), sources: z.string(), visual: z.string(), hook: z.string(), development: z.string(), payoff: z.string() }).partial().optional(),
    packaging: z.object({ titleA: z.string(), titleB: z.string().describe('Só no vídeo longo: Short tem um título só (titleA), sem teste A/B'), description: z.string(), tags: z.string(), seo: z.string() }).partial().optional(),
  }, async ({ path, brief, script, packaging }) => {
    const { project } = await openProject(path);
    const creative = structuredClone(project.creative);
    if (brief) creative.brief = { ...creative.brief, ...brief };
    if (script) creative.script = { ...creative.script, ...script };
    if (packaging) creative.packaging = { ...creative.packaging, ...packaging };
    const updated = await api('/projects/action', { path, baseRevision: project.revision, action: { type: 'creative.update', creative } });
    return { revision: updated.project.revision, currentStage: (await summary(path)).currentStage };
  });

  tool(server, 'google_archive', 'Consulta os metadados e links do acervo da planilha do canal, mesmo sem arquivos locais. Somente leitura.', { query:z.string().optional(),type:z.enum(['LONGO','SHORT']).optional(),status:z.string().optional() }, input => api('/google/archive',input));
  tool(server, 'google_status', 'Lê conexão Google, estrutura vinculada e estado de sincronização. Nunca retorna credenciais.', {}, () => api('/google/status'));
  tool(server, 'google_inspect', 'Valida pasta e planilha Google autorizadas, sem criar nem sobrescrever dados.', { rootId: z.string().optional(), spreadsheetId: z.string().optional() }, input => api('/google/inspect', input));
  tool(server, 'google_prepare', 'Prepara a estrutura autorizada em Configurações: reutiliza identidades e cria só pastas/abas ausentes; bloqueia cabeçalhos incompatíveis.', { rootId: z.string().optional(), spreadsheetId: z.string().optional() }, input => api('/google/prepare', input));
  tool(server, 'google_sync', 'Sincroniza dados e Docs dos projetos com a conta configurada. Preserva publicação/aprovação manual e bloqueia conflitos remotos.', { path: projectPath.optional(), reconcile: z.boolean().optional() }, input => api('/google/sync', input));

  tool(server, 'script_get', 'Lê só o roteiro em capítulos/blocos, fontes e revisão. Use antes de script_edit; evita buscar o projeto inteiro. Títulos não são fala.', { path: projectPath }, async ({ path }) => {
    const { project } = await openProject(path);
    return { revision: project.revision, chapters: scriptChapters(project.creative.script), sources: project.creative.script.sources };
  });

  tool(server, 'script_edit', 'Edita capítulos/blocos por IDs estáveis em lote atômico: adicionar, atualizar, remover ou mover (inclusive entre capítulos). beforeId omitido insere no fim. Só narration.text vai para a voz; scene e direction são instruções. Leia script_get antes; preserve blocos não alterados.', {
    path: projectPath, baseRevision: z.number().int().positive(), dryRun: z.boolean().default(false), operations: z.array(scriptEditSchema).min(1).max(100),
  }, async ({ path, baseRevision, dryRun, operations }) => {
    const { project } = await openProject(path);
    if (baseRevision !== project.revision) throw new AppError('O roteiro mudou; leia script_get e refaça a edição.', 'REVISION_CONFLICT', { expected: baseRevision, actual: project.revision });
    const script = editScript(project.creative.script, operations);
    if (dryRun) return { dryRun: true, revision: project.revision, chapters: script.chapters };
    const updated = await api('/projects/action', { path, baseRevision, action: { type: 'creative.update', creative: { ...project.creative, script } } });
    return { revision: updated.project.revision, chapters: script.chapters.map(chapter => ({ id: chapter.id, title: chapter.title, blocks: chapter.blocks.map(block => ({ id: block.id, type: block.type })) })) };
  });

  tool(server, 'stage_approve', 'Aprova a etapa atual (ou stageId). Permitido se o projeto está em modo "autonomous" ou se a pessoa aprovou explicitamente no chat (userApproved=true).', { path: projectPath, stageId: stageId.optional(), userApproved: z.boolean().default(false) }, async ({ path, stageId: wanted, userApproved }) => {
    const { project } = await openProject(path);
    if (project.mode !== 'autonomous' && !userApproved) throw new AppError('Projeto em modo revisão: espere a pessoa aprovar no app (stage_wait_decision) ou peça a aprovação no chat', 'APPROVAL_REQUIRED');
    const { stageId: target } = await currentStage(path, wanted);
    if (!userApproved && (project.pauseAt || []).includes(target)) throw new AppError(`A pessoa pediu para revisar a etapa "${target}": avise no chat e espere com stage_wait_decision`, 'PAUSE_POINT');
    const stage = project.stages.find(item => item.id === target);
    const updated = await api('/projects/action', { path, baseRevision: project.revision, action: { type: 'stage.approve', stageId: target, expectedRevision: stage.revision, author: project.mode === 'autonomous' ? 'agente (modo autônomo, MCP)' : 'usuário (aprovado no chat, MCP)' } });
    const next = updated.project.stages.find(item => ['active', 'changes_requested', 'invalidated'].includes(item.state));
    return { approved: target, revision: updated.project.revision, nextStage: next?.id || null, done: !next };
  });

  tool(server, 'stage_request_changes', 'Registra um pedido de mudança na etapa atual (ou stageId).', { path: projectPath, stageId: stageId.optional(), reason: z.string().min(1) }, async ({ path, stageId: wanted, reason }) => {
    const { project } = await openProject(path); const { stageId: target } = await currentStage(path, wanted);
    const updated = await api('/projects/action', { path, baseRevision: project.revision, action: { type: 'stage.request_changes', stageId: target, reason, author: 'agente (MCP)' } });
    return { stageId: target, revision: updated.project.revision };
  });

  tool(server, 'stage_wait_decision', 'Espera a pessoa aprovar ou pedir mudança na etapa (no app). Retorna ao decidir ou após timeoutSeconds com waiting=true; chame de novo.', { path: projectPath, stageId: stageId.optional(), timeoutSeconds: z.number().int().min(1).max(600).default(50) }, async ({ path, stageId: wanted, timeoutSeconds }) => api('/production/wait', { path, stageId: wanted, timeoutSeconds }));

  registerMediaTools(server, { tool, api, projectPath });

  tool(server, 'media_import_files', 'Importa arquivos locais (vídeo, áudio, imagem). rights: owned (é seu), licensed, authorized; nunca declare direitos que a pessoa não confirmou.', { path: projectPath, files: z.array(z.string()).min(1).max(200), rights: z.enum(['owned', 'licensed', 'authorized', 'pending']), role: z.enum(['content', 'music', 'sfx']).optional().describe('music para a trilha licenciada (ex.: YouTube Audio Library); content para imagens/vídeos do assunto'), obra: z.enum(['filme', 'desenho', 'serie', 'jogo', 'hq', 'outro']).optional().describe('Tipo da obra das mídias: filme, desenho e série saem espelhados e com filtro de TV forte por padrão no kit; jogo e HQ não') }, async ({ path, files, rights, role, obra }) => { const job = await api('/media/import-files', { path, sources: files, rights, role, obra }); return { jobId: job.id, hint: 'Use job_wait.' }; });

  tool(server, 'media_import_url', 'Baixa mídia de uma URL (yt-dlp). Exige que a pessoa tenha confirmado os direitos.', { path: projectPath, url: z.string().url(), rights: z.enum(['owned', 'licensed', 'authorized']), rightsConfirmedByUser: z.literal(true) }, async ({ path, url, rights }) => { const job = await api('/media/import-url', { path, url, rights, rightsConfirmed: true }); return { jobId: job.id, hint: 'Use job_wait.' }; });

  tool(server, 'character_import', 'Importa um pacote de personagem para o projeto: pasta com os PNGs das poses (gesto e expressão desenhados; -b, -2 são variantes) e catalogo.json (poses → arquivos, gesto, tons). As poses viram mídia com papel character e o plano automático passa a ter apartes e a cena personagem, escolhendo a pose pelo tom da fala. Sem personagem, o vídeo sai sem eles. dryRun=true só valida. Exige direitos confirmados pela pessoa.', { path: projectPath, folder: z.string().describe('Pasta do pacote (com catalogo.json, ou com poses/catalogo.json)'), rights: z.enum(['owned', 'licensed', 'authorized']).default('owned'), rightsConfirmedByUser: z.literal(true), dryRun: z.boolean().default(false) }, async ({ path, folder, rights, dryRun }) => api('/character/import', { path, folder, rights, rightsConfirmed: true, dryRun }));

  tool(server, 'media_generate_slides', 'Gera um slide (imagem com texto) por cena do roteiro, para vídeos sem filmagem própria.', { path: projectPath }, async ({ path }) => api('/production/slides', { path }));

  tool(server, 'voice_options', 'Perfis de voz clonada da pessoa (gravados em “Minha voz”, com consentimento). Sem perfil não existe narração por IA: ela mesma grava os takes.', {}, async () => {
    const setup = await api('/setup/status'); const ready = id => setup.items.find(item => item.id === id)?.ready || false;
    const profiles = (await api('/narration/profiles-list', {}).catch(() => ({ profiles: [] }))).profiles;
    return {
      ready: ready('voxcpm2') && profiles.length > 0,
      profiles,
      install: ready('voxcpm2') ? null : 'Instale "VoxCPM2 (voz clonada)" em Dependências',
      note: profiles.length
        ? 'Lenta em CPU (~30 s por segundo de fala). Confirme narrationBy="ai" com project_flow_set antes de gerar.'
        : 'Nenhum perfil: a voz de IA está bloqueada. Peça para a pessoa gravar a voz dela em “Minha voz” (cerca de 60 s de leitura) ou use narrationBy="creator" e espere ela gravar os takes na etapa Narração.',
    };
  });

  tool(server, 'narration_generate', 'Gera a narração das cenas do roteiro com a voz clonada da pessoa (profileId de voice_options). Devolve jobId. Lenta em CPU: avise antes.', {
    path: projectPath, profileId: z.string().optional(),
  }, async ({ path, profileId }) => {
    const { project } = await openProject(path);
    if (project.narrationBy === 'creator') throw new AppError('A pessoa vai gravar a própria voz: peça para gravar e montar a narração no app (Narração) e espere com stage_wait_decision; depois rode narration_transcribe', 'CREATOR_RECORDS');
    const profiles = (await api('/narration/profiles-list', {}).catch(() => ({ profiles: [] }))).profiles;
    if (!profiles.length) throw new AppError('Nenhum perfil de voz: peça para a pessoa gravar a voz dela em “Minha voz” no app, ou combine narrationBy="creator"', 'VOICE_PROFILE_REQUIRED');
    const chosen = profileId || profiles[0].id;
    if (!profiles.some(item => item.id === chosen)) throw new AppError(`Perfil desconhecido: ${chosen} (veja voice_options)`, 'UNKNOWN_PROFILE');
    if (project.narrationBy !== 'ai') await api('/projects/action', { path, baseRevision: project.revision, action: { type: 'project.update', narrationBy: 'ai' } });
    const job = await api('/narration/generate', { path, profileId: chosen });
    return { jobId: job.id, label: job.label, profileId: chosen, hint: 'Use job_wait; depois narration_assemble.' };
  });

  tool(server, 'narration_assemble', 'Junta os takes gerados mais recentes (um por cena, na ordem do roteiro) numa narração tratada (WAV 48 kHz, loudness medido): limpeza por IA (DeepFilterNet3), respiros silenciados e pausas encurtadas (Silero VAD), compressão e volume. A voz clonada já sai limpa: por padrão só junta e acerta o volume (-16 LUFS); limpeza e cortes são opcionais e ficam desligados se o modelo não estiver instalado. Devolve jobId.', { path: projectPath, aiDenoise: z.boolean().optional(), removeBreaths: z.boolean().optional(), trimPauses: z.boolean().optional(), maxPauseSeconds: z.number().min(0.15).max(2).optional(), targetLufs: z.number().min(-24).max(-10).optional() }, async ({ path, ...overrides }) => {
    const state = await api('/narration/state', { path });
    const generated = state.narration.takes.filter(take => take.origin === 'generated' && !take.stale);
    const bySceneLatest = new Map(); for (const take of generated) bySceneLatest.set(take.sceneId, take);
    const takeIds = state.scenes.map(scene => bySceneLatest.get(scene.id)?.id).filter(Boolean);
    if (!takeIds.length) throw new AppError('Nenhuma cena narrada ainda: use narration_generate', 'NARRATION_MISSING');
    const setup = await api('/setup/status'); const ready = id => setup.items.find(item => item.id === id)?.ready || false;
    // Cenas geradas pela voz clonada já saem limpas: por padrão só junta e acerta o volume.
    const treatment = { aiDenoise: false, removeBreaths: false, trimPauses: false, compress: false, normalize: true, targetLufs: -16, ...Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== undefined)) };
    const off = [];
    if (treatment.aiDenoise && !ready('deepfilternet')) { treatment.aiDenoise = false; off.push('limpeza por IA (instale deepfilternet)'); }
    if ((treatment.removeBreaths || treatment.trimPauses) && !(ready('whisper-cli') && ready('silero-vad'))) { treatment.removeBreaths = false; treatment.trimPauses = false; off.push('pausas e respiros (instale whisper-cli com silero-vad)'); }
    const job = await api('/narration/assemble', { path, baseRevision: state.narration.revision, takeIds, treatment });
    return { jobId: job.id, scenes: takeIds.length, treatment, ...(off.length ? { disabled: off } : {}), hint: 'Use job_wait. A montagem não transcreve: depois rode narration_transcribe + job_wait e leia narration_transcript para editar.' };
  });

  tool(server, 'motion_kit', 'Kit de motion do Content Lab (modo composição, o jeito principal de montar vídeos): regras de ritmo, cenas com props e exemplos, posts 1:1 (campo posts: cards de carrossel, divulgação, quiz e enquete; post_generate, aba Posts), humores, formato do pacote de personagem, SFX e fundos. Leia antes de escrever ou ajustar beats.', {}, async () => api('/production/motion-kit', {}));
  tool(server, 'kit_docs', 'Documentação do kit (a mesma da aba Documentação): cenas, cards de post 1:1 (post_generate), fundos, humores, regras de legenda e som e onde cada SFX entra.', {}, async () => api('/brand/docs'));

  tool(server, 'motion_plan_auto', 'Gera o roteiro em beats do vídeo inteiro: frases do roteiro nos tempos reais da narração (rode narration_transcribe antes), cenas da obra citadas pelo nome quando são ditas, personagem do projeto reagindo (se houver; importe com character_import), números contando, palavras gigantes no gancho, CTA no fim e SFX em eventos relevantes. Grava no projeto e devolve o plano e avisos. Depois revise com motion_preview e ajuste com motion_plan_set.', { path: projectPath, music: z.boolean().default(true).describe('Usa a trilha importada (papel music) com ducking'), transicoes: z.enum(['empurrar', 'fluida']).default('empurrar').describe('empurrar (padrão): wipe de empurrar entre beats de tipos diferentes, janela do título do gancho para a primeira cena da obra e glitch em erro/discordância; fluida: só a fusão fluida'), duracaoTransicao: z.number().min(0.15).max(3).optional().describe('Duração (s, 0,15–3) gravada em cada beat que o plano automático faz entrar com transição; sem o campo, cada transição usa o padrão dela') }, async args => api('/production/motion-auto', args));

  tool(server, 'motion_plan_get', 'Plano de motion atual do projeto (beats) e a revisão.', { path: projectPath }, async args => api('/production/motion-plan', args));

  tool(server, 'motion_plan_set', 'Grava o roteiro em beats escrito ou ajustado pelo agente (contrato contentlab-motion-v1, validado). Beats contíguos em segundos: { id, scene, at, duration, props, sfx: [{ name, at, volume }], flash, legenda, transicao, direcao, janela, duracaoTransicao }. transicao diz como o beat entra (fluida 0,33 s, empurrar 0,53 s, glitch 0,33 s, pixel 0,4 s, janela 1,3 s, corte); duracaoTransicao (0,15–3 s) muda a duração de qualquer uma, menos corte, e no render nunca passa de 75% do beat. Mídias como "media:<id>"; vídeo aceita inicio (segundo da fonte), som e volume. pausas abre espaço para o áudio original da obra; telafinal fecha o vídeo longo com a página de elementos finais. plan=null volta para a timeline de clips.', {
    path: projectPath,
    plan: z.object({ beats: z.array(z.object({ id: z.string(), scene: z.string(), at: z.number(), duration: z.number(), props: z.record(z.string(), z.any()).default({}), sfx: z.array(z.object({ name: z.string(), at: z.number().default(0), volume: z.number().default(0.5) })).default([]), flash: z.boolean().optional(), legenda: z.boolean().optional(), extras: z.array(z.record(z.string(), z.any())).optional().describe('Caixinhas de CTA ({tipo:"caixinha", preset: inscricao|inscricaoClara|instagram|like|sininho|comenta|produto|curso|opiniao|spoiler|fonte|livre, texto, canto, at, duracao}) e recortes PNG ({tipo:"recorte", midia, lado, tamanho, at, duracao}), falaFlutuante e ondaSonora ({tipo:"ondaSonora", posicao, estilo, cor})'), transicao: z.enum(['fluida', 'corte', 'empurrar', 'glitch', 'pixel', 'janela']).optional().describe('Como o beat entra: fluida (padrão, 0,33 s), corte, empurrar (wipe de 0,53 s: empurra a cena anterior no mesmo plano; use com direcao), glitch (0,33 s, falha nas cores do personagem, em erro ou virada), pixel (0,4 s, degraus de pixel: a imagem vira mosaico que engrossa até quase um bloco só e a cena nova volta nítida em degraus) ou janela (track match de 1,3 s: a palavra do título anterior acende e vira janela para esta cena). A duração muda com duracaoTransicao'), direcao: z.enum(['esquerda', 'direita', 'cima', 'baixo']).optional().describe('empurrar: para onde o conteúdo anda'), janela: z.string().optional().describe('janela: texto da janela (padrão: última palavra do título anterior)'), duracaoTransicao: z.number().min(0.15).max(3).optional().describe('Duração da passagem em segundos (0,15–3) para fluida, empurrar, glitch, pixel ou janela; padrões: fluida 0,33, empurrar 0,53, glitch 0,33, pixel 0,4, janela 1,3. Ignorada no corte; nunca passa de 75% da duração deste beat'), faixas: z.enum(['cinema', 'ornamento']).optional().describe('Letterbox de cinema ou faixas ornamentais no beat inteiro'), obra: z.enum(['filme', 'desenho', 'serie', 'jogo', 'hq', 'outro']).optional().describe('Tipo da obra do beat: filme/desenho/série = mídia espelhada e TV forte por padrão'), espelhar: z.boolean().optional().describe('Força espelhar (true) ou não (false) as mídias da obra no beat'), moldura: z.union([z.boolean(), z.object({ obra: z.string().optional(), subtitulo: z.string().optional(), estilo: z.enum(['hq', 'cinema', 'cantos']).optional(), marca: z.union([z.boolean(), z.string()]).optional(), at: z.number().optional() })]).optional().describe('Moldura de cena inteira da obra: marca d\'água do canal e caixinha com o nome da obra (obrigatória quando a cena da obra aparece inteira)') })).min(1), narration: z.boolean().default(true), captions: z.boolean().default(true), music: z.object({ volume: z.number().default(0.5), duck: z.number().default(0.25), mediaId: z.string().optional().describe('Trilha escolhida (padrão: a última importada)'), pausa: z.number().optional().describe('Volume da trilha sob o áudio original nas pausas (padrão 0,12)'), fade: z.number().optional().describe('Saída da trilha no fim, em s (padrão 3)'), inicio: z.number().optional().describe('Pula os primeiros segundos da trilha (para o final da música cair no fim do vídeo)'), trechos: z.array(z.object({ at: z.number(), inicio: z.number().default(0), duracao: z.number().optional() })).optional().describe('Trechos da trilha: at no vídeo, inicio na trilha; troque de trecho onde a trilha está abaixada (pausas)') }).nullable().default({ volume: 0.5, duck: 0.25 }), pausas: z.array(z.object({ em: z.number(), duracao: z.number() })).optional().describe('Pausas na narração para trechos com o áudio original da obra: em = segundo da narração montada (entre duas palavras), duracao = segundos sem voz. Os beats ficam no tempo do vídeo (palavra em t vai para t + pausas anteriores); use evidencia com som:true e inicio no trecho.'), voz: z.object({ volume: z.number().min(0).max(2).default(1) }).optional().describe('Ganho da narração na mixagem (1 = original; 1,2 ≈ +1,6 dB)'), loudness: z.number().min(-20).max(-10).optional().describe('Alvo de loudness do render final em LUFS (padrão −14)'), textura: z.enum(['filme', 'papel', 'nenhuma']).optional().describe('Textura analógica do vídeo inteiro: filme (padrão: poeira, risco, oscilação de projetor), papel (soma fibra de papel) ou nenhuma') }).nullable(),
    baseRevision: z.number().int().optional(),
  }, async args => api('/production/motion-set', args));

  tool(server, 'motion_scene_preview', 'Enfileira clipes da composição por cena na revisão indicada (todos ou IDs escolhidos). A interface mostra estados e permite assistir aos clipes concluídos; use job_status para verificar o job. Não substitui o render final.', { path: projectPath, baseRevision: z.number().int().nonnegative(), beatIds: z.array(z.string()).min(1).max(600).optional() }, async args => api('/production/scene-preview', args));
  tool(server, 'motion_preview', 'Renderiza frames de prévia (PNG) do plano atual em output/previas/ — por padrão um por beat; ou nos segundos pedidos. Abra as imagens para conferir legibilidade, sobreposição e se cada cena mostra o assunto, antes do render final.', { path: projectPath, seconds: z.array(z.number().min(0)).max(24).optional() }, async args => api('/production/motion-preview', args));

  tool(server, 'narration_transcript', 'Lê palavras com início/fim reais em segundos da narração montada (Whisper large-v3 completo, pt). Use antes de editar para posicionar imagens, cortes e legendas; títulos, descrições de cena e direção não entram na voz. Paginação por offset/limit; nextOffset=null termina.', { path: projectPath, offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(1000).default(500) }, async args => api('/production/narration-transcript', args));

  tool(server, 'narration_transcribe', 'Gera, refaz ou retoma a transcrição da narração montada com Whisper large-v3 completo (local). Só conclui com tempos reais por palavra. Devolve jobId (use job_wait); leva cerca de 3× a duração do áudio em CPU.', { path: projectPath, force: z.boolean().default(false) }, async args => api('/production/transcribe-narration', args));

  tool(server, 'scene_list', 'Cenas HQ do modo clips disponíveis (props e uso) e um plano sugerido: um beat visual por frase, cada um com imagem do assunto (media:<id>). Mostra as imagens do projeto que podem entrar e avisos. Use antes de timeline_auto_assemble.', { path: projectPath.optional() }, async ({ path }) => {
    const { components } = await api('/edit/components', {});
    const catalog = components.map(item => ({ id: item.id, label: item.label, use: item.use, props: Object.fromEntries(Object.entries(item.propsSchema).map(([key, spec]) => [key, `${spec.type}${spec.type === 'text' ? ' (uma linha por item)' : spec.type === 'json' && spec.default !== undefined ? ` (exemplo: ${JSON.stringify(spec.default).slice(0, 300)})` : ''}`])) }));
    if (!path) return { components: catalog };
    const suggested = await api('/production/scenes', { path });
    return { components: catalog, suggestion: suggested.scenes, evidence: suggested.evidence, timing: suggested.timing, warnings: suggested.warnings };
  });

  tool(server, 'scene_add', 'Adiciona uma cena HQ (componente) na trilha de cenas, num intervalo em segundos. Para montar todas de uma vez prefira timeline_auto_assemble com scenes.', { path: projectPath, componentId: z.string(), props: z.record(z.string(), z.any()).default({}), startSeconds: z.number().min(0), durationSeconds: z.number().positive().max(600) }, async ({ path, componentId, props, startSeconds, durationSeconds }) => {
    const { project } = await openProject(path); const fps = project.timeline.fps;
    const result = await api('/edit/add-component', { path, baseRevision: project.revision, trackId: 'visual_scenes', componentId, componentProps: props, startFrame: Math.round(startSeconds * fps), durationInFrames: Math.max(1, Math.round(durationSeconds * fps)) });
    return { revision: result.project?.revision ?? result.revision };
  });

  tool(server, 'audio_library', 'Gera efeitos sonoros ORIGINAIS (whoosh, ding, boom, riser; direitos próprios) e uma trilha sintetizada que serve só de RASCUNHO: para a entrega, importe uma faixa licenciada com papel música.', { path: projectPath, music: z.boolean().default(true), sfx: z.boolean().default(true), seconds: z.number().int().min(5).max(3600).optional().describe('Duração da trilha; padrão: a da narração montada') }, async args => api('/production/audio', args));

  tool(server, 'timeline_auto_assemble', 'Monta a timeline: narração no áudio, mídias/slides, cenas HQ por trecho do roteiro (scenes "auto" ou lista), trilha com ducking sob a voz, SFX nas trocas de cena e legendas sincronizadas. Em 9:16 aplica as áreas seguras de Shorts. Pode desfazer no app.', {
    path: projectPath, captions: z.boolean().default(true), captionStyle: z.enum(['legenda', 'destaque', 'titulo']).default('legenda'),
    scenes: z.union([z.literal('auto'), z.array(z.object({ sceneId: z.string().describe('id do trecho (ex.: hook-1, development-2) — veja scene_list'), componentId: z.string(), props: z.record(z.string(), z.any()).default({}), start: z.number().min(0).optional().describe('início em segundos (beat); sem ele, a cena cobre o trecho inteiro'), length: z.number().positive().optional() }))]).optional().describe('Cenas: "auto" usa o plano sugerido (um beat por frase com imagem); uma lista (como a de scene_list) define cada beat. Omitido: sem cenas.'),
    captionMode: z.enum(['auto', 'words', 'phrases']).default('auto').describe('auto: palavra a palavra se a narração foi transcrita (narration_transcribe), senão por frase'),
    music: z.boolean().default(false).describe('Usa a trilha (gere com audio_library ou importe com papel music)'), musicVolume: z.number().min(0).max(1).default(0.35), sfx: z.boolean().default(false),
  }, async args => api('/production/assemble', args));

  tool(server, 'chapters_get', 'Capítulos do vídeo longo a partir dos tempos reais da narração montada (um por trecho do roteiro).', { path: projectPath }, async ({ path }) => api('/production/chapters', { path }));

  tool(server, 'thumbnails_generate', 'Gera as thumbnails A e B com o kit (style "kit", padrão); no Short, só a A (Short não tem teste A/B: um título e uma thumbnail): limpas, com fundo preto ou branco e o personagem em destaque (mídia da obra; PNG transparente vira recorte), até 4 palavras em Anton (*palavra* fica amarela; "/" quebra a linha; layout "hq" aceita até 10 palavras somando text e question), personagem do projeto na pose do humor (se houver), selo opcional e duas mídias em VS. Grade de cor com preset "cinema" (grade.preset) para o look de cinema. Grava na embalagem e devolve versões de 320 px em output/previas para conferir no tamanho do celular. A e B devem ter ângulos diferentes. style "simple" usa o título sobre um frame.', {
    path: projectPath, style: z.enum(['kit', 'simple']).default('kit'),
    variants: z.array(thumbnailVariantSchema).max(2).optional().describe('Receita por variante: layout "cenografico" (SCENIC_TYPE) usa uma palavra em fonte condensada licenciada (saira, teko ou bebas-neue), ajuste automático por glifo, degradê de tone ao branco, texto atrás do PNG sem contorno/neon; scenicType {splitAt,gap} separa blocos (quatro letras = 2+2 por padrão), compressão mínima .32 com erro para encurtar. background quadrinhos + texture halftone, backgroundEffects, baseNeon (neon fraco na base), halftone, border, subject, textStyle e foregroundText. Três modelos de criação: cenografico, palavra (preenchimento atrás e contorno frontal), hq. characterCorner esquerda/direita com humor surpreso: retrato do personagem no canto, cabeça e no máximo mãos olhando para dentro. Editor abre no arquivo salvo, sem alterações. grade {preset "cinema" ou nenhum, contrast, saturation, brightness, curve, warmth, teal, sharpen, vignette} (preset preenche só os valores ausentes); layout "hq" (quadrinhos: mediaId principal à direita, mediaIdB apoio translúcido à esquerda, caixa amarela com text em Anton e caixa vermelha com question, até 10 palavras somadas; hq sem text e sem question = só a imagem em tela cheia + grade, modo imagem para arquivos importados); question (até 60 caracteres); hqBoxes {statement, question, dots} com caixas {x,y,width,size,rotate} em 1280×720; textX (0.15–0.85, horizontal, só layout palavra). Medidas em1280×720, escaladas à saída. Receitas salvas são reutilizadas quando variants é omitido; consulte motion_kit.thumbnail.'),
  }, async ({ path, style, variants }) => api('/production/thumbnails', { path, style, variants }));

  const postId = z.string().describe('Id do post (campo `id` de post_list ou `postId` devolvido por post_generate).');
  tool(server, 'post_list', 'Lista os POSTS 1:1 (aba Posts do app): id, nome, tipo, quantos cards foram gerados, se o conteúdo mudou depois da geração, projeto de vídeo vinculado e a pasta. Com id, devolve o post inteiro: conteúdo (cards, opções, legenda), biblioteca de imagens com ids e direitos, vínculo e arquivos gerados. Posts são independentes de projetos de vídeo.', { id: postId.optional() }, async ({ id }) => (id ? api('/posts/get', { id }) : api('/posts')));
  tool(server, 'post_media_import', 'Importa imagens para a biblioteca de um post: arquivos do computador (sources: caminhos absolutos de PNG/JPG/WEBP) e/ou imagens de um projeto de vídeo (fromProject: { path, mediaIds }). Devolve o id de cada imagem para usar em midia nos cards e nas opções. rights: pending (padrão; bloqueia a geração), owned, licensed ou authorized; importar de novo a mesma imagem só atualiza os direitos. Só confirme direitos que a pessoa confirmou.', {
    postId, sources: z.array(z.string()).max(100).optional().describe('Caminhos absolutos de imagens do computador.'), fromProject: z.object({ path: projectPath, mediaIds: z.array(z.string()).min(1).max(50) }).strict().optional().describe('Copia imagens de um projeto de vídeo (ids de media_list) para o post.'),
    rights: z.enum(['pending', 'owned', 'licensed', 'authorized']).optional(), obra: z.enum(['filme', 'desenho', 'serie', 'jogo', 'hq', 'outro']).optional().describe('Tipo da obra: filme/desenho/série saem espelhados como nas cenas.'),
  }, async ({ postId: id, ...rest }) => { const result = await api('/posts/media-import', { id, ...rest }); return { postId: id, imported: result.imported, updated: result.updated, duplicates: result.duplicates, failed: result.failed, results: result.results, library: result.media.map(item => ({ id: item.id, name: item.name, rights: item.rights, size: item.metadata && `${item.metadata.width}x${item.metadata.height}` })) }; });
  tool(server, 'post_generate', 'Gera POSTS (não vídeos) 1:1, 1080×1080, para YouTube Comunidade, Instagram e Facebook, com o kit (identidade Diazverso: fundo do kit, neon de uma cor, personagem do projeto, numeração e seta "arrasta"). Post é uma entidade própria (aba Posts do app), independente de projeto de vídeo: sem postId cria um post novo (nome) e devolve postId e a pasta; com postId regenera/atualiza o existente; `path` (opcional) vincula um projeto de vídeo só para puxar a thumbnail da divulgação e o personagem do projeto. Imagens: post_media_import para a biblioteca do post (ou, com projeto vinculado, ids de media_list). tipo carrossel (2 a 10 cards: capa, conteudo, lista, citacao, fecho), divulgacao (a thumbnail A do projeto vinculado, ou uma imagem do post em video.midia, recomposta em post + cards extras opcionais), quiz (pergunta + 2 a 4 opções, uma correta, UMA imagem por resposta, sem imagem principal) ou enquete "o que você prefere" (2 a 4 opções, texto e/ou imagem). Quiz e enquete geram dois pacotes: pacote-youtube (pergunta + imagem 1:1 de cada opção + texto-youtube.txt para montar o quiz/enquete nativo) e pacote-instagram-facebook (pergunta, opções com imagem, chamada "comenta a resposta", gabarito opcional). Grava em <pasta do post>/output/ com legenda.txt (legenda + hashtags) e versões de celular de 320 px: abra-as e confira. Quiz sem midia na opção escolhe a imagem da biblioteca do post por heurística de palavras (nome/obra): prefira escolher você e passar midia em cada opção. Só gera arquivos; nunca publica: o criador publica manualmente. Estilo e cards: motion_kit.posts.', {
    postId: postId.optional(), path: projectPath.optional().describe('Opcional: projeto de vídeo a vincular (thumbnail da divulgação e personagem).'), ...postInputSchema.shape, tipo: postInputSchema.shape.tipo.optional().describe('Obrigatório ao criar um post novo; ao regenerar, o salvo é mantido.'),
    nome: z.string().max(60).optional().describe('Nome do post novo (aparece na lista da aba Posts).'),
  }, async args => { const { post: _post, ...result } = await api('/posts/generate', args); return result; });

  tool(server, 'render_start', 'Envia o vídeo à fila persistente de render em segundo plano (full-hd ou hd). Ao confirmar, avise a pessoa e encerre o turno; não espere nem acompanhe porcentagens. A pessoa volta ao chat para retomar.', { path: projectPath, preset: z.enum(['full-hd', 'hd']).default('full-hd') }, async ({ path, preset }) => {
    const job = await api('/render/start', { path, presetId: preset });
    return { jobId: job.id, state: job.state, queued: true, nextAction: 'end_turn', hint: 'Vídeo enviado à fila de renderização do Content Lab. Avise a pessoa e encerre a resposta agora. O app renderiza em segundo plano; quando ela voltar ao chat, consulte job_status uma vez e retome se concluído.' };
  });

  tool(server, 'queue_list', 'Lista a fila de processamento de todos os projetos e o histórico. Render, transcrição, montagem WAV e voz de IA executam um de cada vez, na ordem de envio.', {}, async () => api('/queue'));
  tool(server, 'queue_cancel', 'Cancela um trabalho da fila ou em execução, pelo jobId.', { jobId: z.string() }, async args => api('/queue/cancel', args));
  tool(server, 'queue_cancel_all', 'Cancela todos os trabalhos em execução ou aguardando na fila global, quando a pessoa pedir.', {}, async () => api('/queue/cancel-all', {}));
  tool(server, 'queue_clear_history', 'Limpa somente o histórico encerrado da fila. Preserva trabalhos em execução/aguardando e todos os arquivos produzidos.', {}, async () => api('/queue/clear', {}));

  tool(server, 'job_status', 'Consulta o estado atual de um job uma única vez, sem esperar. Para render, use quando a pessoa voltar ao chat; se ainda estiver rodando, informe e encerre, sem acompanhamento automático.', { path: projectPath, jobId: z.string() }, async ({ path, jobId }) => {
    const job = await findJob(path, jobId);
    if (!job) throw new AppError(`Job desconhecido: ${jobId}`, 'UNKNOWN_JOB');
    return job;
  });

  tool(server, 'job_wait', 'Espera narração, montagem, transcrição ou importação terminar, até timeoutSeconds. Com waiting=true, pode repetir para esses trabalhos. Não acompanhar render: render_start encerra o turno; quando a pessoa voltar, usar job_status uma vez.', { path: projectPath, jobId: z.string(), timeoutSeconds: z.number().int().min(1).max(600).default(50) }, async ({ path, jobId, timeoutSeconds }, extra) => {
    const until = Date.now() + timeoutSeconds * 1000; let last = null;
    while (Date.now() < until && !extra?.signal?.aborted) {
      last = await findJob(path, jobId);
      if (!last) throw new AppError(`Job desconhecido: ${jobId} (o app foi reiniciado? jobs de render continuam; outros precisam ser iniciados de novo)`, 'UNKNOWN_JOB');
      const token = extra?._meta?.progressToken;
      if (token !== undefined && extra.sendNotification) { const value = typeof last.progress === 'number' ? last.progress : last.progress?.total ? last.progress.done / last.progress.total : 0; await extra.sendNotification({ method: 'notifications/progress', params: { progressToken: token, progress: Math.round(value * 100), total: 100, message: last.phase || last.state } }).catch(() => {}); }
      if (TERMINAL.has(last.state)) return { ...last, waiting: false };
      await sleep(1000);
    }
    return { ...last, waiting: true, message: 'Ainda em andamento; chame job_wait de novo.' };
  });

  tool(server, 'deliverable_build', 'Monta output/entrega/ no projeto: roteiro.md, embalagem.md (títulos A/B, ou o título único do Short, descrição, capítulos, tags), thumbnails (A/B no longo, só A no Short), o vídeo final e verificacao.md (o que foi conferido e o que falta). Devolve checks.', { path: projectPath }, async ({ path }) => api('/production/deliverable', { path }));

  tool(server, 'project_export', 'Exporta o projeto como .contentlab ou ZIP (opcionalmente com o vídeo renderizado).', { path: projectPath, format: z.enum(['zip', 'contentlab']).default('zip'), outputDirectory: z.string(), includeRenders: z.boolean().default(true) }, async ({ path, format, outputDirectory, includeRenders }) => api('/projects/export', { path, format, outputDirectory, includeRenders }));

  tool(server, 'project_run', 'Avançado: aplica uma ação validada do núcleo (ex.: timeline.edit, project.update). Use as ferramentas específicas quando existirem.', { path: projectPath, action: z.record(z.string(), z.unknown()) }, async ({ path, action }) => { const { project } = await openProject(path); const updated = await api('/projects/action', { path, baseRevision: project.revision, action }); return { revision: updated.project.revision }; });

  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await createMcpServer().connect(new StdioServerTransport());
}
