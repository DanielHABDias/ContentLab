import { analyzeVideo } from '../media/video-analysis.js';
import { PublishedCleanup } from './published-cleanup.js';
import { segmentCacheRoot, withProjectCacheLease } from '../render/project-cache-lease.js';
import { FaceSwapService } from '../face-swap/service.js';
import { GoogleSync } from '../integrations/google-sync.js';
import { PublishService } from '../publish/service.js';
import { localToday } from '../core/publication.js';
import { VOICE_MODES, normalizeVoiceSettings, OMNIVOICE_PRECISIONS } from '../core/voice-modes.js';
import { lstat, mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { MIGRATABLE, ROOT_KINDS, SettingsStore, StorageService, sizeOf, validateFolder } from './storage-service.js';
import os from 'node:os';
import path from 'node:path';
import { idSchema } from '../core/contracts.js';
import { LOCK_FILE, withProjectLock } from '../core/project-lock.js';
import { FEATURES, featureBlock } from '../core/capabilities.js';
import { SetupService } from '../setup/setup-service.js';
import { AppsService } from '../system/apps.js';
import { MediaOperations } from './media-operations.js';
import { NarrationOperations } from './narration-operations.js';
import { EditOperations } from './edit-operations.js';
import { CustomSceneOperations } from './custom-scene-operations.js';
import { PostOperations } from './post-operations.js';
import { PipelineOperations } from './pipeline-operations.js';
import { ProductionOperations } from './production-operations.js';
import { needsMotionBoard } from './motion-board.js';
import { BrandDocs } from './brand-docs.js';
import { ActivityTracker, LifecycleError, SystemOpener, SystemTrash } from './project-lifecycle.js';
import { ProjectRegistry, readProjectDirectory } from './project-registry.js';
import { ProjectStore } from '../core/project-store.js';
import { createWorkflow } from '../core/workflow.js';
import { PackageService } from '../package/package-service.js';
import { NativeDialog } from './native-dialog.js';
import { AgentService } from '../core/agent-service.js';
import { randomUUID } from 'node:crypto';
import pkg from '../../package.json' with { type: 'json' };
import { MediaService } from '../media/media-service.js';
import { FfmpegRenderer } from '../render/ffmpeg-renderer.js';
import { ComponentRegistry } from '../timeline/component-registry.js';
import { RemotionComponentRuntime } from '../render/remotion-component-runtime.js';
import { fileURLToPath } from 'node:url';
import { WorkScheduler } from './work-scheduler.js';
import { QueueShutdown } from './queue-shutdown.js';
import { RenderQueue } from '../render/render-queue.js';
import { BUNDLED_COMPONENTS } from '../timeline/components/catalog.js';

const bundledDirectory = import.meta.url.startsWith('file:') ? path.join(path.dirname(fileURLToPath(import.meta.url)), '../timeline/components') : path.join(process.cwd(), 'src/timeline/components');

export class LocalApplicationService {
  constructor({ dataDirectory, dialog = new NativeDialog({ dataDirectory: path.resolve(dataDirectory) }), packages = new PackageService(), media = null, renderer = null, trash = new SystemTrash(), opener = new SystemOpener(), activities = new ActivityTracker(), setup = null, toolsDirectory = null, projectsDirectory = null, renderCacheDirectory = null, transcriber = null, voice = null, voiceCleanup, updater = null, apps = new AppsService(), faceSwap = {}, shutdownOptions = {} }) {
    this.apps = apps;
    this.dataDirectory = path.resolve(dataDirectory);
    this.publishedCleanup = new PublishedCleanup(this);
    this.projectsDirectory = path.resolve(projectsDirectory || path.join(this.dataDirectory, 'projects'));
    this.updater = updater;
    this.google = new GoogleSync(this);
    this.publisher = new PublishService({ dataDirectory: this.dataDirectory, load: directory => this.#publishSource(directory), onSent: job => this.#recordPublication(job) });
    this.registry = new ProjectRegistry(this.dataDirectory, { scanRoots: () => [this.projectsDirectory] });
    this.injected = { media: Boolean(media), renderer: Boolean(renderer), setup: Boolean(setup) };
    this.defaults = { roots: { projects: this.projectsDirectory, media: path.join(this.dataDirectory, 'media'), renderCache: path.resolve(renderCacheDirectory || path.join(this.dataDirectory, 'render')), tools: path.resolve(toolsDirectory || path.join(this.dataDirectory, 'tools')), renderOutput: null }, limits: { cacheMaxBytes: null, minFreeBytes: 2 * 1024 ** 3 } };
    this.workScheduler = new WorkScheduler();
    this.renderOutputReservations = new Set();
    this.mediaOps = new MediaOperations(this, { transcriber });
    this.narrationOps = new NarrationOperations(this, { voice, voiceCleanup });
    this.faceSwap = new FaceSwapService(this, faceSwap);
    this.editOps = new EditOperations(this);
    this.customScenes = new CustomSceneOperations(this);
    this.productionOps = new ProductionOperations(this);
    this.pipelineOps = new PipelineOperations(this);
    this.postOps = new PostOperations(this);
    this.settingsStore = new SettingsStore(this.dataDirectory, this.defaults);
    this.settings = { revision: 0, roots: { ...this.defaults.roots }, limits: { ...this.defaults.limits } };
    this.storage = new StorageService({
      context: async () => ({ roots: this.settings.roots, limits: this.settings.limits, projects: await this.registry.list(), readProject: readProjectDirectory }),
      onMigrated: ({ kind, target }) => this.#migrated(kind, target),
    });
    this.dialog = dialog;
    this.packages = packages;
    this.media = media || new MediaService(path.join(this.dataDirectory, 'media'));
    this.components = new ComponentRegistry(path.join(this.dataDirectory, 'components'));
    this.componentRuntime = new RemotionComponentRuntime(path.join(this.dataDirectory, 'render'), this.components);
    this.renderer = renderer || new FfmpegRenderer(path.join(this.dataDirectory, 'render'), { componentRuntime: this.componentRuntime });
    this.trash = trash;
    this.opener = opener;
    this.activities = activities;
    this.setup = setup || new SetupService({ toolsDirectory: toolsDirectory || path.join(this.dataDirectory, 'tools') });
    this.renderQueue = new RenderQueue(path.join(this.dataDirectory, 'render-jobs.json'), { render: (project, options) => this.#renderWithOwnedCache(project, options) }, { scheduler: this.workScheduler });
    this.queueRequests = 0;
    this.queueShutdown = new QueueShutdown({ ...shutdownOptions, scheduler: this.workScheduler,
      isBusy: () => this.renderQueue.running || this.#activeWorkItems().length > 0, requestBusy: () => this.queueRequests > 0,
      flush: () => Promise.all([this.mediaOps.jobs.flush(), this.renderQueue.flush()]),
    });
  }

  /** Carrega as configurações uma vez e aplica as raízes aos serviços. */
  ready() {
    this.readyPromise ||= this.settingsStore.read().then(async settings => {
      this.#apply(settings); await this.#prepareComponents(); this.google.start(); this.publisher.watch();
      await this.mediaOps.jobs.restore(); await this.renderQueue.restore();
      for (const job of this.renderQueue.jobs) if (job.payload?.options?.output) this.renderOutputReservations.add(job.payload.options.output);
      if (!this.optionalModelsTimer && this.setup.reconcileOptionalModels) {
        const reconcile = () => {
          if (!this.workScheduler.active && !this.workScheduler.pending.length) void this.setup.reconcileOptionalModels().catch(() => {});
        };
        this.optionalModelsTimer = setInterval(reconcile, 60_000);
        this.optionalModelsTimer.unref?.();
        setImmediate(reconcile);
      }
      return this.settings;
    });
    return this.readyPromise;
  }

  /** Registra (ou atualiza, se a fonte mudou) as cenas embutidas do catálogo. */
  async #prepareComponents() {
    const { createHash } = await import('node:crypto');
    for (const { file, use, ...expected } of BUNDLED_COMPONENTS) {
      const source = await readFile(path.join(bundledDirectory, file), 'utf8');
      const current = await this.components.inspect(expected.id).catch(() => null);
      const hash = createHash('sha256').update(source).digest('hex');
      if (!current || current.hash !== hash || JSON.stringify(current.propsSchema) !== JSON.stringify(expected.propsSchema) || current.label !== expected.label) await this.components.register({ ...expected, source, replace: Boolean(current) });
    }
  }

  #apply(settings) {
    this.settings = { revision: settings.revision, roots: settings.roots, limits: settings.limits, voice: settings.voice || { mode: 'manual' } };
    this.settingsRecovered = settings.recoveredFrom || null;
    this.projectsDirectory = settings.roots.projects;
    if (!this.injected.media) this.media = new MediaService(settings.roots.media);
    if (!this.injected.renderer) { this.componentRuntime = new RemotionComponentRuntime(settings.roots.renderCache, this.components); this.renderer = new FfmpegRenderer(settings.roots.renderCache, { componentRuntime: this.componentRuntime }); }
    if (!this.injected.setup && this.setup.toolsDirectory !== settings.roots.tools) this.setup = new SetupService({ toolsDirectory: settings.roots.tools });
    this.setup.voiceMode = this.settings.voice.mode;
    this.setup.voiceSettings = this.settings.voice;
    this.setup.faceModelsDirectory = async () => (await this.faceSwap.config()).modelsDirectory;
    this.setup.beforeModelPublish = item => { if (item.runtime === 'face-model') this.faceSwap.assertIdle(); };
    this.setup.afterModelInstall = item => this.faceSwap.verifyInstalled(item);
    return this.settings;
  }

  // ---- Configurações e armazenamento (F15) ----

  /** Vídeo principal renderizado e thumbnail escolhida, para a publicação. */
  async #publishSource(directory) {
    await this.ready();
    const { project } = await this.registerProject(directory);
    const { renders } = await this.productionOutputs({ path: directory });
    const video = renders.find(item => !item.name.includes('/') && !item.name.includes('\\'));
    const packaging = project.creative?.packaging || {};
    const chosen = project.media.find(item => item.id === (packaging.thumbnailA || packaging.thumbnailMediaId));
    return { project, video: video ? path.join(path.resolve(directory), 'output', video.name) : null, thumbnail: chosen ? await this.resolveMediaPath(chosen) : null };
  }
  /** Só o YouTube entra no registro de publicação do projeto. */
  async #recordPublication(job) {
    if (job.platform !== 'youtube') return;
    const { project } = await this.registerProject(job.directory);
    await this.runProjectAction({ path: job.directory, baseRevision: project.revision, action: { type: 'publication.set', published: true, publishedAt: job.at || localToday(), url: job.url } });
  }
  async publishAccounts() { return this.publisher.accounts(); }
  async publishPlan(input) { await this.ready(); return this.publisher.plan(input); }
  async publishStart(input) { await this.ready(); return this.publisher.start(input); }
  async publishStatus(input) { await this.ready(); return this.publisher.status(input); }
  async publishCancel(input) { await this.ready(); return this.publisher.cancel(input); }
  googleStatus() { return this.google.status(); }
  googleConfigure(input) { return this.google.configure(input); }
  googleConnect(input) { return this.google.connect(input); }
  googleDisconnect() { return this.google.disconnect(); }
  googleInspect(input) { return this.google.inspect(input); }
  googlePrepare(input) { return this.google.prepare(input); }
  googleSync(input) { return this.google.sync(input); }
  googleArchive(input) { return this.google.archive(input); }
  async googleConnector() { return { code: await readFile(new URL('../../assets/google-connector/Code.gs',import.meta.url),'utf8'), manifest: await readFile(new URL('../../assets/google-connector/appsscript.json',import.meta.url),'utf8') }; }

  async getSettings() {
    await this.ready();
    const roots = await Promise.all(ROOT_KINDS.map(async kind => {
      const value = this.settings.roots[kind];
      if (!value) return [kind, { path: null, exists: null }];
      const info = await stat(value).catch(() => null);
      return [kind, { path: value, exists: Boolean(info?.isDirectory()), isDefault: value === this.defaults.roots[kind] }];
    }));
    return { revision: this.settings.revision, roots: Object.fromEntries(roots), limits: this.settings.limits, voice: this.settings.voice, defaults: this.defaults, migratable: MIGRATABLE, recoveredFrom: this.settingsRecovered, registryRecovery: this.registry.lastRecovery };
  }

  async validateFolder({ path: folder }) { return await validateFolder(folder); }

  /**
   * Muda raízes/limites com revisão otimista. Nunca move dados: se a raiz atual
   * de um item migrável tem conteúdo, exige escolher migrar ou começar vazia.
   */
  async updateSettings({ baseRevision, roots = {}, limits = {}, emptyRoots = [], voice }) {
    await this.ready();
    if (baseRevision !== this.settings.revision) throw new LifecycleError('SETTINGS_CONFLICT', `Configurações mudaram em outra janela (revisão ${this.settings.revision}); recarregue`);
    const next = { revision: this.settings.revision + 1, roots: { ...this.settings.roots }, limits: { ...this.settings.limits }, voice: { ...this.settings.voice } };
    if (voice !== undefined) {
      if (!VOICE_MODES.some(mode => mode.id === voice?.mode)) throw new LifecycleError('INVALID_VOICE_MODE', 'Escolha um modo de voz válido');
      if (voice.mode === 'omnivoice' && voice.privateTest !== true) throw new LifecycleError('OMNIVOICE_TEST_ONLY', 'Confirme explicitamente que usará o OmniVoice somente para testes privados não comerciais.');
      if (voice.mode === 'omnivoice' && voice.compute !== undefined && !['auto','cpu'].includes(voice.compute)) throw new LifecycleError('INVALID_VOICE_MODE', 'Escolha Auto ou CPU.');
      if (voice.mode === 'omnivoice' && voice.language !== undefined && !['Portuguese','English'].includes(voice.language)) throw new LifecycleError('INVALID_VOICE_MODE', 'Escolha português ou inglês.');
      if(voice.mode==='omnivoice' && voice.precision!==undefined && !OMNIVOICE_PRECISIONS.includes(voice.precision))throw new LifecycleError('INVALID_VOICE_MODE','Escolha BF16 ou FP32.');
      next.voice = normalizeVoiceSettings(voice);
    }
    for (const [kind, value] of Object.entries(roots)) {
      if (!ROOT_KINDS.includes(kind)) throw new Error(`Raiz desconhecida: ${kind}`);
      if (kind === 'renderOutput' && value === null) { next.roots.renderOutput = null; continue; }
      const checked = await validateFolder(value);
      if (checked.path === this.settings.roots[kind]) continue;
      if (MIGRATABLE.includes(kind)) {
        const used = await sizeOf(this.settings.roots[kind]);
        if (used > 0 && !emptyRoots.includes(kind)) throw new LifecycleError('MIGRATION_DECISION_REQUIRED', `A pasta atual tem ${used} bytes. Migre os dados ou confirme começar com a nova pasta vazia (os dados antigos ficam onde estão).`, { kind, usedBytes: used });
      }
      next.roots[kind] = checked.path;
    }
    for (const [key, value] of Object.entries(limits)) {
      if (!(key in this.defaults.limits)) throw new Error(`Limite desconhecido: ${key}`);
      if (!(value === null || (Number.isInteger(value) && value >= 0))) throw new Error('Limites devem ser bytes inteiros ou vazio');
      next.limits[key] = value;
    }
    this.#apply({ ...(await this.settingsStore.write(next)) });
    return await this.getSettings();
  }

  async #migrated(kind, target) {
    const next = { revision: this.settings.revision + 1, roots: { ...this.settings.roots, [kind]: target }, limits: this.settings.limits, voice: this.settings.voice };
    if (kind === 'tools') await this.setup.relocate?.(target);
    this.#apply(await this.settingsStore.write(next));
  }

  async storageUsage() { await this.ready(); return await this.storage.usage(); }
  async storageOrphans() { await this.ready(); return await this.storage.orphans(); }
  async storagePublishedPreview(input) { await this.ready(); return this.publishedCleanup.preview(input); }
  async storagePublishedCleanup(input) { await this.ready(); return this.publishedCleanup.cleanup(input); }

  async storageCleanup(input) { await this.ready(); if (this.activities.any()) throw new LifecycleError('PROJECT_BUSY', 'Aguarde terminar as operações em andamento antes de limpar'); return await this.storage.cleanup(input); }
  async planMigration(input) { await this.ready(); return await this.storage.planMigration(input); }
  async startMigration(input) {
    await this.ready();
    return await this.storage.startMigration({ ...input, busy: kind => [...(this.activities.any() ? ['operações de projeto'] : []), ...(kind === 'tools' && this.setup.jobs().some(job => ['running', 'queued'].includes(job.state)) ? ['instalações de dependências'] : [])] });
  }
  storageJobs() { return { jobs: this.storage.jobs() }; }
  cancelMigration({ jobId }) { return this.storage.cancel(jobId); }
  async backupRegistry() { return await this.registry.backup(); }
  async listRegistryBackups() { return { backups: await this.registry.listBackups() }; }
  async restoreRegistry({ name }) { return await this.registry.restoreBackup(name); }

  /** Relocaliza um projeto movido: o novo caminho precisa conter o mesmo projeto. */
  async relocateProject({ path: previous, newPath }) {
    if (!newPath) throw new Error('Escolha a pasta onde o projeto está agora');
    const project = await readProjectDirectory(newPath);
    const entry = (await this.registry.list({ withSize: false })).find(item => item.path === path.resolve(previous));
    if (!entry) throw new Error('Projeto não está nos Recentes');
    if (entry.id !== project.id) throw new LifecycleError('PROJECT_MISMATCH', `A pasta escolhida contém “${project.id}”, não “${entry.id}”`);
    await this.registry.relocate(previous, newPath, { id: project.id, title: project.title });
    return await this.registerProject(newPath);
  }

  /** Mídia é endereçada por hash: se o caminho gravado sumiu, procura no cache atual. */
  async resolveMediaPath(item) {
    if (await stat(item.uri).then(() => true, () => false)) return item.uri;
    const candidate = path.join(this.media.root, 'objects', item.sha256.slice(0, 2), `${item.sha256}${path.extname(item.uri)}`);
    return await stat(candidate).then(() => candidate, () => null);
  }

  async health() {
    await this.ready();
    await mkdir(this.projectsDirectory, { recursive: true });
    return { status: 'ready', api: 'contentlab-local-v1', dataDirectory: this.dataDirectory };
  }

  async listProjects({ withSize = true } = {}) { await this.ready(); return await this.registry.list({ discover: true, withSize }); }

  async inspectProject(directory) {
    const project = await readProjectDirectory(directory);
    const history = await this.#history(directory);
    const mediaStatus = await Promise.all(project.media.map(async item => { const resolved = await this.resolveMediaPath(item); return { id: item.id, available: Boolean(resolved), ...(resolved && resolved !== item.uri ? { resolvedPath: resolved } : {}) }; }));
    const productionId = await this.registry.productionIdFor(project, directory).catch(() => null);
    return { project: productionId ? { ...project, productionId } : project, history, mediaStatus, path: path.resolve(directory) };
  }

  async registerProject(directory) {
    const opened = await this.registry.open(directory);
    const details = await this.inspectProject(directory);
    return { ...details, card: opened.card };
  }

  async chooseDirectory(options) { return { path: await this.dialog.chooseDirectory(options) }; }
  async choosePackage(options) { return { path: await this.dialog.choosePackage(options) }; }
  async chooseMedia(options) { const value = await this.dialog.chooseMedia(options); return options?.multiple ? { paths: value ? value.split('\n').filter(Boolean) : [] } : { path: value }; }

  async createProject({ title, type, aspectRatio, mode = 'review', pauseAt = [], narrationBy = null, parentDirectory }) {
    if (!title?.trim()) throw new Error('Informe o título do projeto');
    if (narrationBy) await this.#requireNarrationChoice(narrationBy);
    await this.ready();
    await this.google.reconcileCounter().catch(() => null); // o contador alcança a planilha antes de atribuir o ID; offline não bloqueia
    const id = await this.#availableId(parentDirectory || this.projectsDirectory, slug(title));
    const root = path.resolve(parentDirectory || this.projectsDirectory);
    // ID de produção único (VD_ longo, SH_ Short), atribuído uma vez e imutável; o número nunca é reutilizado.
    const productionId = await this.registry.productionIds.assign({ projectId: id, type });
    const project = {
      schema: 'contentlab-project-v1', id, productionId, title: title.trim(), type, aspectRatio, mode, pauseAt: [...new Set(pauseAt)], narrationBy, revision: 1,
      stages: createWorkflow(), media: [],
      timeline: { schema: 'contentlab-timeline-v1', fps: 30, durationInFrames: 300, aspectRatio, safeArea: { top: .05, right: .05, bottom: aspectRatio === '9:16' ? .15 : .08, left: .05 }, tracks: [
        { id: 'visual_main', kind: 'visual', name: 'Principal', muted: false, locked: false, clips: [] },
        { id: 'audio_main', kind: 'audio', name: 'Áudio', muted: false, locked: false, clips: [] },
        { id: 'captions_main', kind: 'caption', name: 'Legendas', muted: false, locked: false, clips: [] },
      ] },
    };
    await new ProjectStore(root).create(project);
    const result = await this.registerProject(path.join(root, id));
    this.google.schedule();
    return result;
  }

  async inspectPackage({ packagePath, parentDirectory }) {
    if (!packagePath) throw new Error('Nenhum pacote foi escolhido');
    await this.ready();
    const root = path.resolve(parentDirectory || this.projectsDirectory);
    const extension = path.extname(packagePath).toLowerCase();
    if (!['.contentlab', '.zip'].includes(extension)) throw new Error('Use um pacote .contentlab ou .zip');
    const inspection = extension === '.contentlab' ? await this.packages.inspect(packagePath) : await this.packages.inspectZip(packagePath);
    const project = inspection.project;
    if (!idSchema.safeParse(project?.id).success) throw new Error('O pacote contém um ID de projeto inválido');
    const destination = path.join(root, project.id);
    let conflict = false; try { await stat(destination); conflict = true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return { packagePath: path.resolve(packagePath), format: extension.slice(1), project: { id: project.id, title: project.title, revision: project.revision }, archiveSize: inspection.archiveSize, logicalSize: inspection.logicalSize, files: extension === '.contentlab' ? inspection.manifest.entries.length : inspection.archiveEntries, parentDirectory: root, destination, conflict };
  }

  async importPackage({ packagePath, parentDirectory }) {
    const preview = await this.inspectPackage({ packagePath, parentDirectory });
    if (preview.conflict) throw Object.assign(new Error(`Já existe um projeto chamado ${preview.project.id} no destino. Escolha outra pasta; nada foi sobrescrito.`), { code: 'IMPORT_CONFLICT' });
    const stagingRoot = path.join(preview.parentDirectory, `.contentlab-import-${randomUUID()}`);
    const staging = path.join(stagingRoot, preview.project.id);
    try {
      if (preview.format === 'contentlab') await this.packages.restore(packagePath, staging);
      else await this.packages.restoreZip(packagePath, staging);
      const restored = await readProjectDirectory(staging);
      if (restored.id !== preview.project.id) throw new Error('O projeto restaurado não corresponde ao manifesto');
      await rename(staging, preview.destination);
      await rm(stagingRoot, { recursive: true, force: true });
    } catch (error) { await rm(stagingRoot, { recursive: true, force: true }); throw error; }
    return await this.registerProject(preview.destination);
  }

  /**
   * A voz de IA só fica disponível com um perfil de voz gravado em “Minha voz”:
   * a narração do Content Lab é a voz clonada da pessoa, nunca uma voz genérica.
   */
  async #requireNarrationChoice(narrationBy) {
    if (narrationBy !== 'ai') return;
    const profiles = await this.narrationOps.profileList();
    if (!profiles.some(profile => this.narrationOps.profileAvailable(profile))) throw new LifecycleError('VOICE_PROFILE_REQUIRED', 'Grave a sua voz em “Minha voz” antes de escolher a narração por voz de IA');
  }

  async runProjectAction({ path: directory, baseRevision, action, actions }) {
    for (const item of actions || [action]) if (item?.type === 'project.update' && item.narrationBy) await this.#requireNarrationChoice(item.narrationBy);
    const absolute = path.resolve(directory);
    return await this.activities.track(absolute, 'escrita', async () => {
      const project = await readProjectDirectory(absolute);
      if (project.revision !== baseRevision) throw Object.assign(new Error(`Conflito de revisão: esperado ${baseRevision}, atual ${project.revision}`), { code: 'REVISION_CONFLICT', details: { expected: baseRevision, actual: project.revision, compare: { title: project.title, stageStates: project.stages.map(({ id, state, revision }) => ({ id, state, revision })) } } });
      for (const item of actions || [action]) {
        if (item?.type === 'stage.approve' && item.stageId === 'edit' && needsMotionBoard(project)) {
          if ((actions || [action]).length !== 1) throw new LifecycleError('MOTION_BOARD_APPROVAL_REQUIRED', 'Aprove a edição da prancha atual em uma operação separada.');
          await this.productionOps.motionBoard.assertApproved(absolute, project);
        }
        if (item?.type === 'stage.approve' && ['narration', 'edit'].includes(item.stageId) && (project.narrationMediaId || project.media.some(media => media.role === 'narration'))) {
          const { transcription } = await this.narrationOps.state({ path: absolute });
          if (transcription.status !== 'ready') throw new LifecycleError('WORDS_MISSING', 'Conclua a montagem e a transcrição palavra por palavra antes de aprovar a narração ou concluir a edição');
        }
      }
      const store = new ProjectStore(path.dirname(absolute));
      const agent = new AgentService(store);
      const apply = () => agent.run({ schema: 'contentlab-operation-v1', operationId: `op_${randomUUID().replaceAll('-', '')}`, projectId: project.id, baseRevision, dryRun: false, actions: actions || [action] });
      if (process.platform === 'linux' && (actions || [action]).some(item => item?.type === 'publication.set')) {
        let entered = false;
        await withProjectCacheLease(segmentCacheRoot(this.dataDirectory), absolute, project.id, () => {
          entered = true;
          return apply();
        }, { create: false }).catch(error => {
          if (entered || error.code !== 'ENOENT') throw error;
          return apply();
        });
      } else await apply();
      const result = await this.registerProject(absolute);
      this.google.schedule();
      return result;
    });
  }

  // ---- Ciclo de vida do projeto (F13) ----

  async revealProject({ path: directory }) {
    const absolute = path.resolve(directory);
    await readProjectDirectory(absolute);
    await this.opener.reveal(absolute);
    return { revealed: absolute };
  }

  /** Tira o projeto dos Recentes sem tocar na pasta. */
  async forgetProject({ path: directory }) {
    const result = await this.registry.remove(directory);
    return { ...result, path: path.resolve(directory) };
  }

  /** Muda somente o título; ID e pasta são preservados. */
  async renameProject({ path: directory, baseRevision, title }) {
    if (!title?.trim()) throw new Error('Informe o novo título');
    return await this.runProjectAction({ path: directory, baseRevision, action: { type: 'project.update', title: title.trim() } });
  }

  /** Muda ID e pasta numa operação separada, atômica e validada. */
  async changeProjectId({ path: directory, baseRevision, id }) {
    const absolute = path.resolve(directory);
    if (!idSchema.safeParse(id).success) throw new LifecycleError('INVALID_ID', 'ID inválido: use de 3 a 64 caracteres minúsculos, números, _ ou -, começando por letra');
    this.activities.assertIdle(absolute, 'mudar o ID');
    const project = await readProjectDirectory(absolute);
    const parent = path.dirname(absolute);
    const target = path.join(parent, id);
    await this.activities.track(absolute, 'mudança de ID', async () => {
      await this.registry.productionIdFor(project, absolute).catch(() => null); // garante o ID de produção antes de a pasta mudar
      const next = await new ProjectStore(parent).changeId(project.id, baseRevision, id);
      await this.registry.productionIds.rekey(project.id, next.id).catch(() => null);
      await this.registry.relocate(absolute, target, { id: next.id, title: next.title });
    });
    return await this.registerProject(target);
  }

  /** Nova pasta, novo ID e revisão 1; mídia continua referenciada pelo hash. */
  async duplicateProject({ path: directory, title }) {
    const absolute = path.resolve(directory);
    const source = await readProjectDirectory(absolute);
    const parent = path.dirname(absolute);
    const nextTitle = title?.trim() || `${source.title} (cópia)`;
    const id = await this.#availableId(parent, slug(nextTitle));
    const { productionId: _original, ...rest } = structuredClone(source);
    const copy = { ...rest, id, title: nextTitle, revision: 1 }; // a cópia é outra produção: ganha ID próprio ao registrar
    await new ProjectStore(parent).create(copy, { duplicatedFrom: { id: source.id, path: absolute, revision: source.revision } });
    return await this.registerProject(path.join(parent, id));
  }

  async exportProject({ path: directory, outputDirectory, format = 'contentlab', includeRenders = false, includeCache = false }) {
    const absolute = path.resolve(directory);
    if (!outputDirectory) throw new Error('Escolha a pasta de destino da exportação');
    if (!['contentlab', 'zip'].includes(format)) throw new Error('Formato de exportação inválido');
    const project = await readProjectDirectory(absolute);
    const target = path.resolve(outputDirectory);
    if (target === absolute || target.startsWith(`${absolute}${path.sep}`)) throw new Error('Escolha um destino fora da pasta do projeto');
    const extension = format === 'zip' ? 'zip' : 'contentlab';
    const output = await availableFile(path.join(target, `${project.id}-r${project.revision}.${extension}`));
    const include = relative => relative !== LOCK_FILE && (includeRenders || !(relative === 'output' || relative.startsWith('output/'))) && (includeCache || !['cache/', 'narration/previews/', 'narration/staging/'].some(prefix => relative.startsWith(prefix)));
    return await this.activities.track(absolute, 'exportação', async () => {
      const result = format === 'zip' ? await this.packages.exportZip(absolute, output, { include }) : await this.packages.exportContentLab(absolute, output, { include });
      return { path: result.path, size: result.size, files: result.files, format };
    });
  }

  listActivities({ path: directory }) { return { activities: this.activities.list(directory) }; }
  cancelActivities({ path: directory }) { return this.activities.cancel(directory); }

  /**
   * Exclusão segura: confirmação pelo ID exato, bloqueio com operação ativa,
   * lixeira recuperável por padrão e permanente só com backup ou dupla confirmação.
   */
  async deleteProject({ path: directory, confirmation, mode = 'trash', backupPath = null, permanentConfirmation = null }) {
    const absolute = path.resolve(directory);
    if ((await lstat(absolute)).isSymbolicLink()) throw new Error('Por segurança, links simbólicos não são excluídos; remova-o dos Recentes');
    const project = await readProjectDirectory(absolute);
    if ([path.resolve('/'), os.homedir(), this.dataDirectory, this.projectsDirectory].includes(absolute)) throw new Error('Caminho protegido não pode ser excluído');
    if (confirmation !== project.id) throw new LifecycleError('CONFIRMATION_REQUIRED', `Digite exatamente “${project.id}” para confirmar`);
    this.activities.assertIdle(absolute, 'excluir o projeto');
    const summary = { id: project.id, title: project.title, path: absolute };
    if (mode === 'trash') {
      // A trava confirma que nenhum outro processo (CLI/MCP) está gravando; é
      // removida antes de mover para a lixeira para não voltar junto na restauração.
      await this.activities.track(absolute, 'exclusão', () => withProjectLock(absolute, 'exclusão', async () => { await rm(path.join(absolute, LOCK_FILE), { force: true }); await this.trash.trash(absolute); }));
      await this.registry.remove(absolute);
      return { ...summary, deleted: true, method: 'trash', restorable: true };
    }
    if (mode !== 'permanent') throw new Error('Modo de exclusão inválido');
    if (permanentConfirmation !== `EXCLUIR ${project.id}`) throw new LifecycleError('PERMANENT_CONFIRMATION_REQUIRED', `Para excluir sem lixeira, digite “EXCLUIR ${project.id}”`);
    if (backupPath) {
      const backup = path.resolve(backupPath);
      if (backup.startsWith(`${absolute}${path.sep}`)) throw new Error('O backup não pode ficar dentro da pasta que será excluída');
      if (backup.endsWith('.contentlab')) await this.packages.inspect(backup); else await this.packages.inspectZip(backup);
    }
    await this.activities.track(absolute, 'exclusão', () => withProjectLock(absolute, 'exclusão', () => rm(absolute, { recursive: true })));
    await this.registry.remove(absolute);
    return { ...summary, deleted: true, method: 'permanent', restorable: Boolean(backupPath), backupPath: backupPath ? path.resolve(backupPath) : null };
  }

  /** Restaura da lixeira para o local original e valida o projeto. */
  async restoreProject({ path: directory }) {
    const absolute = path.resolve(directory);
    await this.trash.restore(absolute);
    return await this.registerProject(absolute);
  }

  async importMedia({ path: directory, baseRevision, source, rights = 'pending' }) {
    if (!source) throw new Error('Nenhum arquivo foi escolhido');
    await this.requireFeature('media.import');
    const project = await readProjectDirectory(directory);
    if (project.revision !== baseRevision) throw new Error(`Conflito de revisão: esperado ${baseRevision}, atual ${project.revision}`);
    const imported = await this.activities.track(directory, 'importação de mídia', () => this.media.importFile(source));
    const result = await this.mediaOps.attach(directory, imported, { rights, source: { type: 'file', value: path.resolve(source) } });
    return { ...(await this.registerProject(directory)), importResult: result };
  }

  // ---- Mídia completa (F16) ----
  importMediaFiles(input) { return this.mediaOps.importFiles(input); }
  importMediaUrl(input) { return this.mediaOps.importUrl(input); }
  importMediaUpload(input) { return this.mediaOps.importUpload(input); }
  /** Pacote de personagem (poses PNG + catalogo.json) para o projeto; o mesmo para interface, CLI e MCP. */
  characterImport(input) { return this.mediaOps.importCharacter(input); }
  mediaUsage(input) { return this.mediaOps.usage(input); }
  removeMedia(input) { return this.mediaOps.remove(input); }
  createMediaCut(input) { return this.mediaOps.createCut(input); }
  removeMediaCut(input) { return this.mediaOps.removeCut(input); }
  mediaFile(input) { return this.mediaOps.file(input); }
  analyzeVideo(input) { return analyzeVideo(this, input); }
  transcribeMedia(input) { return this.mediaOps.transcribe(input); }
  mediaTranscript(input) { return this.mediaOps.transcript(input); }
  saveMediaTranscript(input) { return this.mediaOps.saveTranscript(input); }
  searchTranscripts(input) { return this.mediaOps.search(input); }
  listJobs(input) { return this.mediaOps.listJobs(input); }
  cancelJob(input) { return this.mediaOps.cancelJob(input); }

  editState(input) { return this.editOps.state(input); }
  editTimeline(input) { return this.editOps.edit(input); }
  editUndo(input) { return this.editOps.undo(input); }
  editRedo(input) { return this.editOps.redo(input); }
  editAddMedia(input) { return this.editOps.addMediaClip(input); }
  editCaptions(input) { return this.editOps.captions(input); }
  editComponents(input) { return this.editOps.components(input); }
  editRegisterScene(input) { return this.customScenes.register(input); }
  editRenderScene(input) { return this.customScenes.render(input); }
  editAddComponent(input) { return this.editOps.addComponent(input); }
  editAspect(input) { return this.editOps.setAspectRatio(input); }
  editFrame(input) { return this.editOps.frame(input); }
  editClip(input) { return this.editOps.clip(input); }
  editPreviewFile(input) { return this.editOps.previewFile(input); }
  narrationState(input) { return this.narrationOps.state(input); }
  narrationImport(input) { return this.narrationOps.importFiles(input); }
  narrationUpload(input) { return this.narrationOps.upload(input); }
  narrationUpdateTake(input) { return this.narrationOps.updateTake(input); }
  narrationReorder(input) { return this.narrationOps.reorder(input); }
  narrationDeleteTake(input) { return this.narrationOps.deleteTake(input); }
  narrationPreview(input) { return this.narrationOps.preview(input); }
  narrationAssemble(input) { return this.narrationOps.assemble(input); }
  narrationFile(input) { return this.narrationOps.file(input); }
  narrationReveal(input) { return this.narrationOps.reveal(input); }
  voiceNoiseProfiles(){return this.narrationOps.noiseProfiles();}
  voiceNoiseUpload(input){return this.narrationOps.noiseUpload(input);}
  voiceNoiseFile(input){return this.narrationOps.noiseFile(input);}
  voiceNoiseClear(input){return this.narrationOps.noiseClear(input);}
  voiceStudio() { return this.narrationOps.voiceStudio(); }
  voiceSampleUpload(input) { return this.narrationOps.uploadSample(input); }
  voiceSampleDiscard(input) { return this.narrationOps.discardSample(input); }
  voiceProfileCheck(input) { return this.narrationOps.generateCheckSample(input); }
  voicePreviewRecordedClip(input) { return this.narrationOps.previewRecordedClip(input); }
  voiceRecordClip(input) { return this.narrationOps.recordClip(input); }
  voiceGenerateClip(input) { return this.narrationOps.generateClip(input); }
  voiceAdoptClip(input) { return this.narrationOps.adoptClip(input); }
  voiceClipFile(input) { return this.narrationOps.clipFile(input); }
  voiceUseClip(input) { return this.narrationOps.useClip(input); }
  voiceDeleteClip(input) { return this.narrationOps.deleteClip(input); }
  voiceProfileCreate(input) { return this.narrationOps.createProfile(input); }
  voiceProfileReport(input) { return this.narrationOps.profileReport(input); }
  voiceProfileDelete(input) { return this.narrationOps.deleteProfile(input); }
  voiceGenerate(input) { return this.narrationOps.generate(input); }
  async voiceProfiles() {
    await this.ready();
    const state = await this.narrationOps.voiceStudio();
    return { profiles: state.profiles.map(profile => ({ id: profile.id, name: profile.name, kind:profile.kind || 'clone', holder: profile.consent?.holder, sampleSeconds: profile.durationSeconds, available:profile.available !== false })), voice: this.settings.voice };
  }
  productionSlides(input) { return this.productionOps.slides(input); }
  productionThumbnails(input) { return this.productionOps.thumbnails(input); }
  postList() { return this.postOps.list(); }
  postGet(input) { return this.postOps.get(input); }
  postCreate(input) { return this.postOps.create(input); }
  postSave(input) { return this.postOps.save(input); }
  postDelete(input) { return this.postOps.remove(input); }
  postReveal(input) { return this.postOps.reveal(input); }
  postFile(input) { return this.postOps.file(input); }
  postMediaImport(input) { return this.postOps.importMedia(input); }
  postMediaRemove(input) { return this.postOps.removeMedia(input); }
  postUpload(input) { return this.postOps.upload(input); }
  postGenerate({ id, postId, ...rest }) { return this.postOps.generateOrCreate({ postId: postId || id, ...rest }); }
  productionAssemble(input) { return this.productionOps.assemble(input); }
  productionSummary(input) { return this.productionOps.summary(input); }
  productionWait(input) { return this.productionOps.waitForDecision(input); }
  productionLive(input) { return this.productionOps.live(input); }
  productionPipeline(input) { return this.pipelineOps.start(input); }
  productionDeliverable(input) { return this.productionOps.deliverable(input); }
  productionAudio(input) { return this.productionOps.audioLibrary(input); }
  productionScenes(input) { return this.productionOps.sceneSuggestions(input); }
  productionChapters(input) { return this.productionOps.chapters(input); }
  productionNarrationTranscript(input) { return this.productionOps.narrationTranscript(input); }
  productionTranscribeNarration(input) { return this.productionOps.transcribeNarration(input); }
  productionMotionKit() { return this.productionOps.motionKit(); }
  brandDocs() { return (this.brand ||= new BrandDocs()).docs(); }
  brandFile(input) { return (this.brand ||= new BrandDocs()).file(input); }
  productionMotionPlan(input) { return this.productionOps.motionPlan(input); }
  productionLayerEdit(input) { return this.productionOps.motionLayerEdit(input); }
  productionMotionAuto(input) { return this.productionOps.motionPlanAuto(input); }
  productionMotionSet(input) { return this.productionOps.motionPlanSet(input); }
  productionMotionPreview(input) { return this.productionOps.motionPreview(input); }
  productionMotionPreviewGet(input) { return this.productionOps.motionPreviewGet(input); }
  productionMotionPreviewApprove(input) { return this.productionOps.motionPreviewApprove(input); }
  productionScenePreview(input) { return this.productionOps.scenePreview(input); }
  productionOutputs(input) { return this.productionOps.outputs(input); }
  productionSecondaryAudio(input) { return this.productionOps.secondaryAudio(input); }
  productionOutputFile(input) { return this.productionOps.outputFile(input); }
  productionRevealOutput(input) { return this.productionOps.revealOutput(input); }
  voicePlan() { return this.narrationOps.voicePlan(); }
  voiceConnect(input) { return this.narrationOps.connect(input); }
  /** Programas abertos que mais usam RAM, para liberar memória antes da voz clonada. */
  async systemApps() { return this.apps.list(); }
  /** Fecha um programa do usuário (pede confirmação na interface). */
  async systemCloseApp(input) { return this.apps.close(input); }

  /** Capacidades para as telas de etapa, derivadas do mesmo catálogo do setup. */
  async diagnostics() {
    await this.ready();
    const status = await this.setup.status();
    return { capabilities: status.items.filter(item => item.id !== 'node').map(item => ({ id: item.id, label: item.label, ready: item.ready, required: item.required, ...(item.ready ? { version: item.detected } : { solution: item.installable ? 'Instale em Dependências.' : item.systemCommand ? `Instale com: ${item.systemCommand}` : item.manualSteps || item.reason || 'Indisponível.' }) })) };
  }

  /**
   * Sobre e diagnóstico: versões, sistema e pastas. O relatório troca a pasta
   * pessoal por "~" e não inclui títulos, caminhos de projetos, roteiros nem perfis de voz.
   */
  async about() {
    await this.ready();
    const status = await this.setup.status();
    const home = os.homedir();
    const redact = value => (typeof value === 'string' && home && (value === home || value.startsWith(home + path.sep)) ? `~${value.slice(home.length)}` : value);
    const projects = await this.registry.list().catch(() => []);
    return {
      app: { name: 'Content Lab', version: pkg.version },
      system: { platform: process.platform, arch: process.arch, release: os.release(), node: process.version, cpus: os.cpus().length, memoryGb: +(os.totalmem() / 1024 ** 3).toFixed(1) },
      nativeDialog: this.dialog.support ? this.dialog.support() : { available: process.platform === 'linux', tool: 'zenity' },
      paths: { data: redact(this.dataDirectory), ...Object.fromEntries(Object.entries(this.settings.roots).map(([key, value]) => [key, redact(value) ?? null])) },
      dependencies: status.items.map(item => ({ id: item.id, ready: item.ready, required: item.required, version: item.ready ? String(item.detected ?? '') : null })),
      projects: { known: projects.length },
      generatedAt: new Date().toISOString(),
    };
  }

  #updater() { if (!this.updater) throw new LifecycleError('NOT_INSTALLED', 'Atualização só existe no app instalado; no modo desenvolvimento use git pull'); return this.updater; }
  async updateStatus() { return this.updater ? this.updater.status() : { installed: false, reason: 'Modo desenvolvimento: atualize com git pull.' }; }
  async updateCheck() { const { manifest, ...result } = await this.#updater().check(); return result; }
  async updateApply() { return this.#updater().apply(); }
  async updateRollback() { return this.#updater().rollback(); }
  async updateConfigure(input) { return this.#updater().configure(input || {}); }

  /** Trabalho em andamento que seria interrompido ao desligar. */
  async activeWork() {
    await this.ready();
    return { work: this.#activeWorkItems() };
  }

  #activeWorkItems() {
    const running = state => ['running', 'queued', 'paused', 'downloading'].includes(state);
    const items = [
      ...(this.google.running ? [{ kind: 'google', label: 'sincronização Google em andamento' }] : []),
      ...this.publisher.busy(),
      ...this.mediaOps.jobs.list().filter(job => running(job.state)).map(job => ({ kind: job.kind, label: job.label })),
      ...this.renderQueue.list().filter(job => ['running', 'queued'].includes(job.state)).map(job => ({ kind: 'render', label: `Render ${job.projectId}`, resumes: true })),
      ...this.setup.jobs().filter(job => running(job.state)).map(job => ({ kind: 'setup', label: job.label || job.id })),
      ...this.storage.jobs().filter(job => running(job.state)).map(job => ({ kind: 'storage', label: job.phase || 'Migração de pasta' })),
      ...this.activities.all().map(item => ({ kind: item.kind, label: item.kind })),
    ];
    const seen = new Set();
    return items.filter(item => { const key = `${item.kind}:${item.label}`; if (seen.has(key)) return false; seen.add(key); return true; });
  }

  /** Cancela o que está rodando para que os processos filhos (FFmpeg, voz, downloads) terminem junto. */
  async prepareShutdown() {
    this.queueShutdown.dispose();
    clearInterval(this.optionalModelsTimer);
    this.google.close();
    await this.publisher.close();
    for (const job of this.mediaOps.jobs.list()) if (['queued', 'running'].includes(job.state)) { try { this.mediaOps.jobs.cancel(job.id); } catch { /* já terminou */ } }
    for (const job of this.setup.jobs()) if (['running', 'downloading'].includes(job.state)) { try { this.setup.cancel(job.id); } catch { /* já terminou */ } }
    for (const job of this.storage.jobs()) if (job.state === 'running') { try { this.storage.cancel(job.id); } catch { /* já terminou */ } }
    this.activities.cancelAll();
    await this.renderQueue.suspend();
  }

  /** Recusa a operação quando faltam dependências, indicando quais instalar. */
  async requireFeature(featureId) {
    await this.ready();
    const missing = featureBlock(featureId, (await this.setup.status()).items);
    if (missing.length) throw new LifecycleError('DEPENDENCY_MISSING', `Para ${FEATURES[featureId].label.toLowerCase()}, instale: ${missing.map(item => item.label).join(', ')}`, { feature: featureId, missing: missing.map(item => item.id) });
  }

  async setupStatus() { await this.ready(); return this.setup.status(); }
  async setupAutomatic(input) { await this.ready(); const result = await this.setup.configureOptionalModels(input); if (!this.workScheduler.active && !this.workScheduler.pending.length) await this.setup.reconcileOptionalModels(); return result; }
  async setupInstall(input) { await this.ready(); return this.setup.install(input); }
  setupJobs() { return { jobs: this.setup.jobs() }; }
  setupPause({ jobId }) { return this.setup.pause(jobId); }
  setupResume({ jobId }) { return this.setup.resume(jobId); }
  setupCancel({ jobId }) { return this.setup.cancel(jobId); }
  async setupOnboarding({ choice }) { return { onboarding: await this.setup.setOnboarding(choice) }; }

  async #renderWithOwnedCache(project, { projectPath, reviewBoardFingerprint, ...options }) {
    if (needsMotionBoard(project)) {
      const board = await this.productionOps.motionBoard.assertApproved(projectPath, await readProjectDirectory(projectPath));
      if (!reviewBoardFingerprint || !board?.current || !board.approved || board.visualFingerprint !== reviewBoardFingerprint)
        throw new LifecycleError('MOTION_BOARD_APPROVAL_REQUIRED', 'A prancha mudou depois do envio à fila. Aprove a edição atual e envie novamente.');
    }
    const root = segmentCacheRoot(this.dataDirectory);
    const output = path.resolve(options.output);
    if (output === root || output.startsWith(root + path.sep)) throw new Error('Escolha uma pasta de entrega fora do cache');
    const cacheOwner = projectPath ? { root, directory: projectPath } : null;
    return this.renderer.render(project, { ...options, cacheOwner });
  }

  async renderProject({ path: directory, outputDirectory }) {
    await this.requireFeature('render');
    await this.ready();
    const stored = await readProjectDirectory(directory);
    const approvedBoard = await this.productionOps.motionBoard.assertApproved(directory, stored);
    const project = { ...stored, media: await Promise.all(stored.media.map(async item => ({ ...item, uri: (await this.resolveMediaPath(item)) || item.uri }))) };
    // Modo composição: narração, tempos das palavras e trilha vão junto no pedido (o render roda fora do projeto).
    if (project.motion?.beats?.length) project.motionInputs = await this.productionOps.motionInputs(directory, project);
    const targetDirectory = outputDirectory ? path.resolve(outputDirectory) : this.settings.roots.renderOutput || path.join(path.resolve(directory), 'output');
    await mkdir(targetDirectory, { recursive: true });
    const output = path.join(targetDirectory, `${project.id}-r${project.revision}.mp4`);
    return await this.activities.track(directory, 'render', signal => this.workScheduler.run({ id: `direct_${randomUUID()}`, signal, run: () => this.#renderWithOwnedCache(project, { output, signal, projectPath: directory, reviewBoardFingerprint: approvedBoard?.visualFingerprint }) }), { cancellable: true });
  }

  async renderPresets({ path: directory }) {
    const project = await readProjectDirectory(directory); const ratio = project.aspectRatio;
    const dimensions = ratio === '16:9' ? [[1920, 1080], [1280, 720]] : ratio === '9:16' ? [[1080, 1920], [720, 1280]] : ratio === '1:1' ? [[1080, 1080], [720, 720]] : [[1080, 1350], [720, 900]];
    return { aspectRatio: ratio, presets: [{ id: 'full-hd', label: 'Qualidade alta', width: dimensions[0][0], height: dimensions[0][1], scale: 1 }, { id: 'hd', label: 'Arquivo menor', width: dimensions[1][0], height: dimensions[1][1], scale: 2 / 3 }] };
  }

  async enqueueRender({ path: directory, outputDirectory, presetId = 'full-hd', aspectRatio }) {
    if (this.mediaOps.jobs.hasPipeline(directory) && !this.workScheduler.ownsChildSlot()) throw new LifecycleError('PROJECT_BUSY', 'Uma produção encadeada está reservando este projeto.');
    await this.requireFeature('render'); await this.ready();
    const stored = await readProjectDirectory(directory); const approvedBoard = await this.productionOps.motionBoard.assertApproved(directory, stored); const presets = await this.renderPresets({ path: directory });
    if (aspectRatio && aspectRatio !== stored.aspectRatio) throw new LifecycleError('INVALID_RENDER_PRESET', `O projeto está em ${stored.aspectRatio}; altere a proporção na timeline antes de renderizar em ${aspectRatio}`);
    const preset = presets.presets.find(item => item.id === presetId); if (!preset) throw new LifecycleError('INVALID_RENDER_PRESET', 'Preset de render inválido');
    const project = { ...stored, media: await Promise.all(stored.media.map(async item => ({ ...item, uri: (await this.resolveMediaPath(item)) || item.uri }))) };
    // Modo composição: narração, tempos das palavras e trilha vão junto no pedido (o render roda fora do projeto).
    if (project.motion?.beats?.length) project.motionInputs = await this.productionOps.motionInputs(directory, project);
    const targetDirectory = outputDirectory ? path.resolve(outputDirectory) : this.settings.roots.renderOutput || path.join(path.resolve(directory), 'output'); await mkdir(targetDirectory, { recursive: true });
    const output = await availableFile(path.join(targetDirectory, `${project.id}-r${project.revision}-${preset.id}.mp4`), this.renderOutputReservations);
    return await this.renderQueue.enqueue(project, { output, scale: preset.scale, reviewBoardFingerprint: approvedBoard?.visualFingerprint }, { projectPath: directory, presetId });
  }

  faceSwapSelect(input) { return this.faceSwap.select(input); }
  faceSwapMedia(input) { return this.faceSwap.mediaFile(input); }
  faceSwapInstall(input) { return this.faceSwap.install(input); }
  faceSwapStatus() { return this.faceSwap.status(); }
  faceSwapConfigure(input) { return this.faceSwap.configure(input); }
  faceSwapStart(input) { return this.faceSwap.start(input); }
  faceSwapReveal(input) { return this.faceSwap.reveal(input); }

  async processingQueue() {
    await this.ready();
    const projects = await this.registry.list({ withSize: false });
    const titles = new Map(projects.map(project => [project.path, project.title]));
    const jobs = [...this.renderQueue.list(), ...this.mediaOps.jobs.list()].map(job => ({ ...job, label: job.label || `Render · ${titles.get(job.projectPath) || job.projectId}`, projectTitle: job.kind === 'face.swap' ? 'Troca de rosto' : titles.get(job.projectPath) || job.projectId || 'Minha voz', output: job.output || (job.kind === 'face.swap' ? job.result?.output : null), queuePosition: this.workScheduler.position(job.id) }));
    const rank = job => job.state === 'running' ? 0 : job.state === 'queued' ? 1 : 2;
    jobs.sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? (a.queuePosition ?? Infinity) - (b.queuePosition ?? Infinity) : (b.createdAt || b.startedAt || '').localeCompare(a.createdAt || a.startedAt || '')));
    return { jobs, concurrency: 1, shutdown: this.queueShutdown.status() };
  }

  async setQueueShutdown({ enabled } = {}) { await this.ready(); return this.queueShutdown.setEnabled(enabled); }

  // Requisições assíncronas podem começar um trabalho antes de entrar no scheduler.
  beginQueueRequest() { this.queueRequests += 1; return () => { this.queueRequests -= 1; }; }

  async cancelProcessingJob({ jobId }) { await this.ready(); return jobId.startsWith('render_') ? this.renderQueue.cancel(jobId) : this.mediaOps.jobs.cancel(jobId); }

  async cancelProcessingQueue() {
    await this.ready(); this.workScheduler.pause();
    try {
      const jobs = [...this.renderQueue.list(), ...this.mediaOps.jobs.list()].filter(job => ['queued', 'running'].includes(job.state));
      // Cancel queued tickets before releasing the active slot.
      jobs.sort((a, b) => (a.state === 'running') - (b.state === 'running'));
      for (const job of jobs) await this.cancelProcessingJob({ jobId: job.id });
      return { cancelled: jobs.length };
    } finally { this.workScheduler.resume(); }
  }

  async clearProcessingHistory() {
    await this.ready();
    const removed = await this.renderQueue.clearHistory() + this.mediaOps.jobs.clearHistory();
    await this.mediaOps.jobs.flush(); return { removed };
  }

  async listRenderJobs({ path: directory }) { await this.ready(); return { jobs: this.renderQueue.list({ projectPath: directory }), current: directory ? this.renderQueue.latest(directory) : null, latestCompleted: directory ? this.renderQueue.latestCompleted(directory) : null }; }
  async cancelRenderJob({ jobId }) { return await this.renderQueue.cancel(jobId); }
  async retryRenderJob({ jobId }) { return await this.renderQueue.retry(jobId); }
  async renderJobLog({ jobId }) { return this.renderQueue.get(jobId); }
  async revealRenderJob({ jobId }) {
    const job = this.renderQueue.get(jobId);
    if (!job.output) throw new Error('Este job ainda não tem arquivo de saída');
    await this.opener.reveal(path.dirname(job.output), { file: job.output });
    return { revealed: job.output };
  }

  async #availableId(root, preferred) {
    const { stat } = await import('node:fs/promises');
    for (let index = 0; index < 1000; index += 1) {
      const candidate = index ? `${preferred}_${index + 1}` : preferred;
      try { await stat(path.join(path.resolve(root), candidate)); }
      catch (error) { if (error.code === 'ENOENT') return candidate; throw error; }
    }
    throw new Error('Não foi possível gerar um ID disponível');
  }

  async #history(directory) {
    const { readFile } = await import('node:fs/promises');
    try {
      const contents = await readFile(path.join(path.resolve(directory), 'history.ndjson'), 'utf8');
      return contents.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)).reverse();
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
}

async function availableFile(preferred, reserved = new Set()) {
  const extension = path.extname(preferred);
  const base = preferred.slice(0, -extension.length);
  for (let index = 0; index < 1000; index += 1) {
    const candidate = index ? `${base}-${index + 1}${extension}` : preferred;
    if (reserved.has(candidate)) continue;
    try { await lstat(candidate); } catch (error) { if (error.code !== 'ENOENT') throw error; if (reserved.has(candidate)) continue; reserved.add(candidate); return candidate; }
  }
  throw new Error('Não foi possível gerar um nome de arquivo disponível');
}

function slug(value) {
  const normalized = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 58);
  const safe = /^[a-z]/.test(normalized) ? normalized : `projeto_${normalized}`;
  return safe.length >= 3 ? safe : `projeto_${Date.now().toString(36)}`;
}
