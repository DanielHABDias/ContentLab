import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { renderEstimate, calibrateEstimate, timingFields } from '../server/job-timing.js';
import { WorkScheduler } from '../server/work-scheduler.js';

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

/** Fila de render persistente: o payload fica no disco para retomada/repetição, mas nunca sai na API. */
export class RenderQueue {
  constructor(file, renderer, { keep = 100, scheduler = new WorkScheduler() } = {}) { this.scheduler = scheduler; this.scheduled = new Map(); this.file = path.resolve(file); this.renderer = renderer; this.keep = keep; this.jobs = []; this.latestJobs = {}; this.completedJobs = {}; this.controllers = new Map(); this.running = false; this.saving = Promise.resolve(); this.restored = false; }

  async restore() {
    if (!this.restored) { this.restoring ||= this.#restore(); await this.restoring; }
    return this.list();
  }

  async #restore() {
    if (this.restored) return this.list();
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')); this.jobs = Array.isArray(raw) ? raw : raw.jobs; this.latestJobs = raw.latestJobs || {}; this.completedJobs = raw.completedJobs || {};
      if (!Array.isArray(this.jobs)) throw new Error('Fila de render inválida');
      for (const job of this.jobs) { if (!job.state && job.status) { job.state = job.status; delete job.status; } if (job.cancelRequested && ['running', 'queued'].includes(job.state)) {
        job.state = 'cancelled'; job.phase = 'Cancelado'; job.finishedAt ||= new Date().toISOString();
        this.#log(job, 'Cancelamento preservado após interrupção');
      } else if (job.state === 'running') { job.state = 'queued'; job.progress = 0; job.workProgress=null; job.tailStartedAt=null; job.tailEstimateSeconds=null; job.startedAt = null; job.finishedAt = null; job.durationSeconds = null; job.attempt = (job.attempt || 1) + 1; job.phase = 'Retomado após interrupção'; this.#log(job, 'Execução interrompida voltou para a fila'); } }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const job of this.jobs) if (TERMINAL.has(job.state)) this.#remember(job);
    this.restored = true; await this.#save(); void this.#drain(); return this.list();
  }

  async enqueue(project, options, { projectPath, presetId = 'full-hd' } = {}) {
    await this.restore();
    const now = new Date().toISOString();
    const job = { id: `render_${randomUUID().replaceAll('-', '').slice(0, 12)}`, kind: 'render', projectId: project.id, projectPath: path.resolve(projectPath || options.projectPath || '.'), projectRevision: project.revision, presetId, state: 'queued', phase: 'Na fila', progress: 0, attempt: 1, createdAt: now, updatedAt: now, startedAt: null, finishedAt: null, durationSeconds: null, estimate: calibrateEstimate(renderEstimate(project, presetId), this.jobs, 'render'), output: null, error: null, code: null, logs: [{ at: now, message: 'Render adicionado à fila' }], payload: { project, options: { ...options, projectPath: undefined } } };
    this.jobs.push(job); this.#trim(); this.#drain(); await this.#save(); return publicJob(job);
  }

  list({ projectPath } = {}) { const filter = projectPath ? path.resolve(projectPath) : null; return this.jobs.filter(job => !filter || job.projectPath === filter).map(publicJob).reverse(); }
  /** Desligar: interrompe o render em andamento (encerrando o FFmpeg) e o mantém na fila para retomar. */
  async suspend() {
    this.suspending = true;
    for (const controller of this.controllers.values()) controller.abort();
    const until = Date.now() + 8000;
    while (this.running && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 50));
    await this.saving;
  }
  latest(projectPath) { const key = path.resolve(projectPath); return this.list({ projectPath: key }).find(job => job.state === 'running') || this.list({ projectPath: key }).find(job => job.state === 'queued') || this.list({ projectPath: key })[0] || this.latestJobs[key] || null; }
  latestCompleted(projectPath) { return this.completedJobs[path.resolve(projectPath)] || null; }
  get(id) { const job = this.jobs.find(item => item.id === id) || [...Object.values(this.latestJobs), ...Object.values(this.completedJobs)].find(item => item.id === id); if (!job) throw unknown(); return publicJob(job); }

  async cancel(id) {
    const job = this.jobs.find(item => item.id === id); if (!job) throw unknown();
    if (job.state === 'queued') { job.cancelRequested = true; this.controllers.get(id)?.abort(); job.state = 'cancelled'; job.phase = 'Cancelado'; job.finishedAt = new Date().toISOString(); this.#log(job, 'Cancelado antes de iniciar'); }
    else if (job.state === 'running') { job.cancelRequested = true; job.phase = 'Cancelando…'; this.#log(job, 'Cancelamento solicitado'); this.controllers.get(id)?.abort(); }
    await this.#save(); return publicJob(job);
  }

  async retry(id) {
    const job = this.jobs.find(item => item.id === id); if (!job) throw unknown();
    if (!TERMINAL.has(job.state)) throw Object.assign(new Error('Só é possível repetir um render encerrado'), { code: 'JOB_RUNNING' });
    if (this.scheduled.has(id)) await this.scheduled.get(id);
    job.state = 'queued'; job.phase = 'Na fila'; job.progress = 0; job.workProgress=null; job.tailStartedAt=null; job.tailEstimateSeconds=null; job.result=null; job.error = null; job.code = null; job.cancelRequested = false; job.finishedAt = null; job.startedAt = null; job.durationSeconds = null; job.attempt += 1; this.#log(job, `Nova tentativa ${job.attempt}`); this.#drain(); await this.#save(); return publicJob(job);
  }

  async wait(id) { while (true) { const job = this.jobs.find(item => item.id === id); if (!job) throw unknown(); if (TERMINAL.has(job.state)) { await this.scheduled.get(id); await this.saving; if (TERMINAL.has(job.state)) return publicJob(job); } await new Promise(resolve => setTimeout(resolve, 20)); } }

  async flush() { await this.saving; }

  async clearHistory() { const count = this.jobs.filter(job => TERMINAL.has(job.state)).length; this.jobs = this.jobs.filter(job => !TERMINAL.has(job.state)); await this.#save(); return count; }

  #drain() {
    if (this.suspending) return;
    for (const job of this.jobs) {
      if (job.state !== 'queued' || this.scheduled.has(job.id)) continue;
      const controller = new AbortController(); this.controllers.set(job.id, controller); let startedMono = null;
      const promise = this.scheduler.run({ id: job.id, signal: controller.signal,
        onStart: async () => { job.state = 'running'; job.phase = 'Preparando'; job.updatedAt = new Date().toISOString(); job.startedAt = job.updatedAt; startedMono = performance.now(); this.#log(job, `Tentativa ${job.attempt} iniciada`); await this.#save(); },
        run: async () => {
          if (!job.payload?.project || !job.payload?.options?.output) throw Object.assign(new Error('Payload do render não está disponível'), { code: 'RENDER_PAYLOAD_MISSING' });
          return await this.renderer.render(job.payload.project, { ...job.payload.options, projectPath: job.projectPath, signal: controller.signal, onProgress: value => { if(value.warning){this.#log(job,value.warning); void this.#save(); return;} job.progress = value.progress; job.phase = value.phase; if(value.progress>=.75 && !job.tailStartedAt && job.workProgress?.tailSeconds){job.tailStartedAt=new Date().toISOString();job.tailEstimateSeconds=job.workProgress.tailSeconds;} job.workProgress = value.workProgress ?? null; job.updatedAt = new Date().toISOString();
            // Restart resumes from the segment cache. Live progress is always in memory.
            const now = performance.now();
            if (now - (this.lastProgressSave ?? -Infinity) >= 1000) {
              this.lastProgressSave = now;
              void this.#save().catch(error => console.error('Gravação do progresso de render:', error.message));
            } } });
        },
      }).then(result => {
        job.state = controller.signal.aborted || job.cancelRequested ? 'cancelled' : result.status;
        job.output = job.state === 'completed' ? result.output : null; job.result = {uncachedRender:result.uncachedRender===true};
        job.progress = job.state === 'completed' ? 1 : job.progress;
        job.phase = job.state === 'completed' ? 'Concluído e validado' : 'Cancelado'; this.#log(job, job.phase);
      }).catch(error => {
        job.state = controller.signal.aborted ? 'cancelled' : 'failed'; job.error = controller.signal.aborted ? null : error.message;
        if(!controller.signal.aborted && error.code==='MOTION_SEGMENTS_FAILED' && Array.isArray(error.details)) { for(const row of error.details.slice(0,10)) this.#log(job, 'Frames '+row.range.join('–')+': '+String(row.error||'falha').split('\n')[0]); }
        job.code = error.code || null; job.phase = controller.signal.aborted ? 'Cancelado' : 'Falhou'; this.#log(job, job.error || job.phase);
      }).finally(async () => {
        if (this.suspending && !job.cancelRequested) { job.state = 'queued'; job.phase = 'Continua ao abrir o Content Lab'; job.progress = 0; job.workProgress=null; job.tailStartedAt=null; job.tailEstimateSeconds=null; job.error = null; job.startedAt = null; job.finishedAt = null; job.durationSeconds = null; job.attempt = (job.attempt || 1) + 1; }
        else { job.finishedAt ||= new Date().toISOString(); job.durationSeconds = startedMono === null ? null : Math.round((performance.now() - startedMono) / 100) / 10; }
        job.updatedAt = new Date().toISOString(); if (TERMINAL.has(job.state)) this.#remember(job); await this.#save(); this.controllers.delete(job.id); this.scheduled.delete(job.id); this.running = this.scheduled.size > 0;
        this.#drain();
      });
      this.scheduled.set(job.id, promise); this.running = true;
    }
  }

  #remember(job) { const key = job.projectPath; const newer = previous => !previous || (job.updatedAt || job.createdAt) >= (previous.updatedAt || previous.createdAt); if (newer(this.latestJobs[key])) this.latestJobs[key] = publicJob(job); if (job.state === 'completed' && newer(this.completedJobs[key])) this.completedJobs[key] = publicJob(job); }
  #log(job, message) { job.logs ||= []; job.logs.push({ at: new Date().toISOString(), message: String(message).slice(0, 500) }); job.logs = job.logs.slice(-30); }
  #trim() { const terminal = this.jobs.filter(job => TERMINAL.has(job.state)); const remove = terminal.slice(0, Math.max(0, terminal.length - this.keep)); this.jobs = this.jobs.filter(job => !remove.includes(job)); }
  async #save() {
    this.saveRequested = true;
    if (!this.saveScheduled) {
      this.saveScheduled = true;
      this.saving = this.saving.catch(() => {}).then(async () => {
        try {
          await mkdir(path.dirname(this.file), { recursive: true });
          // Progress can arrive faster than disk writes. Keep only the latest state,
          // rather than retaining a serialized project for every rendered frame.
          while (this.saveRequested) {
            this.saveRequested = false;
            const snapshot = `${JSON.stringify({ schema: 'contentlab-render-queue-v1', jobs: this.jobs, latestJobs: this.latestJobs, completedJobs: this.completedJobs }, null, 2)}\n`;
            const temporary = `${this.file}.${randomUUID()}.tmp`;
            await writeFile(temporary, snapshot, { mode: 0o600 });
            await rename(temporary, this.file);
          }
        } finally { this.saveScheduled = false; }
      });
    }
    return await this.saving;
  }
}

function publicJob({ payload, cancelRequested, ...job }) { return structuredClone({ ...job, ...timingFields(job) }); }
function unknown() { return Object.assign(new Error('Job de render desconhecido'), { code: 'UNKNOWN_JOB' }); }
