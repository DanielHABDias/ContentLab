// Credenciais de publicação ficam só na pasta de dados do app, fora dos projetos e do repositório.
import path from 'node:path';
import { GoogleAuth, readPrivate, writePrivate } from '../integrations/google-auth.js';
import { publishError } from './errors.js';

export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
export const GRAPH = 'https://graph.facebook.com/v25.0';

export const publishFolder = dataDirectory => path.join(path.resolve(dataDirectory), 'publish');
export const youtubeAuth = (dataDirectory, options) => new GoogleAuth(path.join(publishFolder(dataDirectory), 'youtube'), { ...options, scope: YOUTUBE_SCOPE });
export const tiktokProfile = dataDirectory => path.join(publishFolder(dataDirectory), 'tiktok-perfil');
const file = (dataDirectory, name) => path.join(publishFolder(dataDirectory), `${name}.json`);

export const readMeta = dataDirectory => readPrivate(file(dataDirectory, 'meta'), null);
export const readTikTok = dataDirectory => readPrivate(file(dataDirectory, 'tiktok'), null);
export const writeTikTok = (dataDirectory, value) => writePrivate(file(dataDirectory, 'tiktok'), value);

/** Confere o token de página antes de guardar e descobre o Instagram ligado à página. */
export async function connectMeta(dataDirectory, { pageId, pageToken, igUserId }, fetcher = fetch) {
  if (!/^\d+$/.test(String(pageId || '')) || !pageToken) throw publishError('INVALID_INPUT', 'Informe pageId (número da Página) e pageToken (token de acesso da Página).');
  const response = await fetcher(`${GRAPH}/${pageId}?fields=name,instagram_business_account`, { headers: { authorization: `Bearer ${pageToken}` }, signal: AbortSignal.timeout(30000) });
  const page = await response.json().catch(() => ({}));
  if (!response.ok) throw publishError('META_REFUSED', `A Meta recusou a conexão: ${page.error?.message || response.status}`);
  const meta = { pageId: String(pageId), pageToken, pageName: page.name || '', igUserId: String(igUserId || page.instagram_business_account?.id || '') };
  await writePrivate(file(dataDirectory, 'meta'), meta);
  return { pageName: meta.pageName, instagram: Boolean(meta.igUserId) };
}

/** Estado das contas, sem nenhum segredo. */
export async function accountStatus(dataDirectory) {
  const [youtube, meta, tiktok] = await Promise.all([youtubeAuth(dataDirectory).status(), readMeta(dataDirectory), readTikTok(dataDirectory)]);
  return {
    youtube: { ready: youtube.connected },
    facebook: { ready: Boolean(meta?.pageToken), page: meta?.pageName || null },
    instagram: { ready: Boolean(meta?.pageToken && meta.igUserId) },
    tiktok: { ready: Boolean(tiktok?.loggedIn), autoPost: Boolean(tiktok?.autoPost) },
  };
}
