import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { withProjectLock } from '../core/project-lock.js';
import { segmentCacheRoot, withProjectCacheLease } from '../render/project-cache-lease.js';
import { readProjectDirectory } from './project-registry.js';

const DAY = 86_400_000;
const SEGMENT = /^[a-f0-9]{64}\.mp4$/;

function retentionDays(days = 7) {
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('Informe um prazo em dias entre 1 e 3650');
  return days;
}

function publishedTimestamp(value) {
  const match = /^(\d{4}-\d\d-\d\d)T\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.exec(value);
  const date = match ? Date.parse(value) : NaN;
  const day = match && new Date(match[1]);
  return Number.isFinite(date) && Number.isFinite(+day) && day.toISOString().slice(0, 10) === match[1] ? date : NaN;
}

const changed = () => Object.assign(new Error('A publicação ou o cache mudou. Gere outra prévia.'), { code: 'PROJECT_BUSY' });
const fileIdentity = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
const isOwnedFile = stat => stat.isFile() && stat.nlink === 1n;

async function snapshot(directory) {
  const files = [];
  for (const name of (await readdir(directory)).filter(name => SEGMENT.test(name)).sort()) {
    const file = path.join(directory, name);
    const info = await lstat(file, { bigint: true });
    if (!isOwnedFile(info)) throw changed();
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (fileIdentity(await handle.stat({ bigint: true })) !== fileIdentity(info)) throw changed();
      const digest = createHash('sha256');
      for await (const chunk of handle.createReadStream({ autoClose: false })) digest.update(chunk);
      const after = await lstat(file, { bigint: true });
      if (!isOwnedFile(after) || fileIdentity(after) !== fileIdentity(info)) throw changed();
      files.push({ name, identity: fileIdentity(info), bytes: Number(info.size), content: digest.digest('hex') });
    } finally {
      await handle.close();
    }
  }
  return files;
}

export class PublishedCleanup {
  #previews = new Map();

  constructor(app) {
    this.app = app;
    this.root = segmentCacheRoot(app.dataDirectory);
  }

  #busy(project) {
    return this.app.activities.list(project.path).length > 0 ||
      this.app.renderQueue.list({ projectPath: project.path }).some(job => ['queued', 'running'].includes(job.state));
  }

  async preview({ days } = {}) {
    days = retentionDays(days);
    const now = Date.now(), ignored = [], targets = [];
    if (process.platform !== 'linux') return { count: 0, bytes: 0, projects: [], ignored, unsupported: true };
    for (const card of await this.app.registry.list({ withSize: false })) {
      if (!card.published || card.publicationState !== 'published') continue;
      const stamp = publishedTimestamp(card.publishedAt);
      if (Number.isFinite(stamp) && stamp > now - days * DAY) continue;
      const skip = reason => ignored.push({ name: card.title, reason });
      if (!Number.isFinite(stamp)) { skip('Publicação sem data e hora inequívocas'); continue; }
      if (this.#busy(card)) { skip('Projeto em uso'); continue; }
      try {
        const files = await withProjectCacheLease(this.root, card.path, card.id, snapshot, { create: false });
        if (files.length) targets.push({ card, files });
      } catch (error) {
        skip(error.code === 'ENOENT' ? 'Sem cache exclusivo' : 'Cache em uso ou não verificável');
      }
    }
    const projects = targets.map(({ card, files }) => ({ id: card.id, name: card.title, count: files.length, bytes: files.reduce((sum, file) => sum + file.bytes, 0) }));
    let token = null;
    if (projects.length) {
      for (const [key, entry] of this.#previews) if (entry.until <= now) this.#previews.delete(key);
      if (this.#previews.size >= 8) this.#previews.delete(this.#previews.keys().next().value);
      token = randomUUID();
      this.#previews.set(token, { days, targets, until: now + 15 * 60_000 });
    }
    return { token, projects, count: projects.length, bytes: projects.reduce((sum, project) => sum + project.bytes, 0), ignored };
  }

  async cleanup({ token } = {}) {
    const preview = this.#previews.get(token);
    this.#previews.delete(token);
    if (!preview || preview.until <= Date.now()) throw changed();
    let bytes = 0, count = 0;
    const ignored = [];
    for (const { card, files } of preview.targets) {
      try {
        if (this.#busy(card)) throw changed();
        await withProjectCacheLease(this.root, card.path, card.id, async (directory, assertBound) => {
          await withProjectLock(card.path, 'limpeza de cache', async () => {
            const current = await readProjectDirectory(card.path);
            const stamp = publishedTimestamp(current.publication?.publishedAt);
            if (!current.publication?.published || current.revision !== card.revision || current.publication.publishedAt !== card.publishedAt ||
                !Number.isFinite(stamp) || stamp > Date.now() - preview.days * DAY) throw changed();
            if (JSON.stringify(await snapshot(directory)) !== JSON.stringify(files) || this.#busy(card)) throw changed();
            for (const expected of files) {
              await assertBound();
              if (this.#busy(card)) throw changed();
              const file = path.join(directory, expected.name);
              const info = await lstat(file, { bigint: true });
              if (!isOwnedFile(info) || fileIdentity(info) !== expected.identity) throw changed();
              await unlink(file);
              bytes += expected.bytes;
              count++;
            }
          }, { recover: false });
        }, { create: false });
      } catch (error) {
        ignored.push({ name: card.title, reason: error.message });
      }
    }
    return { bytes, count, ignored };
  }
}
