import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { VOICE_CLIP_NAME_LIMIT, VOICE_CLIP_TEXT_LIMIT } from '../core/voice-clip-limits.js';

export function voiceClipInput(name, text, { requireText = true } = {}) {
  const value = { name: String(name ?? '').trim(), text: String(text ?? '').trim() };
  if (!value.name || value.name.length > VOICE_CLIP_NAME_LIMIT) throw new Error('Dê à fala um nome de até 80 caracteres.');
  if ((requireText && !value.text) || value.text.length > VOICE_CLIP_TEXT_LIMIT) throw new Error('Digite uma fala de até 400 caracteres.');
  return value;
}

export class VoiceClipStore {
  constructor(root) { this.root = root; }

  #directory(id) {
    if (!/^clip_[a-f0-9]{16}$/.test(String(id))) throw new Error('ID de fala inválido.');
    return path.join(this.root, id);
  }

  async read(id) {
    const directory = this.#directory(id);
    const [json, info] = await Promise.all([
      readFile(path.join(directory, 'clip.json'), 'utf8'),
      stat(path.join(directory, 'audio.wav')),
    ]);
    return { clip: JSON.parse(json), file: path.join(directory, 'audio.wav'), size: info.size, contentType: 'audio/wav' };
  }

  async list() {
    const entries = await readdir(this.root, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    const clips = await Promise.all(entries.filter(entry => entry.isDirectory() && /^clip_[a-f0-9]{16}$/.test(entry.name)).map(async entry => (await this.read(entry.name)).clip));
    return clips.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async create({ id = 'clip_' + randomUUID().replaceAll('-', '').slice(0, 16), name, text, origin = 'generated', usage, writeAudio }) {
    const fields = voiceClipInput(name, text, { requireText: origin !== 'recording' });
    const destination = this.#directory(id);
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const temporary = await mkdtemp(path.join(this.root, '.pending-'));
    try {
      const durationSeconds = await writeAudio(path.join(temporary, 'audio.wav'));
      if (!(durationSeconds > 0)) throw new Error('A fala não gerou áudio válido.');
      const clip = { id, ...fields, origin, ...(usage === 'private-noncommercial-test' ? {usage} : {}), durationSeconds, createdAt: new Date().toISOString() };
      await writeFile(path.join(temporary, 'clip.json'), JSON.stringify(clip), { mode: 0o600 });
      try { await rename(temporary, destination); }
      catch (error) {
        if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
        return (await this.read(id)).clip;
      }
      return clip;
    } finally { await rm(temporary, { recursive: true, force: true }); }
  }

  remove(id) { return rm(this.#directory(id), { recursive: true, force: true }); }
}
