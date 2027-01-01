// Plano → aprovação → envio. O que a pessoa aprovou é o que sai: qualquer mudança exige novo plano.
// Um envio com resultado incerto nunca é repetido sozinho.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { platformCopy } from '../core/platforms.js';
import { readPrivate, writePrivate } from '../integrations/google-auth.js';
import { accountStatus, publishFolder, readMeta, readTikTok, tiktokProfile, youtubeAuth } from './accounts.js';
import { publishError } from './errors.js';
import { publishFacebook, publishInstagram } from './meta.js';
import { publishTikTok } from './tiktok.js';
import { publishYouTube } from './youtube.js';

export const PUBLISH_TARGETS = ['youtube', 'instagram', 'facebook', 'tiktok'];
export const publishShape = {
  platforms: z.array(z.enum(PUBLISH_TARGETS)).min(1).describe('Redes de destino'),
  at: z.iso.datetime({ offset: true }).nullable().default(null).describe('Agendamento com fuso, ex.: 2027-01-10T18:00:00-03:00. Vazio publica agora.'),
  title: z.string().trim().min(1).max(100).optional().describe('Título do YouTube/Facebook; padrão: título A'),
  privacy: z.enum(['public', 'unlisted', 'private']).default('public').describe('Só YouTube, quando não há agendamento'),
  madeForKids: z.boolean().default(false).describe('YouTube: conteúdo para crianças'),
  syntheticMedia: z.boolean().default(false).describe('YouTube: declarar conteúdo alterado ou sintético realista'),
  useThumbnail: z.boolean().default(true).describe('YouTube: enviar a thumbnail escolhida'),
  again: z.boolean().default(false).describe('Permite repetir um vídeo já enviado ou de resultado incerto'),
};
const inputSchema = z.object(publishShape);
const LOCAL_SCHEDULE = new Set(['instagram', 'tiktok']);
const BLOCKING = new Set(['scheduled', 'sending', 'sent', 'scheduled_remote', 'uncertain']);
const LATE_MS = 60 * 60000;
const LABEL = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' };

const senders = {
  youtube: async (item, context) => publishYouTube({ ...item, ...context, token: () => youtubeAuth(context.dataDirectory).accessToken() }),
  facebook: async (item, context) => publishFacebook({ ...item, ...context, account: await readMeta(context.dataDirectory) }),
  instagram: async (item, context) => publishInstagram({ ...item, ...context, at: null, account: await readMeta(context.dataDirectory) }),
  tiktok: async (item, context) => publishTikTok({ ...item, ...context, profile: tiktokProfile(context.dataDirectory), autoPost: Boolean((await readTikTok(context.dataDirectory))?.autoPost) }),
};

export class PublishService {
  /** `load(directory)` devolve { project, video, thumbnail }. */
  constructor({ dataDirectory, load, onSent = async () => {}, send = senders, status = accountStatus, now = () => Date.now() }) {
    Object.assign(this, { dataDirectory, load, onSent, send, statusOf: status, now });
    this.file = path.join(publishFolder(dataDirectory), 'fila.json');
    this.jobs = null;
    this.running = new Map();
    this.chain = Promise.resolve();
  }

  accounts() { return this.statusOf(this.dataDirectory); }

  async #load() {
    if (this.jobs) return this.jobs;
    const jobs = await readPrivate(this.file, []);
    // O app fechou no meio de um envio: não dá para saber se a rede recebeu.
    for (const job of jobs) if (job.state === 'sending') Object.assign(job, { state: 'uncertain', error: 'O app fechou durante o envio. Confira a rede antes de repetir.' });
    this.jobs ||= jobs;
    return this.jobs;
  }

  #save() {
    const next = this.chain.then(() => writePrivate(this.file, this.jobs));
    this.chain = next.catch(() => {});
    return next;
  }

  async plan({ path: directory, ...input }) {
    const options = inputSchema.parse(input);
    const { project, video, thumbnail } = await this.load(directory);
    if (!video || !existsSync(video)) throw publishError('RENDER_NOT_READY', 'Renderize o vídeo principal antes de publicar.');
    if (options.at && Date.parse(options.at) < this.now() + 10 * 60000) throw publishError('INVALID_INPUT', 'Agende com pelo menos 10 minutos de antecedência, ou deixe `at` vazio para publicar agora.');
    const accounts = await this.accounts();
    const packaging = project.creative?.packaging || {};
    const title = (options.title || packaging.titleA || project.title || '').replace(/[<>]/g, '').slice(0, 100);
    const info = await stat(video);
    const jobs = await this.#load();
    const problems = [], warnings = [];
    const items = [...new Set(options.platforms)].map(platform => {
      const copy = platformCopy(packaging, platform === 'youtube' ? 'youtube' : platform === 'tiktok' ? 'tiktok' : 'meta');
      const text = [copy.description, copy.tags].filter(Boolean).join('\n\n');
      if (!accounts[platform].ready) problems.push(`${LABEL[platform]}: conta não conectada (node scripts/publish-setup.mjs).`);
      if (!copy.description) problems.push(`${LABEL[platform]}: falta a descrição.`);
      if (platform !== 'youtube' && text.length > 2200) problems.push(`${LABEL[platform]}: texto com ${text.length} caracteres (máximo 2200).`);
      if (!options.again && jobs.some(job => job.platform === platform && job.directory === path.resolve(directory) && job.videoSize === info.size && job.videoTime === info.mtimeMs && BLOCKING.has(job.state))) problems.push(`${LABEL[platform]}: este vídeo já foi enviado, está na fila ou teve resultado incerto. Confira com publish_status; só repita com again=true.`);
      if (options.at && LOCAL_SCHEDULE.has(platform)) warnings.push(`${LABEL[platform]}: quem publica na hora é o Content Lab. Deixe o PC ligado e o app aberto.`);
      if (platform === 'tiktok' && !accounts.tiktok.autoPost) warnings.push('TikTok: o app preenche a tela e você clica em Publicar.');
      return platform === 'youtube'
        ? { platform, title, description: copy.description, tags: copy.tags, privacy: options.at ? 'private' : options.privacy, madeForKids: options.madeForKids, syntheticMedia: options.syntheticMedia, thumbnail: options.useThumbnail ? thumbnail : null }
        : { platform, title, text };
    });
    const plan = { video, videoSize: info.size, videoTime: info.mtimeMs, at: options.at, again: options.again, items };
    return { planId: createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0, 16), ...plan, problems, warnings };
  }

  async start({ path: directory, planId, userApproved, ...input }) {
    if (userApproved !== true) throw publishError('APPROVAL_REQUIRED', 'Mostre o plano de publish_plan à pessoa e só envie com userApproved=true depois do OK explícito dela.');
    // Em série: dois pedidos iguais ao mesmo tempo não podem passar os dois pela trava de repetição.
    const result = this.starting = (this.starting ?? Promise.resolve()).catch(() => {}).then(async () => {
      const plan = await this.plan({ path: directory, ...input });
      if (plan.planId !== planId) throw publishError('PLAN_CHANGED', 'O vídeo, o texto ou o horário mudou desde a aprovação. Gere e mostre um novo plano.');
      if (plan.problems.length) throw publishError('PUBLISH_BLOCKED', plan.problems.join(' '));
      const jobs = await this.#load();
      const created = plan.items.map(item => ({
        id: `pub_${randomUUID().slice(0, 12)}`, platform: item.platform, directory: path.resolve(directory),
        video: plan.video, videoSize: plan.videoSize, videoTime: plan.videoTime, at: plan.at, item,
        state: plan.at && LOCAL_SCHEDULE.has(item.platform) ? 'scheduled' : 'sending', createdAt: new Date(this.now()).toISOString(),
      }));
      jobs.push(...created);
      jobs.splice(0, Math.max(0, jobs.length - 200));
      await this.#save();
      for (const job of created) if (job.state === 'sending') this.#run(job);
      return { jobs: created.map(view), hint: 'Acompanhe com publish_status.' };
    });
    return result;
  }

  #run(job) {
    const controller = new AbortController();
    const done = (async () => {
      try {
        const info = await stat(job.video).catch(() => null);
        if (!info || info.size !== job.videoSize || info.mtimeMs !== job.videoTime) throw publishError('VIDEO_CHANGED', 'O vídeo mudou depois da aprovação; nada foi enviado.');
        const result = await this.send[job.platform]({ ...job.item, video: job.video, at: job.at }, { dataDirectory: this.dataDirectory, signal: controller.signal, progress: value => { job.phase = value.phase; } });
        Object.assign(job, { state: result.state, remoteId: result.id, url: result.url, warning: result.warning ?? null, error: null });
        await this.onSent(job).catch(() => { job.warning = 'Publicado, mas não consegui registrar no projeto.'; });
      } catch (error) {
        Object.assign(job, { state: error.uncertain ? 'uncertain' : 'failed', error: String(error.message).split('\n')[0] });
      } finally {
        job.phase = null;
        job.finishedAt = new Date(this.now()).toISOString();
        this.running.delete(job.id);
        await this.#save();
      }
    })();
    this.running.set(job.id, { controller, done });
  }

  /** Dispara os agendamentos locais vencidos; atraso grande vira "perdido" em vez de sair fora de hora. */
  async tick() {
    const jobs = await this.#load();
    let changed = false;
    for (const job of jobs.filter(job => job.state === 'scheduled' && Date.parse(job.at) <= this.now())) {
      changed = true;
      if (this.now() - Date.parse(job.at) > LATE_MS) Object.assign(job, { state: 'missed', error: 'O app não estava aberto na hora. Nada foi enviado.' });
      else { job.state = 'sending'; this.#run(job); }
    }
    if (changed) await this.#save();
  }

  watch() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick().catch(() => {}), 30000);
    this.timer.unref();
    void this.tick().catch(() => {});
  }

  async status({ path: directory } = {}) {
    const jobs = await this.#load();
    return { jobs: jobs.filter(job => !directory || job.directory === path.resolve(directory)).slice(-30).reverse().map(view) };
  }

  async cancel({ id }) {
    const job = (await this.#load()).find(item => item.id === id);
    if (!job) throw publishError('NOT_FOUND', 'Envio não encontrado.');
    if (job.state !== 'scheduled') throw publishError('CANNOT_CANCEL', job.state === 'scheduled_remote' ? 'O agendamento está na própria rede: apague por lá.' : 'Só um agendamento local ainda não enviado pode ser cancelado.');
    job.state = 'cancelled';
    await this.#save();
    return view(job);
  }

  busy() { return [...this.running.keys()].map(id => ({ kind: 'publish', label: `publicação ${id}` })); }

  async close() {
    clearInterval(this.timer);
    this.timer = null;
    for (const { controller } of this.running.values()) controller.abort();
    await Promise.allSettled([...this.running.values()].map(item => item.done));
  }
}

const view = job => ({ id: job.id, platform: job.platform, state: job.state, at: job.at, phase: job.phase ?? null, url: job.url ?? null, error: job.error ?? null, warning: job.warning ?? null });
