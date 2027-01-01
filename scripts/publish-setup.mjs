// Conecta as contas de publicação sem passar segredos pela conversa com a IA.
//   node scripts/publish-setup.mjs youtube <cliente-oauth.json>
//   node scripts/publish-setup.mjs meta <meta.json>      ({"pageId":"","pageToken":"","igUserId":"opcional"})
//   node scripts/publish-setup.mjs tiktok [--auto-post | --conferir]
//   node scripts/publish-setup.mjs status
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { accountStatus, connectMeta, readTikTok, tiktokProfile, writeTikTok, youtubeAuth } from '../src/publish/accounts.js';
import { loginTikTok } from '../src/publish/tiktok.js';
import { serverRoots } from '../src/server/app-paths.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { dataDirectory } = serverRoots({ repositoryRoot });
const [command, argument] = process.argv.slice(2);

try {
  if (command === 'youtube') {
    const auth = youtubeAuth(dataDirectory);
    if (argument) await auth.configure(await readFile(argument, 'utf8'));
    const { url } = await auth.authorize();
    console.log(`Abra este endereço no navegador e autorize:\n${url}`);
    const wait = setInterval(async () => {
      if (auth.pending) return;
      clearInterval(wait);
      console.log(auth.lastError ? `Falhou: ${auth.lastError}` : 'YouTube conectado.');
    }, 500);
  } else if (command === 'meta' && argument) {
    console.log(await connectMeta(dataDirectory, JSON.parse(await readFile(argument, 'utf8'))));
    console.log('Conectado. Apague o arquivo com o token.');
  } else if (command === 'tiktok') {
    const current = await readTikTok(dataDirectory) ?? {};
    if (argument === '--auto-post' || argument === '--conferir') await writeTikTok(dataDirectory, { ...current, autoPost: argument === '--auto-post' });
    else {
      console.log('Entre na sua conta na janela que vai abrir.');
      await loginTikTok(tiktokProfile(dataDirectory));
      await writeTikTok(dataDirectory, { ...current, loggedIn: true });
    }
    console.log(await accountStatus(dataDirectory).then(value => value.tiktok));
  } else if (command === 'status') console.log(await accountStatus(dataDirectory));
  else console.log('Uso: publish-setup.mjs youtube <json> | meta <json> | tiktok [--auto-post|--conferir] | status');
} catch (error) { console.error(error.message); process.exitCode = 1; }
