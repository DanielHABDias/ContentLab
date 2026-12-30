import { workEstimate, calibrateEstimate, renderEstimate, sceneEstimate } from './job-timing.js';
import path from 'node:path';
import { z } from 'zod';
import { scenesFromScript } from '../audio/narration-service.js';
import { motionPlanSchema } from '../core/contracts.js';
import { mediaRefs } from '../render/motion-renderer.js';
import { readProjectDirectory } from './project-registry.js';
import { needsMotionBoard } from './motion-board.js';
import { resolveAnchorTemplate, validateAnchorTemplate, replaceSceneAliases, estimateAuthoredDurations } from './pipeline-anchors.js';

const fail = (message, code = 'PIPELINE_INVALID') => Object.assign(new Error(message), { code });
const json = z.record(z.string(), z.unknown());
export const pipelineShape = {
  path: z.string().min(1), baseRevision: z.number().int().nonnegative(),
  narrationSource: z.enum(['generate', 'assembled']).default('generate'),
  profileId: z.string().optional(), privateTest: z.boolean().default(false), language: z.enum(['pt', 'en']).default('pt'),
  plan: json.describe('Plano motion completo com marcadores {$time:{phrase, occurrence?, edge?, offsetSeconds?}, relativeToBeat?} e {$duration:{from:anchor,to:anchor}}. Âncora de áudio: {audio:"start"|"end"}.'),
  authoredScenes: z.array(z.strictObject({
    alias: z.string().regex(/^[a-z0-9_-]{1,40}$/), componentId: z.string().regex(/^custom_[a-f0-9]{48}$/),
    durationSeconds: z.union([z.number().positive().max(600), json]), props: json.default({}),
  })).max(120).default([]).describe('Cenas TSX já registradas via scene_register; duração e props podem usar âncoras. No plano, scene:alias vira media:ID.'),
  pauseStyle: z.enum(['short', 'natural', 'calm', 'original']).default('original'),
  volumePercent: z.number().min(10).max(200).default(100),
  preset: z.enum(['full-hd', 'hd']).default('full-hd'),
  stopAfter: z.enum(['alignment', 'edit', 'delivery']).default('delivery'),
};
const pipelineSchema = z.strictObject(pipelineShape);
const scriptOf = project => scenesFromScript(project.creative?.script);
const speechOf = project => scriptOf(project).map(scene => scene.text).join(' ');
const fingerprint = project => JSON.stringify([project.creative, project.timeline, project.mode, project.pauseAt, project.narrationBy, project.aspectRatio]);

/** A composite job keeps the global slot for the entire chain. Child operations
 * reuse existing production services and keep their normal IDs/artifacts.
 * Disconnecting the MCP does not stop the local HTTP app or its queue. */
export class PipelineOperations {
  constructor(app) { this.app = app; this.jobs = app.mediaOps.jobs; }
  async start(input) {
    const args = pipelineSchema.parse(input);
    const directory = path.resolve(args.path);
    await this.app.ready();
    const project = await readProjectDirectory(directory);
    if (project.revision !== args.baseRevision) throw fail('Leia a revisão atual antes de enfileirar.', 'REVISION_CONFLICT');
    if (JSON.stringify([args.plan, args.authoredScenes]).length > 1_000_000) throw fail('Plano excede 1 MB.');
    const aliases = args.authoredScenes.map(scene => scene.alias);
    if (new Set(aliases).size !== aliases.length) throw fail('Aliases de cenas precisam ser únicos.');
    validateAnchorTemplate(args.plan, args.authoredScenes, speechOf(project));
    replaceSceneAliases(args.plan, Object.fromEntries(aliases.map(alias => [alias, 'media:placeholder'])));
    for (const scene of args.authoredScenes) {
      await this.app.components.inspect(scene.componentId);
      const prior = aliases.slice(0, aliases.indexOf(scene.alias));
      replaceSceneAliases(scene.props, Object.fromEntries(prior.map(alias => [alias, 'media:placeholder'])));
    }
    validateMedia(project, args.plan);
    if (args.narrationSource === 'generate') {
      if (project.narrationBy !== 'ai') throw fail('Defina narrationBy=ai na etapa Narração antes de gerar.', 'VOICE_PROFILE_REQUIRED');
      if (!args.profileId || args.privateTest !== true) throw fail('Escolha o perfil e confirme teste privado não comercial.', 'OMNIVOICE_TEST_ONLY');
      const current = await this.app.narrationOps.profileList();
      if (!current.some(profile => profile.id === args.profileId && this.app.narrationOps.profileAvailable(profile))) throw fail('Perfil indisponível.', 'UNKNOWN_PROFILE');
    }
    const measured = args.narrationSource === 'assembled' ? project.media.find(item => item.id === project.narrationMediaId)?.metadata?.durationSeconds : null;
    const basis = measured || Math.max(1, speechOf(project).length / 15);
    const voiceFactor = args.narrationSource === 'generate' ? ((await Promise.resolve().then(()=>this.app.setup.voicePlan()).catch(()=>null))?.estimate?.realtimeFactor || 8) : 0;
    // Estimate stages separately using local comparable jobs. Approximate anchor
    // durations affect workload only; actual editing still requires real words.
    const history=this.jobs.list().reverse();
    const stage=(basis,factor,key,kind,overhead)=>calibrateEstimate(workEstimate(basis,factor,key,overhead),history,kind);
    const transcription=stage(basis,3,'transcribe:'+args.language,'transcription',15);
    const assemble=args.narrationSource==='generate'?stage(basis,args.pauseStyle==='original'?.5:2,'assemble:'+args.pauseStyle,'narration.assemble',15):null;
    const scenes=args.stopAfter==='alignment'?[]:estimateAuthoredDurations(speechOf(project),args.authoredScenes,basis).map((d,i)=>calibrateEstimate(sceneEstimate(d,1,project.aspectRatio,project.timeline.fps,args.authoredScenes[i].componentId),history,'scene.render'));
    const willRender=args.stopAfter==='delivery';
    const render=willRender?calibrateEstimate(renderEstimate({...project,motion:{beats:[{at:0,duration:basis}]}},args.preset),this.app.renderQueue.list().reverse(),'render'):null;
    const stages={voice:voiceFactor?Math.ceil(basis*voiceFactor+15):0,assemble:assemble?.seconds||0,transcription:transcription?.seconds||0,authoredScenes:scenes.reduce((sum,item)=>sum+item.seconds,0),render:render?.seconds||0};
    const estimated=Object.values(stages).reduce((sum,n)=>sum+n,45);
    const estimate={...workEstimate(basis,estimated/basis,['pipeline',args.narrationSource,args.language,args.preset,args.stopAfter,project.mode,args.authoredScenes.length?'author':'kit'].join(':'),0),stages};
    const occupied = job => ['queued', 'running'].includes(job.state);
    if (this.jobs.list({ projectPath: directory }).some(occupied) || this.app.renderQueue.list({ projectPath: directory }).some(occupied))
      throw fail('Este projeto já tem trabalhos em andamento.', 'PROJECT_BUSY');
    return this.jobs.start({ kind: 'production.pipeline', projectPath: directory, estimate, label: 'Produção completa · ' + project.title,
      run: ({ id, signal, progress }) => this.app.workScheduler.within(id, () => this.app.activities.track(directory, 'produção encadeada', activitySignal =>
        this.#run(args, project, AbortSignal.any([signal, activitySignal]), progress), { cancellable: true })) });
  }

  async #run(args, submitted, signal, progress) {
    const directory = path.resolve(args.path);
    const baseline = fingerprint(submitted);
    const voiceConfig = JSON.stringify(this.app.settings.voice);
    let expectedMotion = JSON.stringify(submitted.motion);
    const steps = {};
    const report = (phase, update = {}) => progress({ phase, steps: structuredClone(steps), ...update });
    const current = async () => {
      signal.throwIfAborted();
      const project = await readProjectDirectory(directory);
      if (fingerprint(project) !== baseline || JSON.stringify(project.motion) !== expectedMotion || (args.narrationSource === 'generate' && JSON.stringify(this.app.settings.voice) !== voiceConfig))
        throw fail('Roteiro, opções ou edição mudaram enquanto a fila rodava. Preserve os arquivos gerados e revise.', 'REVISION_CONFLICT');
      return project;
    };
    const initial = await current();
    if (initial.revision !== args.baseRevision) throw fail('Projeto mudou antes de iniciar a cadeia.', 'REVISION_CONFLICT');
    const runChild = async (name, start, render = false) => {
      await current();
      report(name, { childJobId: null });
      const launched = await start();
      const id = launched.id || launched.jobId;
      if (!id) { steps[name] = launched; report(name); return launched; }
      steps[name] = { id, state: 'running', estimatedSeconds: launched.estimatedSeconds ?? null }; report(name, { childJobId: id });
      const cancel = () => { if (render) void this.app.renderQueue.cancel(id).catch(() => {}); else { try { this.jobs.cancel(id); } catch {} } };
      signal.addEventListener('abort', cancel, { once: true }); if (signal.aborted) cancel();
      try {
        const result = await (render ? this.app.renderQueue.wait(id) : this.jobs.waitFor(id));
        steps[name] = { id, state: result.state, estimatedSeconds: result.estimatedSeconds ?? null, durationSeconds: result.durationSeconds ?? null, ...(render ? { output: result.output } : {}) }; report(name, { childJobId: null });
        signal.throwIfAborted();
        if (result.state !== 'completed') throw fail(name + ': ' + (result.error || result.state), result.code || 'PIPELINE_CHILD_FAILED');
        await current();
        return render ? result : result.result;
      } finally { signal.removeEventListener('abort', cancel); }
    };
    const reopenIfApproved = async (stageId, reason) => {
      const project = await current();
      if (project.stages.find(item => item.id === stageId)?.state === 'approved') {
        await this.app.runProjectAction({ path: directory, baseRevision: project.revision, action: { type: 'stage.reopen', stageId, reason, author: 'pipeline' } });
      }
    };
    const review = (stage, details = {}) => {
      this.app.queueShutdown.cancel('Desligamento cancelado: a produção aguarda revisão.');
      return { nextAction: 'review', stage, steps, ...details };
    };
    // Never approve human review checkpoints, or earlier missing work.
    const approve = async stageId => {
      const project = await current();
      const stage = project.stages.find(item => item.id === stageId);
      if (stage?.state === 'approved') return true;
      if (project.mode !== 'autonomous' || (project.pauseAt || []).includes(stageId)) return false;
      if (!stage?.dependsOn.every(id => project.stages.find(item => item.id === id)?.state === 'approved')) return false;
      await this.app.runProjectAction({ path: directory, baseRevision: project.revision, action: { type: 'stage.approve', stageId, expectedRevision: stage.revision, author: 'pipeline (modo autônomo)' } });
      return true;
    };
    // Earlier creative/media steps should already be approved. Private OmniVoice
    // marks narration rights pending, so even a completed test isn't publishable.
    if (args.narrationSource === 'generate') {
      await reopenIfApproved('narration', 'Nova geração de narração pela cadeia');
      const result = await runChild('Gerar voz', () => this.app.narrationOps.generate({ path: directory, profileId: args.profileId, privateTest: args.privateTest, language: args.language }));
      const takes = new Map(result.results.map(item => [item.sceneId, item.takeId]));
      const ids = scriptOf(submitted).map(scene => takes.get(scene.id));
      if (ids.some(id => !id)) throw fail('Nem todos os blocos têm takes da geração desta cadeia.');
      const state = await this.app.narrationOps.state({ path: directory });
      await runChild('Montar WAV', () => this.app.narrationOps.assemble({ path: directory, baseRevision: state.narration.revision, takeIds: ids, treatment: { pauseStyle: args.pauseStyle, volumePercent: args.volumePercent } }));
    }
    const state = await this.app.narrationOps.state({ path: directory });
    const mediaId = state.narration.assembled?.mediaId;
    if (!mediaId || state.narration.assembled.outdated) throw fail('Monte a narração atual.', 'NARRATION_MISSING');
    const media = (await current()).media.find(item => item.id === mediaId);
    if ((media?.rights === 'pending' || state.narration.assembled.usage === 'private-noncommercial-test') && !(args.privateTest === true && state.narration.assembled.usage === 'private-noncommercial-test'))
      throw fail('A narração tem direitos pendentes. Teste OmniVoice privado requer privateTest=true.', 'RIGHTS_PENDING');
    await runChild('Transcrever palavras', () => this.app.productionOps.transcribeNarration({ path: directory, language: args.language }));
    const words = [];
    let offset = 0;
    while (offset !== null) {
      const page = await this.app.productionOps.narrationTranscript({ path: directory, offset, limit: 1000 });
      if (page.mediaId !== mediaId || page.language !== args.language) throw fail('A transcrição pertence a outra narração/idioma.', 'NARRATION_CONFLICT');
      words.push(...page.words); offset = page.nextOffset;
    }
    const project = await current();
    const audioSeconds = project.media.find(item => item.id === mediaId)?.metadata?.durationSeconds;
    report('Alinhar plano aos tempos reais');
    const aligned = resolveAnchorTemplate({ plan: args.plan, authoredScenes: args.authoredScenes, script: speechOf(project), words, durationSeconds: audioSeconds });
    const alignment = { mediaId, language: args.language, words: words.length, durationSeconds: audioSeconds };
    steps['Alinhar plano'] = alignment; report('Plano alinhado');
    if (args.stopAfter === 'alignment' || !await approve('narration')) return review('narration', { alignment, alignedPlan: aligned.plan });
    let authoredBoard = null;
    if ((project.mode === 'review' || project.pauseAt?.includes('edit')) && aligned.authoredScenes.length) {
      report('Preparar prancha de cenas autorais');
      authoredBoard = await this.app.productionOps.motionBoard.authored({ path: directory, aligned: {...aligned,audioSeconds}, signal });
      if (authoredBoard && !authoredBoard.approved) {
        steps['Prancha autoral'] = { boardId: authoredBoard.boardId, revision: authoredBoard.revision, frameCount: authoredBoard.frameCount };
        return review('edit', { alignment, revision: (await current()).revision, board: authoredBoard, checkpoint: 'authored-board', hint: 'Aprove a prancha autoral e reenvie o mesmo pipeline com narrationSource:assembled. Depois, confira a composição completa se divergir.' });
      }
    }
    const aliases = {};
    for (const scene of aligned.authoredScenes) {
      if (authoredBoard?.approved) await this.app.productionOps.motionBoard.assertAuthoredSources(directory, authoredBoard);
      const result = await runChild('Cena autoral ' + scene.alias, () => this.app.customScenes.render({ path: directory, componentId: scene.componentId, durationSeconds: scene.durationSeconds, props: replaceSceneAliases(scene.props, aliases), scale: 1 }));
      aliases[scene.alias] = result.mediaRef;
    }
    report('Salvar edição sincronizada');
    const plan = motionPlanSchema.parse(replaceSceneAliases(aligned.plan, aliases));
    let before = await current(); validateMedia(before, plan);
    if (JSON.stringify(before.motion) !== JSON.stringify(plan)) {
      await reopenIfApproved('edit', 'Novo plano ancorado altera a edição aprovada');
      before = await current(); validateMedia(before, plan);
      const saved = await this.app.productionOps.motionPlanSet({ path: directory, plan, baseRevision: before.revision });
      expectedMotion = JSON.stringify(saved.plan);
    }
    const boardRequired = needsMotionBoard(await current());
    if (boardRequired) {
      report('Preparar prancha de revisão');
      let board = await this.app.productionOps.motionBoard.status(directory);
      if (!board?.current || !board.representative) board = await this.app.productionOps.motionPreview({ path: directory, baseRevision: (await current()).revision, signal });
      steps['Prancha'] = { boardId: board.boardId, revision: board.revision, frameCount: board.frameCount };
      if (!board.approved && authoredBoard?.approved && await this.app.productionOps.motionBoard.carryAuthoredApproval(directory, authoredBoard, board)) board = await this.app.productionOps.motionBoard.status(directory);
      report('Prancha pronta');
      if (!board.approved || args.stopAfter === 'edit') return review('edit', { alignment, revision: (await current()).revision, board });
      // The human already approved these sampled visuals. This is not a new
      // decision; carry the same approval to the edit stage. Leave the review
      // stage open for the final rendered video (not a second pre-render gate).
      const p = await current(); const edit = p.stages.find(stage => stage.id === 'edit');
      if (edit.state !== 'approved') await this.app.runProjectAction({ path: directory, baseRevision: p.revision, action: { type:'stage.approve', stageId:'edit', expectedRevision:edit.revision, author:'usuário (prancha aprovada)' } });
    }
    else {
      if (args.stopAfter === 'edit' || !await approve('edit')) return review('edit', { alignment, revision: (await current()).revision });
      if (!await approve('review')) return review('review', { alignment, revision: (await current()).revision });
    }
    if (boardRequired && project.mode === 'autonomous' && project.pauseAt.includes('review') && !await approve('review')) return review('review', { alignment, revision: (await current()).revision });
    validateMedia(await current(), plan);
    const rendered = await runChild('Render final', () => this.app.enqueueRender({ path: directory, presetId: args.preset }), true);
    report('Preparar kit de entrega');
    signal.throwIfAborted();
    const delivered = await this.app.productionOps.deliverable({ path: directory });
    await current();
    if (!rendered.output || delivered.video !== rendered.output) throw fail('O kit não aponta para o render desta cadeia.');
    steps['Entrega'] = { directory: delivered.directory, files: delivered.files }; report('Entrega pronta');
    return { nextAction: 'inspect_delivery', alignment, renderJobId: rendered.id, output: rendered.output, delivery: delivered, steps };
  }
}

function validateMedia(project, plan) {
  for (const id of mediaRefs({ beats: plan.beats })) {
    const media = project.media.find(item => item.id === id);
    if (!media || media.rights === 'pending') throw fail('Mídia ausente ou com direitos pendentes: ' + id, 'RIGHTS_PENDING');
  }
  if (plan.music !== null) {
    const selected = plan.music?.mediaId ? project.media.find(item => item.role === 'music' && item.id === plan.music.mediaId) : project.media.filter(item => item.role === 'music').at(-1);
    if (!selected || selected.rights === 'pending') throw fail('Importe uma trilha autorizada (papel music), selecione seu ID ou use music:null.', 'RIGHTS_PENDING');
  }
}
