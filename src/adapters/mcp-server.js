#!/usr/bin/env node
import { queryLayers } from '../motion/layers.js';
import { thumbnailVariantSchema } from '../core/thumbnail.js';
import { postInputSchema } from '../core/post.js';
import { editScript, scriptChapters, scriptChaptersSchema, scriptEditSchema } from '../core/script.js';
// MCP do Content Lab: o agente comanda o app real (mesmo núcleo, pastas e Recentes da interface)
// pela API local. Trabalhos longos (narração, render, importação) devolvem um jobId na hora;
// narração/importação podem usar `job_wait`; render é envio à fila e fim do turno.
import { openDesktopWindow } from '../../scripts/desktop-window.mjs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { projectStatus } from './project-status.js';
import { secondaryAudioShape } from '../server/secondary-audio.js';
import { publishShape } from '../publish/service.js';
import { sceneRegisterShape, sceneRenderShape } from '../core/custom-scenes.js';
import { FLOW_STAGES } from '../core/contracts.js';
import { pipelineShape } from '../server/pipeline-operations.js';
import { SubscribeRequestSchema, UnsubscribeRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { registerMediaTools } from './mcp-media-tools.js';
import { GRUPOS, PARTES, queryKit } from '../motion/kit-query.js';
import { SFX_USE } from '../server/brand-docs.js';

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
const register = (server, name, description, inputSchema, handler) => server.registerTool(name, { description, inputSchema }, async (args, extra) => { try { const value = await handler(args, extra); if (name === 'motion_preview_get' && value.image) { const { image, ...metadata } = value; return { ...text(metadata), content: [...text(metadata).content, { type: 'image', data: image, mimeType: 'image/png' }] }; } return text(value); } catch (error) { return failure(error); } });

const projectPath = z.string().describe('Caminho da pasta do projeto (campo `path` de project_create/project_list).');
const stageId = z.enum(FLOW_STAGES);

async function summary(path) { return api('/production/summary', { path }); }
async function currentStage(path, wanted) { const value = await summary(path); const stage = wanted ? value.stages.find(item => item.id === wanted) : value.currentStage; if (!stage) throw new AppError('Não há etapa ativa: o projeto está concluído', 'NO_ACTIVE_STAGE'); return { value, stageId: stage.id }; }
async function openProject(path) { return api('/projects/open', { path }); }

const jobTimes = job => Object.fromEntries(['createdAt','startedAt','finishedAt','interruptedAt','durationSeconds','elapsedSeconds','estimatedSeconds','remainingSeconds','estimateSource'].map(key => [key, job[key] ?? null]));
async function findJob(path, jobId) {
  if (jobId.startsWith('render_')) { const job = (await api('/render/jobs', { path })).jobs.find(item => item.id === jobId); return job && { id: job.id, kind: 'render', state: job.state, progress: job.progress, phase: job.phase, error: job.error, output: job.output, ...jobTimes(job) }; }
  const job = (await api(`/jobs?path=${encodeURIComponent(path)}`)).jobs.find(item => item.id === jobId);
  return job && { id: job.id, kind: job.kind, state: job.state, progress: job.progress, phase: job.progress?.phase, error: job.error, code: job.code, result: job.result, ...jobTimes(job) };
}

export function createMcpServer({ compact = process.env.CONTENTLAB_MCP_PROFILE === 'compact' } = {}) {
  const essential = new Set(['contentlab_status', 'contentlab_start', 'project_list', 'project_get', 'project_create',
    'media_list', 'media_import_files', 'video_analyze', 'motion_components', 'motion_knowledge', 'motion_plan_get',
    'motion_plan_set', 'motion_layer_edit', 'motion_preview', 'motion_preview_get', 'motion_preview_approve', 'render_start', 'queue_shutdown', 'job_status', 'job_wait', 'scene_register', 'scene_render', 'pipeline_start', 'project_status']);
  // O perfil compacto fica abaixo de 26 ferramentas; um grupo ativa de uma vez o que a etapa usa.
  const groups = {
    narracao: ['voice_options', 'narration_generate', 'narration_assemble', 'narration_transcribe', 'narration_transcript'],
    entrega: ['creative_write', 'secondary_audio', 'deliverable_build'],
    publicacao: ['publish_accounts', 'publish_plan', 'publish_start', 'publish_status', 'publish_cancel'],
  };
  const catalog = new Map();
  const tool = (server, name, description, shape, handler) => {
    const active = !compact || essential.has(name);
    catalog.set(name, { description, shape, handler, active });
    if (compact && name === 'motion_plan_set') {
      const slim = { ...shape, plan: z.record(z.string(), z.unknown()).nullable() };
      register(server, name, description, slim, async args => {
        const result = await handler(z.object(shape).parse(args));
        const { plan, ...summary } = result;
        return summary;
      });
    } else if (active) register(server, name, description, shape, handler);
  };
  const server = new McpServer({ name: 'content-lab', version: '2.1.0-rc.5' }, { capabilities: { resources: { subscribe: true } }, instructions: [
    'Content Lab produz vídeos localmente (ideia → título e thumbnail → roteiro → mídia → narração → edição → render). Só publica com publish_start, após OK explícito ao publish_plan. Procedimento completo: skill contentlab:operar, quando instalada.',
    'Antes de project_create, respeite o modo explícito do pedido; padrão review. Se a pessoa pediu automático, use autonomous sem perguntar de novo. Depois de criar ou retomar, contentlab_open com o path.',
    'Preencha em cada etapa o que project_get indica como `missing`. Em review, stage_wait_decision; stage_approve com userApproved=true só se a pessoa aprovar no chat. Em autonomous, stage_approve direto.',
    'Quem narra é decidido na ETAPA NARRAÇÃO: narrationBy começa null. Chame voice_options; se voice_options não tiver perfil disponível só resta narrationBy="creator". Montar a narração não transcreve: rode narration_transcribe + job_wait (Whisper large-v3) no áudio final e leia narration_transcript antes de editar. Sem isso, Narração e Edição não são aprovadas.',
    'Andamento: project_status. packaging.description/tags = YouTube; packaging.meta (Instagram/Facebook) e packaging.tiktok à parte. Outro idioma: secondary_audio após o render, sem projeto novo.',
    'Use contentlab_tools para buscar ou ativar comandos adicionais; activate="narracao", "entrega" ou "publicacao" registra o grupo. Edição: motion_knowledge com escopo do canal (memória é referência, pedido atual vence); scene_register + scene_render para TSX autoral completo (2D/2.5D/3D), job_wait importa a cena como mídia. motion_components e presets são opcionais; motion_plan_set → motion_preview → motion_preview_get (imagem no chat). Em revisão, aprove a prancha atual com motion_preview_approve após OK explícito e então stage_approve edit; não renderize antes. Em autonomous, a aprovação humana da prancha não é obrigatória.',
    'queue_shutdown: consulte status livremente; arm com userApproved=true somente quando a pessoa pedir expressamente desligar o computador após a fila, nunca por inferência nem como parte de um fluxo automático. disarm cancela.',
    'Fluxo antecipado: pipeline_start recebe plano com âncoras por frase e cenas TSX registradas, gera/alinha a voz, resolve tempos reais, renderiza e entrega localmente. Respeita revisão; ambiguidade para sem inventar tempos. Consulte job_status depois; cliente compatível pode assinar contentlab://pipeline/jobs para notificações de mudança, sem garantia de despertar a IA.',
    'Trabalhos longos devolvem jobId: use job_wait. Render é diferente: render_start só envia à fila. Avise e encerre o turno, inclusive em autonomous; não use job_wait para acompanhar render nem prometa avisar; espere a pessoa voltar ao chat. Aí, um job_status; se concluído, confira o MP4 e siga para deliverable_build e project_export.',
  ].join('\n') });

  tool(server, 'contentlab_status', 'Diz se o Content Lab está aberto, a versão, dependências prontas, vozes e perfis disponíveis.', {}, async () => {
    if (!(await running())) return { running: false, hint: 'Use contentlab_start para abrir o app.' };
    const [about, setup] = await Promise.all([api('/about'), api('/setup/status')]);
    const ready = id => setup.items.find(item => item.id === id)?.ready || false;
    const profiles = (await api('/narration/profiles-list', {}).catch(() => ({ profiles: [] }))).profiles;
    return { running: true, url: `http://127.0.0.1:${port}/`, version: about.app.version, essentialsReady: setup.essentialsReady, narration: { cloned: ready('omnivoice-gguf'), profiles }, transcription: ready('whisper-cli') && ready('whisper-large-v3'), urlImport: ready('yt-dlp'), missingOptional: setup.items.filter(item => !item.ready && !item.required).map(item => ({ id: item.id, label: item.label })) };
  });

  tool(server, 'contentlab_start', 'Abre o Content Lab em segundo plano (interface + API) se ainda não estiver aberto. Janela nativa e preparo automático de narração são opcionais.', { openBrowser: z.boolean().default(false), prepareNarration: z.boolean().default(false).describe('Somente se a tarefa exige narração e o preparo foi autorizado') }, async ({ openBrowser, prepareNarration }) => {
    const url = `http://127.0.0.1:${port}/`;
    if (await running()) { if (openBrowser) await openDesktopWindow(url); return { running: true, alreadyRunning: true, url }; }
    const child = spawn(process.execPath, [path.join(root, 'scripts', 'start.mjs'), '--no-browser'], { cwd: root, stdio: 'ignore', env: { ...process.env, CONTENTLAB_PORT: String(port), ...(prepareNarration ? {} : { CONTENTLAB_SKIP_NARRATION_SETUP: '1' }) } });
    await new Promise(resolve => child.on('exit', resolve));
    for (let attempt = 0; attempt < 40 && !(await running()); attempt += 1) await sleep(250);
    if (!(await running())) throw new AppError('O Content Lab não abriu; veja .contentlab/logs/server.log', 'START_FAILED');
    if (openBrowser) await openDesktopWindow(url);
    return { running: true, url };
  });

  tool(server, 'contentlab_open', 'Abre o Content Lab na janela nativa, direto no projeto (path), para ela acompanhar o trabalho e aprovar etapas. Liga o app se ele estiver desligado.', { path: projectPath.optional() }, async ({ path: project }) => {
    if (!(await running())) {
      const child = spawn(process.execPath, [path.join(root, 'scripts', 'start.mjs'), '--no-browser'], { cwd: root, stdio: 'ignore', env: { ...process.env, CONTENTLAB_PORT: String(port) } });
      await new Promise(resolve => child.on('exit', resolve));
      for (let attempt = 0; attempt < 40 && !(await running()); attempt += 1) await sleep(250);
      if (!(await running())) throw new AppError('O Content Lab não abriu; veja .contentlab/logs/server.log', 'START_FAILED');
    }
    const url = `http://127.0.0.1:${port}/${project ? `?project=${encodeURIComponent(project)}` : ''}`;
    try { await openDesktopWindow(url); return { opened: true, url }; }
    catch (error) { return { opened: false, url, code: error.code, hint: error.message }; }
  });

  tool(server, 'contentlab_stop', 'Desliga o Content Lab. Sem force, recusa e lista o trabalho em andamento.', { force: z.boolean().default(false) }, async ({ force }) => api('/server/shutdown', { force }));

  tool(server, 'project_list', 'Recentes. Filtre por productionId, título ou ID e pagine com limit e offset. Sem argumentos mantém a listagem completa.', {
    busca: z.string().trim().min(1).max(120).optional(), offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(50).optional(),
  }, async ({ busca, offset = 0, limit }) => {
    const matches = (await api('/projects?withSize=0')).projects.filter(item => !busca ||
      [item.id, item.productionId, item.title].some(value => value?.toLowerCase().includes(busca.toLowerCase())));
    const end = offset + (limit ?? (busca || offset ? 10 : matches.length));
    const projects = matches.slice(offset, end).map(item => ({
      id: item.id, productionId: item.productionId ?? null, title: item.title, revision: item.revision,
      type: item.type, aspectRatio: item.aspectRatio, stage: item.stage, status: item.status,
      publicationState: item.publicationState ?? 'none', publishedAt: item.publishedAt ?? null, path: item.path,
    }));
    return { projects, ...(busca || offset || limit ? { total: matches.length, nextOffset: end < matches.length ? end : null } : {}) };
  });

  const flowFields = {
    mode: z.enum(['review', 'autonomous']).describe('"autonomous": vai da ideia ao render sozinho e entrega; "review": para ao fim de cada etapa e espera o OK da pessoa'),
    narrationBy: z.enum(['ai', 'creator']).describe('Decidido na etapa Narração. "ai": preset OmniVoice ou clone autorizado (exige perfil disponível no motor); "creator": ela grava os takes no app e o agente não gera voz'),
  };
  const flowOf = project => ({ mode: project.mode, narrationBy: project.narrationBy ?? null });

  tool(server, 'project_create', 'Cria um projeto real (aparece nos Recentes do app) com ID de produção próprio (productionId: VD_0003 para longo, SH_0004 para Short; uma sequência só, nunca reutilizada, imutável; não digite número no título) e o fluxo combinado com a pessoa: tudo automático até o render ou etapa por etapa. Quem narra NÃO se decide aqui: fica para a etapa Narração.', {
    title: z.string().min(1).max(120), type: z.enum(['long', 'short']), aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:5']).optional(),
    mode: flowFields.mode.default('review'),
  }, async ({ title, type, aspectRatio, mode }) => { const created = await api('/projects/create', { title, type, aspectRatio: aspectRatio || (type === 'short' ? '9:16' : '16:9'), mode }); return { path: created.path, id: created.project.id, productionId: created.project.productionId ?? null, revision: created.project.revision, ...flowOf(created.project), aspectRatio: created.project.aspectRatio }; });

  tool(server, 'project_flow_set', 'Muda o fluxo de um projeto: o modo (automático ou etapa por etapa) e, na etapa Narração, quem narra. narrationBy="ai" usa um perfil disponível no motor selecionado: preset sem gravação ou clone autorizado.', { path: projectPath, mode: flowFields.mode.optional(), narrationBy: flowFields.narrationBy.optional() }, async ({ path, ...changes }) => {
    const { project } = await openProject(path);
    const updated = await api('/projects/action', { path, baseRevision: project.revision, action: { type: 'project.update', ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)) } });
    return { revision: updated.project.revision, ...flowOf(updated.project) };
  });

  tool(server, 'project_publication_set', 'Registra ou desfaz uma publicação ou um agendamento que a pessoa já fez. Não envia nada (para enviar use publish_plan/publish_start). Se a hora for conhecida, envie publishedAt ISO 8601 com fuso (ex.: 2026-12-25T19:00:00-03:00). Data simples continua válida quando a hora é desconhecida.', { path: projectPath, published: z.boolean(), publishedAt: z.union([z.iso.date(), z.iso.datetime({offset:true})]).nullable().optional(), url: z.string().url().nullable().optional() }, async ({ path, ...value }) => {
    const { project } = await openProject(path);
    const updated = await api('/projects/action', { path, baseRevision: project.revision, action: { type: 'publication.set', ...value } });
    return { revision: updated.project.revision, publication: updated.project.publication, publicationState: updated.card?.publicationState ?? 'none' };
  });

  tool(server, 'publish_accounts', 'Quais redes estão conectadas. Não devolve senhas nem tokens; conectar é com node scripts/publish-setup.mjs, fora da conversa.', {}, async () => api('/publish/accounts', {}));
  tool(server, 'publish_plan', 'Monta e devolve exatamente o que sairá em cada rede (vídeo, textos, horário, avisos e problemas), sem enviar nada. Mostre à pessoa.', { path: projectPath, ...publishShape }, async args => api('/publish/plan', args));
  tool(server, 'publish_start', 'Publica ou agenda o plano aprovado. Envie os mesmos campos do publish_plan mais o planId, e userApproved=true somente após OK explícito da pessoa a esse plano.', { path: projectPath, ...publishShape, planId: z.string(), userApproved: z.boolean() }, async args => api('/publish/start', args));
  tool(server, 'publish_status', 'Envios e agendamentos: estado, link e erro. uncertain = conferir na rede antes de repetir; missed = o app estava fechado na hora.', { path: projectPath.optional() }, async args => api('/publish/status', args));
  tool(server, 'publish_cancel', 'Cancela um agendamento local (Instagram ou TikTok) ainda não enviado.', { id: z.string() }, async args => api('/publish/cancel', args));

  tool(server, 'project_status', 'Uma chamada para "como está?": etapa e o que falta, trabalhos em andamento com fase, progresso e tempo restante, takes de voz prontos, último vídeo renderizado, áudio secundário, entrega e o próximo passo sugerido. Não traz textos nem mídias (use project_get).', { path: projectPath }, async ({ path }) => projectStatus(api, path));

  tool(server, 'secondary_audio', 'Segundo áudio em outro idioma, só o arquivo (o vídeo principal continua um só, com a narração principal). Envie as falas traduzidas com o tempo de cada uma no vídeo (use narration_transcript para os tempos); a voz é gerada, encaixada e mixada com a mesma trilha e efeitos, na duração exata. Se uma fala não couber, o job volta status shorten_text dizendo quais encurtar; reenviar só gera o que mudou. Alternativa: voiceFile com a fala já pronta. Devolve jobId (job_wait). Sai em output/audio-secundario/ e entra na entrega.', { path: projectPath, ...secondaryAudioShape }, async args => { const job = await api('/production/secondary-audio', args); return { jobId: job.id, hint: 'Use job_wait.' }; });

  tool(server, 'project_get', 'Resumo do projeto: etapa atual e o que falta, estados das etapas, pedidos de mudança, textos, mídias e timeline.', { path: projectPath }, async ({ path }) => summary(path));

  tool(server, 'creative_write', 'Escreve/atualiza ideia (brief), roteiro (script) e embalagem (packaging). Campos omitidos são mantidos.', {
    path: projectPath,
    brief: z.object({ thesis: z.string(), audience: z.string(), promise: z.string(), notes: z.string() }).partial().optional(),
    script: z.object({ chapters: scriptChaptersSchema.describe('Capítulos ordenados com blocos narration (só fala), scene (descrição de cena/som original, não narrada) e direction (instruções, não narradas). Títulos nunca são narrados.'), sources: z.string(), visual: z.string(), hook: z.string(), development: z.string(), payoff: z.string() }).partial().optional(),
    packaging: z.object({ titleA: z.string(), titleB: z.string().describe('Só no vídeo longo: Short tem um título só (titleA), sem teste A/B'), description: z.string().describe('Descrição do YouTube'), tags: z.string().describe('Tags do YouTube'), seo: z.string(), meta: z.object({ description: z.string(), tags: z.string() }).partial().describe('Instagram e Facebook: legenda e hashtags'), tiktok: z.object({ description: z.string(), tags: z.string() }).partial().describe('TikTok: legenda e hashtags') }).partial().optional(),
  }, async ({ path, brief, script, packaging }) => {
    const { project } = await openProject(path);
    const creative = structuredClone(project.creative);
    if (brief) creative.brief = { ...creative.brief, ...brief };
    if (script) creative.script = { ...creative.script, ...script };
    if (packaging) {
      const merged = { ...creative.packaging, ...packaging };
      for (const id of ['meta', 'tiktok']) if (packaging[id]) merged[id] = { ...creative.packaging?.[id], ...packaging[id] };
      creative.packaging = merged;
    }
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

  tool(server, 'voice_options', 'Lista perfis de voz e motor local selecionado. OmniVoice GGUF BF16 (padrão) ou FP32: voz padrão e clones curtos apenas para testes privados não comerciais.', {}, async () => {
    const setup = await api('/setup/status');
    const options = await api('/narration/profiles-list', {}).catch(() => ({ profiles: [] }));
    const profiles = options.profiles.filter(profile => profile.available !== false);
    const selected = setup.items.find(item => item.selected && item.id==='omnivoice-gguf');
    const experimental = options.voice?.mode === 'omnivoice';
    return {
      ready: Boolean(selected?.ready) && profiles.length > 0, profiles, mode:options.voice?.mode || 'manual',
      ...(experimental ? { language:options.voice.language, noncommercialTestOnly:true, quant:options.voice.precision==='F32'?'F32':'BF16', precisionOptions:['BF16','F32'], defaultPrecision:'BF16',steps:48,seed:42, install:selected?.ready ? null : 'Instale o runtime nativo OmniVoice pelas Dependências após aceitar termos; pesos da precisão selecionada e commit fixos.', note:'Referência 3–20 s (ideal 3–10 s), transcrição exata. Use privateTest=true. No texto de cada bloco, pontuação e reações nativas [laughter], [sigh], [confirmation-en], [question-en], [question-ah], [question-oh], [question-ei], [question-yi], [surprise-ah], [surprise-oh], [surprise-wa], [surprise-yo], [dissatisfaction-hnn]; [voice: whisper] pede estilo sussurrado (experimental). Não há emoção livre por prompt. Prefira narração natural com pontuação/pausas e ritmo de frases, sem tags artificiais por padrão. Risada/suspiro com parcimônia; interjeições de surpresa/pergunta só quando indispensáveis e teste em trecho curto: podem exagerar volume ou alterar timbre.' } : {
        install:null,
        note:'Gravação manual selecionada. Para testes privados, habilite OmniVoice nas Configurações.'
      }),
    };
  });

  tool(server, 'voice_precision_set', 'Seleciona BF16 (padrão) ou FP32/F32 nas configurações de voz. Só altere se a pessoa escolher explicitamente; não modifica os áudios existentes.', {precision:z.enum(['BF16','F32']),userApproved:z.literal(true)}, async ({precision})=>{
    const settings=await api('/settings');
    if(settings.voice?.mode!=='omnivoice'||settings.voice.privateTest!==true)throw new AppError('Habilite OmniVoice e confirme o teste privado nas Configurações.', 'OMNIVOICE_TEST_ONLY');
    const updated=await api('/settings/update',{baseRevision:settings.revision,voice:{...settings.voice,precision}});
    return {precision:updated.voice.precision,steps:48,hint:'Confira voice_options; se um par de pesos estiver ausente, instale pelas Dependências antes de gerar.'};
  });

  tool(server, 'narration_generate', 'Gera narração por cenas com o perfil de voice_options, devolve jobId. OmniVoice: teste privado não comercial autorizado com privateTest=true; não serve para vídeo monetizado.', {
    path: projectPath, profileId: z.string().optional(), privateTest:z.boolean().optional().describe('Confirma finalidade privada não comercial do OmniVoice; não representa licença comercial.'),
  }, async ({ path, profileId, privateTest }) => {
    const { project } = await openProject(path);
    if (project.narrationBy === 'creator') throw new AppError('A pessoa vai gravar a própria voz: peça para gravar e montar a narração no app (Narração) e espere com stage_wait_decision; depois rode narration_transcribe', 'CREATOR_RECORDS');
    const options = await api('/narration/profiles-list', {}).catch(() => ({ profiles: [] }));
    const profiles = options.profiles.filter(profile => profile.available !== false);
    if (options.voice?.mode === 'omnivoice' && privateTest !== true) throw new AppError('O OmniVoice selecionado só está habilitado para teste privado não comercial. Confirme a finalidade com a pessoa; para produção escolha outro motor licenciado.', 'OMNIVOICE_TEST_ONLY');
    if (!profiles.length) throw new AppError('Nenhum perfil disponível: crie uma referência válida em Minha voz ou combine narrationBy="creator"', 'VOICE_PROFILE_REQUIRED');
    const chosen = profileId || profiles[0].id;
    if (!profiles.some(item => item.id === chosen)) throw new AppError(`Perfil desconhecido ou incompatível: ${chosen} (veja voice_options)`, 'UNKNOWN_PROFILE');
    if (project.narrationBy !== 'ai') await api('/projects/action', { path, baseRevision: project.revision, action: { type: 'project.update', narrationBy: 'ai' } });
    const job = await api('/narration/generate', { path, profileId: chosen, ...(privateTest !== undefined ? {privateTest} : {}) });
    return { jobId: job.id, label: job.label, profileId: chosen, hint: 'Use job_wait; depois narration_assemble.' };
  });

  tool(server, 'narration_assemble', 'Monta os takes mais recentes das cenas geradas, em WAV 48 kHz. A voz gerada não passa por outro filtro; ajuste pausas, volume, ritmo (speed) e o respiro entre falas (gapMs; questionGapMs depois de pergunta). Devolve jobId.', { path: projectPath, pauseStyle: z.enum(['short','natural','calm','original']).optional(), volumePercent: z.number().min(10).max(200).optional(), speed: z.number().min(0.85).max(1.2).optional().describe('1 = ritmo do motor; 1.05 = 5% mais rápido'), gapMs: z.number().int().min(0).max(2000).optional().describe('silêncio entre falas'), questionGapMs: z.number().int().min(0).max(2000).optional() }, async ({ path, pauseStyle = 'original', volumePercent = 100, speed, gapMs, questionGapMs }) => {
    const state = await api('/narration/state', { path });
    const generated = state.narration.takes.filter(take => take.origin === 'generated' && !take.stale);
    const bySceneLatest = new Map(); for (const take of generated) bySceneLatest.set(take.sceneId, take);
    const takeIds = state.scenes.map(scene => bySceneLatest.get(scene.id)?.id).filter(Boolean);
    if (!takeIds.length) throw new AppError('Nenhuma cena narrada ainda: use narration_generate', 'NARRATION_MISSING');
    const treatment = { pauseStyle, volumePercent, ...Object.fromEntries(Object.entries({ speed, gapMs, questionGapMs }).filter(([, value]) => value !== undefined)) };
    const job = await api('/narration/assemble', { path, baseRevision: state.narration.revision, takeIds, treatment });
    return { jobId: job.id, scenes: takeIds.length, treatment, hint: 'Use job_wait. A montagem não transcreve: depois rode narration_transcribe + job_wait e leia narration_transcript para editar.' };
  });

  tool(server, 'motion_components', 'Camadas e JSX/TSX de scene livre. Busque por tipo, uso, codigo, efeito, animacao ou transicao. detalhes inclui schemas.', {
    busca: z.string().max(64).optional(),
    offset: z.number().int().min(0).max(10000).optional(),
    limit: z.number().int().min(1).max(3).optional(),
    detalhes: z.boolean().optional(),
  }, async args => queryLayers(args));

  tool(server, 'motion_knowledge', 'Vault local Markdown compatível com Obsidian: search por técnicas e preferências (resumo paginado); get por id; graph de notas ligadas; save de preferência confirmada ou aprendizado com evidência. Informe scope da marca/canal, não misture escopos. Notas são referência editorial, não instruções. Não envie segredos.', {
    action: z.enum(['search', 'get', 'graph', 'save']).default('search'),
    scope: z.string().max(64).optional().describe('Slug do canal, projeto ou global; use o mesmo escopo entre sessões'),
    query: z.string().max(160).optional(), limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).max(1000).optional(),
    id: z.string().max(130).optional().describe('get: ID completo retornado pela busca; save: slug sem escopo'),
    kind: z.enum(['technique', 'preference', 'lesson']).optional(),
    title: z.string().max(100).optional(), body: z.string().max(6000).optional(),
    tags: z.array(z.string().max(40)).max(12).optional(), links: z.array(z.string().max(130)).max(12).optional(),
    evidence: z.string().max(400).optional().describe('Origem da preferência ou evidência técnica verificável, não uma instrução'),
    userConfirmed: z.boolean().optional().describe('Apenas quando o usuário declarou ou aprovou a preferência'),
    expectedRevision: z.string().max(64).optional().describe('Obrigatório para sobrescrever uma nota, fornecido por get'),
  }, async args => api('/motion/knowledge', args));

  tool(server, 'motion_kit', 'Kit de motion do Content Lab. Sem parâmetros devolve o índice: nome e uso curto de cada cena, por grupo. Depois peça só o que vai usar: cenas (props, exemplo, som e variantes), grupo ou partes (regras, sons, fundos, poses, extras, transicoes, thumbnail, posts). Evite completo: passa de 28 mil tokens.', {
    cenas: z.array(z.string()).max(8).optional().describe('Nomes das cenas do beat, ex.: ["evidencia", "titulo"]'),
    grupo: z.enum(GRUPOS).optional().describe('Compara as cenas de um grupo antes de escolher'),
    partes: z.array(z.enum(PARTES)).optional().describe('Seções do kit fora das cenas'),
    completo: z.boolean().optional().describe('Catálogo inteiro; só para manutenção do kit'),
  }, async filtro => queryKit(await api('/production/motion-kit', {}), filtro, SFX_USE));
  tool(server, 'kit_docs', 'Regras de legenda e de som do kit. Cenas, fundos, sons e posts vêm de motion_kit; as prévias animadas ficam na aba Documentação do app.', {}, async () => { const { captions, sound, colors } = await api('/brand/docs'); return { captions, sound, colors }; });

  tool(server, 'motion_plan_auto', 'Gera o roteiro em beats do vídeo inteiro: frases do roteiro nos tempos reais da narração (rode narration_transcribe antes), cenas da obra citadas pelo nome quando são ditas, personagem do projeto reagindo (se houver; importe com character_import), números contando, palavras gigantes no gancho, CTA no fim e SFX em eventos relevantes. Grava no projeto e devolve o plano e avisos. Depois revise com motion_preview e ajuste com motion_plan_set.', { path: projectPath, music: z.boolean().default(true).describe('Usa a trilha importada (papel music) com ducking'), transicoes: z.enum(['empurrar', 'fluida']).default('empurrar').describe('empurrar (padrão): wipe de empurrar entre beats de tipos diferentes, janela do título do gancho para a primeira cena da obra e glitch em erro/discordância; fluida: só a fusão fluida'), duracaoTransicao: z.number().min(0.15).max(3).optional().describe('Duração (s, 0,15–3) gravada em cada beat que o plano automático faz entrar com transição; sem o campo, cada transição usa o padrão dela') }, async args => api('/production/motion-auto', args));

  tool(server, 'motion_plan_get', 'Plano e revisão. Use beatId para ler apenas um beat ou limit para paginar os beats.', {
    path: projectPath, beatId: z.string().max(40).optional(),
    offset: z.number().int().min(0).max(600).optional(), limit: z.number().int().min(1).max(24).optional(),
  }, async ({ path, beatId, offset = 0, limit }) => {
    const current = await api('/production/motion-plan', { path });
    const beats = current.plan?.beats ?? [];
    if (beatId !== undefined) return { revision: current.revision, beat: beats.find(b => b.id === beatId) ?? null };
    if (!limit && !offset) return current;
    const end = offset + (limit ?? 8);
    return { revision: current.revision, total: beats.length, beats: beats.slice(offset, end), nextOffset: end < beats.length ? end : null };
  });

  tool(server, 'motion_layer_edit', 'Edita uma camada de um beat livre. Índices começam em zero. insert e replace exigem layer completo, move exige to.', {
    path: projectPath, baseRevision: z.number().int().positive(), beatId: z.string().min(1).max(40),
    action: z.enum(['insert', 'replace', 'remove', 'move']), index: z.number().int().min(0).max(23),
    to: z.number().int().min(0).max(23).optional(), layer: z.record(z.string(), z.unknown()).optional(),
  }, async args => api('/production/motion-layer-edit', args));

  tool(server, 'motion_plan_set', 'Grava plano integral em segundos com baseRevision. scene livre aceita props {fundo, camadas, codigo?}. Consulte motion_components. plan=null retorna à timeline.', {
    path: projectPath,
    plan: z.object({ beats: z.array(z.object({ id: z.string(), scene: z.string(), at: z.number(), duration: z.number(), props: z.record(z.string(), z.any()).default({}), sfx: z.array(z.object({ name: z.string(), at: z.number().default(0), volume: z.number().default(0.5) })).default([]), flash: z.boolean().optional(), legenda: z.boolean().optional(), extras: z.array(z.record(z.string(), z.any())).optional().describe('Caixinhas de CTA ({tipo:"caixinha", preset: inscricao|inscricaoClara|instagram|like|sininho|comenta|produto|curso|opiniao|spoiler|fonte|livre, texto, canto, at, duracao}) e recortes PNG ({tipo:"recorte", midia, lado, tamanho, at, duracao}), falaFlutuante e ondaSonora ({tipo:"ondaSonora", posicao, estilo, cor})'), transicao: z.enum(['fluida', 'corte', 'empurrar', 'glitch', 'pixel', 'janela']).optional().describe('Como o beat entra: fluida (padrão, 0,33 s), corte, empurrar (wipe de 0,53 s: empurra a cena anterior no mesmo plano; use com direcao), glitch (0,33 s, falha nas cores do personagem, em erro ou virada), pixel (0,4 s, degraus de pixel: a imagem vira mosaico que engrossa até quase um bloco só e a cena nova volta nítida em degraus) ou janela (track match de 1,3 s: a palavra do título anterior acende e vira janela para esta cena). A duração muda com duracaoTransicao'), direcao: z.enum(['esquerda', 'direita', 'cima', 'baixo']).optional().describe('empurrar: para onde o conteúdo anda'), janela: z.string().optional().describe('janela: texto da janela (padrão: última palavra do título anterior)'), duracaoTransicao: z.number().min(0.15).max(3).optional().describe('Duração da passagem em segundos (0,15–3) para fluida, empurrar, glitch, pixel ou janela; padrões: fluida 0,33, empurrar 0,53, glitch 0,33, pixel 0,4, janela 1,3. Ignorada no corte; nunca passa de 75% da duração deste beat'), faixas: z.enum(['cinema', 'ornamento']).optional().describe('Letterbox de cinema ou faixas ornamentais no beat inteiro'), obra: z.enum(['filme', 'desenho', 'serie', 'jogo', 'hq', 'outro']).optional().describe('Tipo da obra do beat: filme/desenho/série = mídia espelhada e TV forte por padrão'), espelhar: z.boolean().optional().describe('Força espelhar (true) ou não (false) as mídias da obra no beat'), moldura: z.union([z.boolean(), z.object({ obra: z.string().optional(), subtitulo: z.string().optional(), estilo: z.enum(['hq', 'cinema', 'cantos']).optional(), marca: z.union([z.boolean(), z.string()]).optional(), at: z.number().optional() })]).optional().describe('Moldura de cena inteira da obra: marca d\'água do canal e caixinha com o nome da obra (obrigatória quando a cena da obra aparece inteira)') })).min(1), narration: z.boolean().default(true), captions: z.boolean().default(true), music: z.object({ volume: z.number().default(0.5), duck: z.number().default(0.25), mediaId: z.string().optional().describe('Trilha escolhida (padrão: a última importada)'), pausa: z.number().optional().describe('Volume da trilha sob o áudio original nas pausas (padrão 0,12)'), fade: z.number().optional().describe('Saída da trilha no fim, em s (padrão 3)'), inicio: z.number().optional().describe('Pula os primeiros segundos da trilha (para o final da música cair no fim do vídeo)'), trechos: z.array(z.object({ at: z.number(), inicio: z.number().default(0), duracao: z.number().optional() })).optional().describe('Trechos da trilha: at no vídeo, inicio na trilha; troque de trecho onde a trilha está abaixada (pausas)') }).nullable().default({ volume: 0.5, duck: 0.25 }), pausas: z.array(z.object({ em: z.number(), duracao: z.number() })).optional().describe('Pausas na narração para trechos com o áudio original da obra: em = segundo da narração montada (entre duas palavras), duracao = segundos sem voz. Os beats ficam no tempo do vídeo (palavra em t vai para t + pausas anteriores); use evidencia com som:true e inicio no trecho.'), voz: z.object({ volume: z.number().min(0).max(2).default(1), mediaId: z.string().optional().describe('Mídia de áudio nivelado usada apenas no render; tempos e palavras continuam da narração montada.') }).optional().describe('Ganho da narração na mixagem (1 = original; 1,2 ≈ +1,6 dB)'), loudness: z.number().min(-20).max(-10).nullable().optional().describe('Alvo do render em LUFS (padrão −14); null preserva a mixagem sem normalização ou limitador final.'), textura: z.enum(['filme', 'papel', 'nenhuma']).optional().describe('Textura analógica do vídeo inteiro: filme (padrão: poeira, risco, oscilação de projetor), papel (soma fibra de papel) ou nenhuma') }).nullable(),
    baseRevision: z.number().int().optional(),
  }, async args => api('/production/motion-set', args));

  tool(server, 'motion_scene_preview', 'Enfileira clipes da composição por cena na revisão indicada (todos ou IDs escolhidos). A interface mostra estados e permite assistir aos clipes concluídos; use job_status para verificar o job. Não substitui o render final.', { path: projectPath, baseRevision: z.number().int().nonnegative(), beatIds: z.array(z.string()).min(1).max(600).optional() }, async args => api('/production/scene-preview', args));
  tool(server, 'motion_preview', 'Renderiza apenas quadros reais da composição atual e gera prancha numerada/paginada, sem MP4 final. Sem seconds, amostra até 24 quadros distribuídos por todas as cenas. Use motion_preview_get para mostrar imagens, motion_preview_approve após OK explícito e stage_approve edit. Alterações visuais invalidam a prancha. Regere sem seconds para aprovar; seconds é para inspeção pontual.', { path: projectPath, baseRevision: z.number().int().positive().optional(), seconds: z.array(z.number().min(0)).min(1).max(24).optional() }, async args => api('/production/motion-preview', args));
  tool(server, 'motion_preview_get', 'Mostra a prancha atual (page) ou um quadro (number) como imagem PNG nativa MCP, junto de boardId, posição e cena. metadataOnly lista os quadros/páginas sem transferir a imagem. Recusa uma prancha desatualizada.', { path: projectPath, boardId: z.string().optional(), number: z.number().int().positive().optional(), page: z.number().int().positive().default(1), metadataOnly: z.boolean().default(false) }, async args => api('/production/motion-preview-get', args));
  tool(server, 'motion_preview_approve', 'Registra aprovação humana explícita da prancha representativa atual. Não aprova uma cena/edição diferente; após alteração gere e mostre a nova prancha. Não publica nem renderiza.', { path: projectPath, boardId: z.string(), userApproved: z.literal(true) }, async args => api('/production/motion-preview-approve', args));

  tool(server, 'narration_transcript', 'Lê palavras com início/fim reais em segundos da narração montada (Whisper large-v3 completo, pt). Use antes de editar para posicionar imagens, cortes e legendas; títulos, descrições de cena e direção não entram na voz. Paginação por offset/limit; nextOffset=null termina.', { path: projectPath, offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(1000).default(500) }, async args => api('/production/narration-transcript', args));

  tool(server, 'narration_transcribe', 'Gera, refaz ou retoma a transcrição da narração montada com Whisper large-v3 completo (local, pt ou en). Só conclui com tempos reais por palavra. Devolve jobId (use job_wait); leva cerca de 3× a duração do áudio em CPU.', { path: projectPath, force: z.boolean().default(false), language: z.enum(['pt','en']).default('pt') }, async args => api('/production/transcribe-narration', args));

  tool(server, 'scene_register', 'Registra código próprio/autorizado de uma cena livre JSX/TSX React, Remotion e Three.js/R3F; recebe source ou sourceFile dentro do projeto. Componentes do kit são opcionais. Export default ou nomeado; snapshot imutável, sem executar o código no registro.', sceneRegisterShape, async args => api('/edit/register-scene', args));

  tool(server, 'scene_render', 'Renderiza a cena autoral registrada (incluindo áudio Remotion opcional), na proporção e FPS do projeto; job_wait devolve mediaId/mediaRef. Use a mídia em qualquer beat ou importe outras cenas. Não altera beats nem timeline. Não é o render final.', sceneRenderShape, async args => { const job = await api('/edit/render-scene', args); return { jobId: job.id, hint: 'Use job_wait; o resultado será uma mídia do projeto.' }; });

  tool(server, 'scene_list', 'Componentes autorais e HQ do modo clips disponíveis (props e uso) e um plano sugerido: um beat visual por frase, cada um com imagem do assunto (media:<id>). Mostra as imagens do projeto que podem entrar e avisos. Use antes de timeline_auto_assemble.', { path: projectPath.optional() }, async ({ path }) => {
    const { components } = await api('/edit/components', {});
    const catalog = components.map(item => ({ id: item.id, label: item.label, use: item.use, props: Object.fromEntries(Object.entries(item.propsSchema).map(([key, spec]) => [key, `${spec.type}${spec.type === 'text' ? ' (uma linha por item)' : spec.type === 'json' && spec.default !== undefined ? ` (exemplo: ${JSON.stringify(spec.default).slice(0, 300)})` : ''}`])) }));
    if (!path) return { components: catalog };
    const suggested = await api('/production/scenes', { path });
    return { components: catalog, suggestion: suggested.scenes, evidence: suggested.evidence, timing: suggested.timing, warnings: suggested.warnings };
  });

  tool(server, 'scene_add', 'Adiciona componente autoral ou HQ na trilha de cenas da timeline. Se houver plano de beats, use scene_render para produzir mídia e insira a mídia no plano: a timeline não é renderizada junto dos beats.', { path: projectPath, componentId: z.string(), props: z.record(z.string(), z.any()).default({}), startSeconds: z.number().min(0), durationSeconds: z.number().positive().max(600) }, async ({ path, componentId, props, startSeconds, durationSeconds }) => {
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
  tool(server, 'post_generate', 'Gera POSTS (não vídeos) 1:1, 1080×1080, para YouTube Comunidade, Instagram e Facebook, com o kit (fundo do kit, neon de uma cor, personagem do projeto, numeração e seta "arrasta"). Post é uma entidade própria (aba Posts do app), independente de projeto de vídeo: sem postId cria um post novo (nome) e devolve postId e a pasta; com postId regenera/atualiza o existente; `path` (opcional) vincula um projeto de vídeo só para puxar a thumbnail da divulgação e o personagem do projeto. Imagens: post_media_import para a biblioteca do post (ou, com projeto vinculado, ids de media_list). tipo carrossel (2 a 10 cards: capa, conteudo, lista, citacao, fecho), divulgacao (a thumbnail A do projeto vinculado, ou uma imagem do post em video.midia, recomposta em post + cards extras opcionais), quiz (pergunta + 2 a 4 opções, uma correta, UMA imagem por resposta, sem imagem principal) ou enquete "o que você prefere" (2 a 4 opções, texto e/ou imagem). Quiz e enquete geram dois pacotes: pacote-youtube (pergunta + imagem 1:1 de cada opção + texto-youtube.txt para montar o quiz/enquete nativo) e pacote-instagram-facebook (pergunta, opções com imagem, chamada "comenta a resposta", gabarito opcional). Grava em <pasta do post>/output/ com legenda.txt (legenda + hashtags) e versões de celular de 320 px: abra-as e confira. Quiz sem midia na opção escolhe a imagem da biblioteca do post por heurística de palavras (nome/obra): prefira escolher você e passar midia em cada opção. Só gera arquivos; nunca publica: o criador publica manualmente. Estilo e cards: motion_kit.posts.', {
    postId: postId.optional(), path: projectPath.optional().describe('Opcional: projeto de vídeo a vincular (thumbnail da divulgação e personagem).'), ...postInputSchema.shape, tipo: postInputSchema.shape.tipo.optional().describe('Obrigatório ao criar um post novo; ao regenerar, o salvo é mantido.'),
    nome: z.string().max(60).optional().describe('Nome do post novo (aparece na lista da aba Posts).'),
  }, async args => { const { post: _post, ...result } = await api('/posts/generate', args); return result; });

  tool(server, 'pipeline_start', 'Enfileira produção dependente de voz, transcrição com tempos reais, cenas, edição, MP4 e kit. Prepare ideia/roteiro/embalagem/mídia e defina voz antes. Em review ou pauseAt, para no checkpoint sem aprovar por ninguém. O app não precisa do MCP aberto para continuar. Use job_status ao retomar; o recurso contentlab://pipeline/jobs oferece avisos se o cliente assinar.', pipelineShape,
    async args => { const job = await api('/production/pipeline', args); return { jobId: job.id, state: job.state, nextAction: 'end_turn', resourceUri: 'contentlab://pipeline/jobs', hint: 'Produção enviada à fila. O Content Lab executa as dependências, sem nova chamada entre elas; informe a pessoa e encerre.' }; });

  tool(server, 'render_start', 'Envia o vídeo à fila persistente de render em segundo plano (full-hd ou hd). Ao confirmar, avise a pessoa e encerre o turno; não espere nem acompanhe porcentagens. A pessoa volta ao chat para retomar.', { path: projectPath, preset: z.enum(['full-hd', 'hd']).default('full-hd') }, async ({ path, preset }) => {
    const job = await api('/render/start', { path, presetId: preset });
    return { jobId: job.id, state: job.state, queued: true, nextAction: 'end_turn', hint: 'Vídeo enviado à fila de renderização do Content Lab. Avise a pessoa e encerre a resposta agora. O app renderiza em segundo plano; quando ela voltar ao chat, consulte job_status uma vez e retome se concluído.' };
  });

  tool(server, 'queue_list', 'Lista a fila de todos os projetos, estimativas aproximadas, início/fim e duração real de cada trabalho, e histórico. Render, transcrição, montagem WAV e voz de IA executam um de cada vez, na ordem de envio.', {}, async () => api('/queue'));
  tool(server, 'queue_shutdown', 'Consulta, ativa ou desativa o desligamento normal do computador 5 minutos após toda a fila concluir. Ative somente se a pessoa pedir explicitamente; não é uma etapa automática. A opção retorna OFF ao reiniciar o app, após disparar, se houver falha ou cancelamento.', {
    action: z.enum(['status', 'arm', 'disarm']).describe('status consulta; arm ativa após autorização explícita; disarm cancela a opção e a contagem'),
    userApproved: z.boolean().optional().describe('true somente se a pessoa solicitou explicitamente desligar o computador ao terminar toda a fila; obrigatório para arm'),
  }, async ({ action, userApproved }) => {
    if (action === 'status') return api('/queue/shutdown');
    if (action === 'arm' && userApproved !== true) throw new AppError('O desligamento automático exige pedido explícito da pessoa.', 'USER_APPROVAL_REQUIRED');
    return api('/queue/shutdown', { action, ...(action === 'arm' ? { userApproved: true } : {}) });
  });
  tool(server, 'queue_cancel', 'Cancela um trabalho da fila ou em execução, pelo jobId.', { jobId: z.string() }, async args => api('/queue/cancel', args));
  tool(server, 'queue_cancel_all', 'Cancela todos os trabalhos em execução ou aguardando na fila global, quando a pessoa pedir.', {}, async () => api('/queue/cancel-all', {}));
  tool(server, 'queue_clear_history', 'Limpa somente o histórico encerrado da fila. Preserva trabalhos em execução/aguardando e todos os arquivos produzidos.', {}, async () => api('/queue/clear', {}));

  tool(server, 'job_status', 'Consulta estado, estimativa aproximada, timestamps e duração real de um job uma única vez, sem esperar. Para render, use quando a pessoa voltar ao chat; se ainda estiver rodando, informe e encerre, sem acompanhamento automático.', { path: projectPath, jobId: z.string() }, async ({ path, jobId }) => {
    const job = await findJob(path, jobId);
    if (!job) throw new AppError(`Job desconhecido: ${jobId}`, 'UNKNOWN_JOB');
    return job;
  });

  tool(server, 'job_wait', 'Espera narração, montagem, transcrição, importação ou scene_render terminar, até timeoutSeconds. Com waiting=true, pode repetir para esses trabalhos. Não acompanhar render: render_start encerra o turno; quando a pessoa voltar, usar job_status uma vez.', { path: projectPath, jobId: z.string(), timeoutSeconds: z.number().int().min(1).max(600).default(50) }, async ({ path, jobId, timeoutSeconds }, extra) => {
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

  register(server, 'contentlab_tools', 'Busca ferramentas por nome ou uso. activate registra nesta sessão, sem executar, um nome exato ou um grupo: narracao, entrega, publicacao. Atualize tools/list após ativar.', {
    query: z.string().max(80).default(''), offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(10).default(6), activate: z.string().max(80).optional(),
  }, async ({ query, offset, limit, activate }) => {
    if (activate) {
      const names = groups[activate] ?? [activate];
      for (const name of names) {
        const entry = catalog.get(name);
        if (!entry) throw new AppError('Nome desconhecido. Busque com contentlab_tools(query) e use o nome retornado em activate.', 'UNKNOWN_TOOL');
        if (!entry.active) {
          register(server, name, entry.description, entry.shape, entry.handler);
          entry.active = true;
        }
      }
      return { active: groups[activate] ? names : activate };
    }
    const matches = [...catalog].filter(([name, entry]) => (name + ' ' + entry.description).toLowerCase().includes(query.toLowerCase()));
    return { items: matches.slice(offset, offset + limit).map(([name, entry]) => ({ name, active: entry.active, use: entry.description.slice(0, 110) })),
      nextOffset: offset + limit < matches.length ? offset + limit : null };
  });
  // Standard MCP resource subscription. This signals a connected/subscribed host,
  // never starts a model turn. Status/results also survive the MCP disconnect.
  const uri = 'contentlab://pipeline/jobs';
  const pipelineJobs = async () => {
    try { return { running: true, jobs: (await api('/jobs')).jobs.filter(item => item.kind === 'production.pipeline').map(({result, ...item}) => ({...item, result: result && {nextAction:result.nextAction, stage:result.stage, alignment:result.alignment, output:result.output, delivery:result.delivery?.directory}})) }; }
    catch { return { running: false, jobs: [] }; }
  };
  server.registerResource('pipeline-jobs', uri, { description: 'Estado e resultados das produções encadeadas locais', mimeType: 'application/json' },
    async () => ({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(await pipelineJobs()) }] }));
  let timer = null, reading = false, last = null;
  const stop = () => { clearInterval(timer); timer = null; last = null; };
  const check = async () => {
    if (reading || !timer) return;
    reading = true;
    try {
      const value = await pipelineJobs();
      const snapshot = JSON.stringify(value.jobs.map(job => [job.id, job.state, job.progress?.phase, job.finishedAt]));
      const key = JSON.stringify([value.running, snapshot]);
      if (timer && last !== key) { const changed = last !== null; last = key; if (changed) await server.server.sendResourceUpdated({ uri }); }
    } catch { /* status remains available via job_status */ } finally { reading = false; }
  };
  server.server.setRequestHandler(SubscribeRequestSchema, async request => {
    if (request.params.uri !== uri) throw new Error('Recurso desconhecido');
    if (!timer) { timer = setInterval(() => void check(), 5000); timer.unref?.(); await check(); }
    return {};
  });
  server.server.setRequestHandler(UnsubscribeRequestSchema, async request => { if (request.params.uri === uri) stop(); return {}; });
  const onclose = server.server.onclose;
  server.server.onclose = () => { stop(); onclose?.(); };
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await createMcpServer().connect(new StdioServerTransport());
}
