// API oficial do YouTube (videos.insert com envio retomável). O agendamento fica no próprio YouTube.
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { publishError, uncertain } from './errors.js';

const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3';

export async function publishYouTube({ video, thumbnail, title, description, tags, at, privacy, madeForKids, syntheticMedia, token, signal, fetcher = fetch }) {
  const { size } = await stat(video);
  const status = { privacyStatus: at ? 'private' : privacy, selfDeclaredMadeForKids: madeForKids, containsSyntheticMedia: syntheticMedia, ...(at ? { publishAt: new Date(at).toISOString() } : {}) };
  const snippet = { title, description, tags: tags.split(',').map(tag => tag.trim()).filter(Boolean), categoryId: '22' };
  const start = await fetcher(`${UPLOAD}/videos?uploadType=resumable&part=snippet,status`, {
    method: 'POST', signal,
    headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json', 'x-upload-content-length': String(size), 'x-upload-content-type': 'video/mp4' },
    body: JSON.stringify({ snippet, status }),
  });
  const session = start.headers.get('location');
  if (!start.ok || !session) throw publishError('YOUTUBE_REFUSED', `O YouTube recusou o envio: ${(await start.json().catch(() => ({}))).error?.message || start.status}`);
  if (new URL(session).hostname !== 'www.googleapis.com') throw publishError('YOUTUBE_REFUSED', 'Endereço de envio inesperado.');
  let response;
  try {
    response = await fetcher(session, { method: 'PUT', signal, headers: { 'content-type': 'video/mp4', 'content-length': String(size) }, body: createReadStream(video), duplex: 'half' });
  } catch (error) { throw uncertain(error); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id) {
    const error = publishError('YOUTUBE_FAILED', `O envio ao YouTube falhou: ${result.error?.message || response.status}`);
    throw response.status >= 500 ? uncertain(error) : error;
  }
  let warning = null;
  if (thumbnail) {
    const type = path.extname(thumbnail).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
    const sent = await fetcher(`${UPLOAD}/thumbnails/set?videoId=${encodeURIComponent(result.id)}`, { method: 'POST', signal, headers: { authorization: `Bearer ${await token()}`, 'content-type': type }, body: await readFile(thumbnail) }).catch(() => null);
    if (!sent?.ok) warning = 'O vídeo subiu, mas a thumbnail não: envie pelo Studio.';
  }
  return { state: at ? 'scheduled_remote' : 'sent', id: result.id, url: `https://youtu.be/${result.id}`, warning };
}
