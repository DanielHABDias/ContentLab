import { access, link, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { absolute, FaceFusionAdapter, fail, localFile } from './adapter.js';

export async function downloadsDirectory({ home = os.homedir(), env = process.env, platform = process.platform } = {}) {
  if (platform === 'linux') {
    const content = await readFile(path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'user-dirs.dirs'), 'utf8').catch(() => '');
    const value = content.match(/^XDG_DOWNLOAD_DIR="([^"\n]+)"/m)?.[1];
    if (value) { const expanded = value.replace(/^\$HOME(?=\/|$)/, home); if (path.isAbsolute(expanded) && !expanded.includes('$')) return expanded; }
  }
  return path.join(home, 'Downloads');
}

export class FaceSwapService {
  constructor(application, { adapter = new FaceFusionAdapter(), downloads = downloadsDirectory } = {}) {
    this.app = application; this.adapter = adapter; this.downloads = downloads;
    this.directory = path.join(application.dataDirectory, 'face-swap');
    this.file = path.join(this.directory, 'settings.json'); this.reservations = new Set(); this.saving = Promise.resolve();
  }
  async config() {
    try { return JSON.parse(await readFile(this.file, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return { installation: '', outputDirectory: await this.downloads() }; }
  }
  async status() {
    const config = await this.config(); let installation = null; let issue = '';
    if (config.installation) { try { installation = await this.adapter.inspect(config.installation); } catch (error) { issue = error.message; } }
    return { ...config, ready: Boolean(installation), version: installation?.version || null, issue };
  }
  async configure(input) {
    const operation = async () => {
      const next = { ...(await this.config()) };
      if (input.installation !== undefined) { const info = await this.adapter.inspect(input.installation); next.installation = info.root; }
      if (input.outputDirectory !== undefined) next.outputDirectory = await this.destination(input.outputDirectory);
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
  async start({ source, target, outputDirectory, filename, authorized }) {
    await this.app.ready();
    if (authorized !== true) throw fail('CONSENT_REQUIRED', 'Confirme que são rostos próprios ou autorizados.');
    const config = await this.config(); await this.adapter.inspect(config.installation);
    const photo = await localFile(source, ['.png', '.jpg', '.jpeg', '.webp']);
    const video = await localFile(target, ['.mp4', '.mov', '.mkv', '.webm']);
    const directory = await this.destination(outputDirectory || config.outputDirectory);
    const name = filename || `troca-de-rosto-${randomUUID().slice(0, 8)}.mp4`;
    if (typeof name !== 'string' || !/^[^<>:"/\\|?*\x00-\x1f]{1,180}\.mp4$/i.test(name) || name.startsWith('.')) throw fail('INVALID_OUTPUT', 'Use um nome simples de arquivo terminado em .mp4.');
    const output = path.join(directory, name);
    const exists = await lstat(output).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
    if (exists || this.reservations.has(output)) throw fail('OUTPUT_EXISTS', 'Já existe um arquivo ou trabalho com esse destino. Escolha outro nome.');
    this.reservations.add(output);
    try {
      const job = this.app.mediaOps.jobs.start({ kind: 'face.swap', projectPath: this.directory, label: `Troca de rosto · ${name}`, run: async ({ signal, progress }) => {
        let workspace;
        try {
          signal.throwIfAborted(); progress({ phase: 'Validando mídias locais' });
          await localFile(photo, ['.png', '.jpg', '.jpeg', '.webp']); await localFile(video, ['.mp4', '.mov', '.mkv', '.webm']);
          for (const file of [photo, video]) { const probe = await this.app.media.probe(file); if (!probe.streams?.some(stream => stream.codec_type === 'video' && stream.width > 0 && stream.height > 0)) throw fail('INVALID_MEDIA', 'A foto ou o vídeo não contém imagem válida.'); }
          signal.throwIfAborted();
          workspace = await mkdtemp(path.join(directory, '.contentlab-face-'));
          const temporary = path.join(workspace, 'output.mp4');
          await this.adapter.run({ installation: config.installation, source: photo, target: video, output: temporary, workspace, signal, progress });
          signal.throwIfAborted(); progress({ phase: 'Conferindo vídeo de saída', done: 0, total: null });
          const info = await lstat(temporary);
          const probe = await this.app.media.probe(temporary);
          if (!info.isFile() || info.size === 0 || !probe.streams?.some(stream => stream.codec_type === 'video' && stream.width > 0 && stream.height > 0) || !(Number(probe.format?.duration) > 0)) throw fail('INVALID_OUTPUT', 'O resultado não contém vídeo reproduzível.');
          signal.throwIfAborted();
          // Atomic publish on the same filesystem; EEXIST never overwrites even in a race.
          try { await link(temporary, output); }
          catch (error) { if (error.code === 'EEXIST') throw fail('OUTPUT_EXISTS', 'Um arquivo surgiu no destino durante o processamento. Ele foi preservado; escolha outro nome.'); throw error; }
          if (signal.aborted) { await rm(output); signal.throwIfAborted(); }
          progress({ done: 1, total: 1, phase: 'Concluído' }); return { output };
        } finally { if (workspace) await rm(workspace, { recursive: true, force: true }); this.reservations.delete(output); }
      } });
      // Queued cancellation never enters run(), so release its reservation as well.
      void this.app.mediaOps.jobs.waitFor(job.id).finally(() => this.reservations.delete(output));
      return job;
    } catch (error) { this.reservations.delete(output); throw error; }
  }
  async reveal({ jobId }) {
    const job = this.app.mediaOps.jobs.list().find(item => item.id === jobId && item.kind === 'face.swap');
    if (job?.state !== 'completed' || !job.result?.output) throw fail('OUTPUT_MISSING', 'Este trabalho ainda não tem saída concluída.');
    await access(job.result.output); await this.app.opener.reveal(path.dirname(job.result.output)); return { revealed: job.result.output };
  }
}
