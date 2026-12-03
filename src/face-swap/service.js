import { access, link, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { absolute, FaceSwapEngine, faceProfile, fail, localFile } from './adapter.js';
import { DEFAULT_FACE_PROFILE, FACE_PROFILES, faceModelId } from './models.js';

export async function downloadsDirectory({ home = os.homedir(), env = process.env, platform = process.platform } = {}) {
  if (platform === 'linux') {
    const content = await readFile(path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'user-dirs.dirs'), 'utf8').catch(() => '');
    const value = content.match(/^XDG_DOWNLOAD_DIR="([^"\n]+)"/m)?.[1];
    if (value) { const expanded = value.replace(/^\$HOME(?=\/|$)/, home); if (path.isAbsolute(expanded) && !expanded.includes('$')) return expanded; }
  }
  return path.join(home, 'Downloads');
}

export class FaceSwapService {
  constructor(application, { adapter = new FaceSwapEngine(), downloads = downloadsDirectory } = {}) {
    this.app = application; this.adapter = adapter; this.downloads = downloads;
    this.directory = path.join(application.dataDirectory, 'face-swap');
    this.selections = new Map();
    this.file = path.join(this.directory, 'settings.json'); this.reservations = new Set(); this.saving = Promise.resolve();
  }
  async config() {
    let saved = {};
    try { saved = JSON.parse(await readFile(this.file, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    // Migration: old installation paths are deliberately ignored, never executed.
    const tools = this.app.setup.toolsDirectory;
    const currentProfile = 'hyperswap-research-v1';
    const selectedModels = saved.modelsDirectory && (saved.profile === currentProfile || await stat(path.join(saved.modelsDirectory, 'hyperswap_1a_256.onnx')).then(() => true, () => false)) ? saved.modelsDirectory : path.join(tools, 'models/face-swap-neural');
    const modelId = FACE_PROFILES.some(item => item.id === saved.modelId) ? saved.modelId : DEFAULT_FACE_PROFILE;
    return { profile: currentProfile, modelId, python: saved.python || path.join(tools, 'venvs/face-swap/bin/python'), modelsDirectory: selectedModels, outputDirectory: saved.outputDirectory || await this.downloads() };
  }
  async missingModels(profile, config) {
    const missing = [];
    for (const model of profile.models) if (!(await stat(path.join(config.modelsDirectory, model.file)).then(info => info.isFile(), () => false))) missing.push(model.file);
    return missing;
  }
  async install({ modelId }) {
    await this.app.ready();
    const profile = faceProfile(modelId);
    const ids = profile.models.map(model => faceModelId(model.file));
    return this.app.setup.install({ ids, consent: ids });
  }
  assertIdle() {
    if (this.app.workScheduler.active || this.app.workScheduler.pending.length) throw fail('MODELS_IN_USE', 'Há trabalhos em execução ou na fila. Tente novamente quando terminarem; os modelos atuais foram preservados.');
  }
  async verifyInstalled(item) {
    this.assertIdle();
    const config = await this.config();
    // Only complete profiles can run inference; missing prerequisites stay visible.
    for (const profile of FACE_PROFILES.filter(profile => !item || profile.models.some(model => faceModelId(model.file) === item.id))) if (!(await this.missingModels(profile, config)).length) await this.adapter.check({ ...config, modelId: profile.id });
  }
  async status() {
    await this.app.ready();
    const config = await this.config();
    const profiles = [];
    let version = null;
    for (const { id, name, level, description } of FACE_PROFILES) {
      try {
        const runtime = await this.adapter.check({ ...config, modelId: id });
        if (id === config.modelId) version = runtime.version;
        profiles.push({ id, name, level, description, available: true });
      } catch (error) {
        profiles.push({ id, name, level, description, available: false, issue: error.message, missingModels: await this.missingModels(faceProfile(id), config), installable: true });
      }
    }
    const selected = profiles.find(item => item.id === config.modelId);
    return { ...config, installJobs: this.app.setup.jobs().filter(job => job.itemId.startsWith('face-')), requirements: ['Python com NumPy, OpenCV e ONNX Runtime (src/face-swap/requirements.txt)', 'FFmpeg e FFprobe', 'bubblewrap (Linux)'], ready: selected.available, version, issue: selected.issue || '', profiles };
  }
  async configure(input) {
    await this.app.ready();
    const operation = async () => {
      const next = { ...(await this.config()) };
      if (input.python !== undefined) { await access(absolute(input.python), constants.X_OK); next.python = input.python; }
      if (input.modelsDirectory !== undefined && this.app.setup.jobs().some(job => job.itemId.startsWith('face-') && job.state === 'running')) throw fail('MODELS_INSTALLING', 'Aguarde a instalação antes de alterar a pasta de modelos.');
      if (input.modelsDirectory !== undefined) { const directory = await realpath(absolute(input.modelsDirectory)); if (!(await stat(directory)).isDirectory()) throw fail('MODELS_MISSING', 'Escolha uma pasta de modelos.'); await access(directory, constants.R_OK | constants.X_OK); next.modelsDirectory = directory; }
      if (input.outputDirectory !== undefined) next.outputDirectory = await this.destination(input.outputDirectory);
      if (input.modelId !== undefined) {
        next.modelId = faceProfile(input.modelId).id;
        await this.adapter.check(next);
      }
      await mkdir(this.directory, { recursive: true }); const temporary = `${this.file}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(next), { mode: 0o600 }); await rename(temporary, this.file); return this.status();
    };
    const pending = this.saving.then(operation); this.saving = pending.catch(() => {}); return pending;
  }
  async destination(value) {
    const resolved = await realpath(absolute(value));
    if (!(await stat(resolved)).isDirectory()) throw fail('INVALID_OUTPUT', 'Escolha uma pasta de saída existente.');
    await access(resolved, constants.W_OK | constants.X_OK); return resolved;
  }
  async start({ sourceId, targetId, outputDirectory, filename, modelId }) {
    await this.app.ready();
    if (this.app.setup.jobs().some(job => job.itemId.startsWith('face-') && job.state === 'running')) throw fail('MODELS_INSTALLING', 'Aguarde a instalação e a verificação dos modelos.');
    const saved = await this.config();
    const model = faceProfile(modelId === undefined ? saved.modelId : modelId);
    const config = { ...saved, modelId: model.id };
    await this.adapter.check(config);
    const sourceSelection = await this.selected(sourceId, 'photo'); const targetSelection = await this.selected(targetId, 'video');
    const photo = sourceSelection.file; const video = targetSelection.file;
    const directory = await this.destination(outputDirectory || config.outputDirectory);
    const name = filename || `troca-de-rosto-${randomUUID().slice(0, 8)}.mp4`;
    if (typeof name !== 'string' || !/^[^<>:"/\\|?*\x00-\x1f]{1,180}\.mp4$/i.test(name) || name.startsWith('.')) throw fail('INVALID_OUTPUT', 'Use um nome simples de arquivo terminado em .mp4.');
    const output = path.join(directory, name);
    const exists = await lstat(output).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
    if (exists || this.reservations.has(output)) throw fail('OUTPUT_EXISTS', 'Já existe um arquivo ou trabalho com esse destino. Escolha outro nome.');
    this.reservations.add(output);
    try {
      const job = this.app.mediaOps.jobs.start({ kind: 'face.swap', projectPath: this.directory, label: `Troca de rosto · ${name} · ${model.name}`, run: async ({ signal, progress }) => {
        let workspace;
        try {
          signal.throwIfAborted(); progress({ stage: 'preparing', phase: 'Validando mídias locais', done: 0, total: null });
          for (const item of [sourceSelection, targetSelection]) { const info = await stat(item.file); if (info.dev !== item.dev || info.ino !== item.ino || info.mtimeMs !== item.modified || info.size !== item.size) throw fail('SELECTION_CHANGED', 'A mídia mudou enquanto aguardava na fila. Selecione-a novamente.'); }
          await localFile(photo, ['.png', '.jpg', '.jpeg', '.webp']); await localFile(video, ['.mp4', '.mov', '.mkv', '.webm']);
          for (const file of [photo, video]) { const probe = await this.app.media.probe(file); if (!probe.streams?.some(stream => stream.codec_type === 'video' && stream.width > 0 && stream.height > 0)) throw fail('INVALID_MEDIA', 'A foto ou o vídeo não contém imagem válida.'); }
          signal.throwIfAborted();
          workspace = await mkdtemp(path.join(directory, '.contentlab-face-'));
          const temporary = path.join(workspace, 'output.mp4');
          const rendered = await this.adapter.run({ runtime: config, source: photo, target: video, output: temporary, workspace, signal, progress });
          signal.throwIfAborted(); progress({ stage: 'validating', phase: 'Conferindo vídeo de saída', done: 0, total: null });
          const info = await lstat(temporary);
          const probe = await this.app.media.probe(temporary);
          if (!info.isFile() || info.size === 0 || !probe.streams?.some(stream => stream.codec_type === 'video' && stream.width > 0 && stream.height > 0) || !(Number(probe.format?.duration) > 0)) throw fail('INVALID_OUTPUT', 'O resultado não contém vídeo reproduzível.');
          signal.throwIfAborted();
          // Atomic publish on the same filesystem; EEXIST never overwrites even in a race.
          try { await link(temporary, output); }
          catch (error) { if (error.code === 'EEXIST') throw fail('OUTPUT_EXISTS', 'Um arquivo surgiu no destino durante o processamento. Ele foi preservado; escolha outro nome.'); throw error; }
          if (signal.aborted) { await rm(output); signal.throwIfAborted(); }
          progress({ stage: 'completed', done: 1, total: 1, phase: 'Concluído' }); return { output, modelId: model.id, metrics: rendered?.metrics || null };
        } finally { if (workspace) await rm(workspace, { recursive: true, force: true }); this.reservations.delete(output); }
      } });
      // Queued cancellation never enters run(), so release its reservation as well.
      void this.app.mediaOps.jobs.waitFor(job.id).finally(() => this.reservations.delete(output));
      return job;
    } catch (error) { this.reservations.delete(output); throw error; }
  }
  async select({ kind }) {
    await this.app.ready();
    const media = kind === 'photo' || kind === 'video';
    if (!media && kind !== 'python') throw fail('INVALID_SELECTION', 'Tipo de arquivo inválido.');
    const value = media
      ? await this.app.dialog.chooseMedia({ title: kind === 'photo' ? 'Escolher foto de origem' : 'Escolher vídeo de destino', mediaType: kind === 'photo' ? 'image' : 'video' })
      : await this.app.dialog.chooseFile({ title: 'Executável Python do motor independente' });
    if (!value) return { id: null, path: null };
    if (!media) { await access(absolute(value), constants.X_OK); return { path: value }; }
    const file = await localFile(value, kind === 'photo' ? ['.png', '.jpg', '.jpeg', '.webp'] : ['.mp4', '.mov', '.mkv', '.webm']);
    const info = await stat(file); const id = randomUUID();
    this.selections.set(id, { kind, file, dev: info.dev, ino: info.ino, modified: info.mtimeMs, size: info.size });
    if (this.selections.size > 64) this.selections.delete(this.selections.keys().next().value);
    return { id, path: file, url: `/api/v1/face-swap/media?selection=${id}` };
  }
  async selected(id, kind) {
    const item = this.selections.get(id);
    if (!item || (kind && item.kind !== kind)) throw fail('SELECTION_REQUIRED', 'Selecione a foto e o vídeo pelo diálogo da aba.');
    const info = await stat(item.file);
    if (info.dev !== item.dev || info.ino !== item.ino || info.mtimeMs !== item.modified || info.size !== item.size) throw fail('SELECTION_CHANGED', 'O arquivo selecionado mudou. Selecione-o novamente.');
    return item;
  }
  async mediaFile({ selection, jobId }) {
    await this.app.ready();
    let file;
    if (selection) file = (await this.selected(selection)).file;
    else {
      const job = this.app.mediaOps.jobs.list().find(item => item.id === jobId && item.kind === 'face.swap' && item.state === 'completed');
      if (!job?.result?.output) throw fail('OUTPUT_MISSING', 'Saída concluída não encontrada.');
      file = job.result.output;
    }
    const info = await lstat(file);
    if (!info.isFile()) throw fail('INVALID_MEDIA', 'A prévia não é um arquivo regular.');
    const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.webm': 'video/webm' };
    return { file, size: info.size, contentType: types[path.extname(file).toLowerCase()] || 'application/octet-stream' };
  }
  async reveal({ jobId }) {
    const job = this.app.mediaOps.jobs.list().find(item => item.id === jobId && item.kind === 'face.swap');
    if (job?.state !== 'completed' || !job.result?.output) throw fail('OUTPUT_MISSING', 'Este trabalho ainda não tem saída concluída.');
    await access(job.result.output); await this.app.opener.reveal(path.dirname(job.result.output), { file: job.result.output }); return { revealed: job.result.output };
  }
}
