// API oficial da Meta: Reels da Página do Facebook e do Instagram, com o arquivo saindo do PC.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { GRAPH } from './accounts.js';
import { publishError, uncertain } from './errors.js';

const VERSION = GRAPH.split('/').at(-1);

async function call(fetcher, url, options, what) {
  const response = await fetcher(url, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error) {
    const error = publishError('META_REFUSED', `${what}: ${body.error?.message || response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

async function upload(fetcher, url, video, token, signal) {
  const { size } = await stat(video);
  await call(fetcher, url, { method: 'POST', signal, headers: { authorization: `OAuth ${token}`, offset: '0', file_size: String(size), 'content-length': String(size) }, body: createReadStream(video), duplex: 'half' }, 'Envio do arquivo');
}

const post = (token, values, signal) => ({ method: 'POST', signal, headers: { authorization: `Bearer ${token}` }, body: new URLSearchParams(values) });

/** `at` agenda no próprio Facebook. */
export async function publishFacebook({ video, text, title, at, account, signal, fetcher = fetch }) {
  const { pageId, pageToken } = account;
  const started = await call(fetcher, `${GRAPH}/${pageId}/video_reels`, post(pageToken, { upload_phase: 'start' }, signal), 'Início do Reel no Facebook');
  if (!/^\d+$/.test(String(started.video_id || ''))) throw publishError('META_REFUSED', 'A Meta não devolveu o ID do vídeo.');
  await upload(fetcher, `https://rupload.facebook.com/video-upload/${VERSION}/${started.video_id}`, video, pageToken, signal);
  const finish = { upload_phase: 'finish', video_id: started.video_id, description: text, title, video_state: at ? 'SCHEDULED' : 'PUBLISHED', ...(at ? { scheduled_publish_time: String(Math.floor(Date.parse(at) / 1000)) } : {}) };
  try { await call(fetcher, `${GRAPH}/${pageId}/video_reels`, post(pageToken, finish, signal), 'Publicação no Facebook'); }
  catch (error) { throw !error.status || error.status >= 500 ? uncertain(error) : error; }
  return { state: at ? 'scheduled_remote' : 'sent', id: String(started.video_id), url: `https://www.facebook.com/reel/${started.video_id}` };
}

/** O Instagram não agenda pela API: quem espera a hora é o Content Lab. */
export async function publishInstagram({ video, text, account, signal, fetcher = fetch, pollMs = 5000, polls = 120 }) {
  const { igUserId, pageToken } = account;
  const container = await call(fetcher, `${GRAPH}/${igUserId}/media?upload_type=resumable`, post(pageToken, { media_type: 'REELS', upload_type: 'resumable', caption: text }, signal), 'Criação do Reel no Instagram');
  if (!/^\d+$/.test(String(container.id || ''))) throw publishError('META_REFUSED', 'A Meta não devolveu o ID do Reel.');
  await upload(fetcher, `https://rupload.facebook.com/ig-api-upload/${VERSION}/${container.id}`, video, pageToken, signal);
  let code = '';
  for (let attempt = 0; attempt < polls && code !== 'FINISHED'; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, pollMs));
    const status = await call(fetcher, `${GRAPH}/${container.id}?fields=status_code,status`, { signal, headers: { authorization: `Bearer ${pageToken}` } }, 'Consulta do Reel');
    code = status.status_code;
    if (code === 'ERROR' || code === 'EXPIRED') throw publishError('META_REFUSED', `O Instagram não processou o vídeo: ${status.status || code}`);
  }
  if (code !== 'FINISHED') throw publishError('META_TIMEOUT', 'O Instagram demorou demais para processar o vídeo; nada foi publicado.');
  let published;
  try { published = await call(fetcher, `${GRAPH}/${igUserId}/media_publish`, post(pageToken, { creation_id: container.id }, signal), 'Publicação no Instagram'); }
  catch (error) { throw !error.status || error.status >= 500 ? uncertain(error) : error; }
  return { state: 'sent', id: String(published.id || container.id), url: null };
}
