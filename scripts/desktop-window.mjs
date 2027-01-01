import { fork, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { serverRoots } from '../src/server/app-paths.js';

const file = fileURLToPath(import.meta.url);
const origin = new URL('http://127.0.0.1:' + Number(process.env.CONTENTLAB_PORT || 4173)).origin;
const local = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' && url.origin === origin && !url.username && !url.password;
  } catch { return false; }
};
const hint = process.platform === 'linux'
  ? 'Confira sessão gráfica, WebKitGTK 4.1 e glibc 2.39 ou posterior.'
  : 'Confira a WebView do sistema (WebView2 no Windows).';

export async function openDesktopWindow(url) {
  if (!local(url)) throw new Error('A janela exige o endereço local do Content Lab.');
  const child = fork(file, [String(url)], { detached: true, windowsHide: true, execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.kill(); reject(new Error('Tempo de abertura esgotado.')); }, 30000);
      child.once('message', result => { clearTimeout(timer); result.ready ? resolve() : reject(new Error(result.error)); });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', () => { clearTimeout(timer); reject(new Error('A janela foi encerrada durante a abertura.')); });
    });
  } catch (error) {
    throw Object.assign(new Error('Janela indisponível. ' + hint + ' ' + error.message), { code: 'DESKTOP_UNAVAILABLE' });
  } finally {
    if (child.connected) child.disconnect();
    child.unref();
  }
}

const trace = (...parts) => { if (process.env.CONTENTLAB_WEBVIEW_DEBUG === '1') process.stderr.write(`[janela] ${parts.join(' ')}\n`); };

async function show(url) {
  if (!local(url)) throw new Error('Endereço inválido.');
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) throw new Error('Sessão sem display.');
  const { Application } = (await import('@webviewjs/webview')).default;
  const app = new Application();
  const { dataDirectory } = serverRoots({ repositoryRoot: path.resolve(path.dirname(file), '..') });
  const data = path.join(dataDirectory, 'webview');
  await mkdir(data, { recursive: true });
  const webContext = app.createWebContext({ dataDirectory: data });
  // No Windows os eventos page-load da biblioteca às vezes não chegam, mesmo com a página aberta.
  // A navegação local aceita serve de prova reserva, para o lançador não fechar uma janela boa.
  let reported = false, fallback;
  const ready = () => {
    clearTimeout(fallback);
    if (reported || !process.connected) return;
    reported = true;
    process.send({ ready: true });
  };
  function createWindow(target, main) {
    const win = app.createBrowserWindow({ title: 'Content Lab', width: 1200, height: 800 });
    const view = win.createWebview({
      webContext, enableDevtools: false, enableDragRegionHelpers: false,
      navigationHandler: link => {
        trace('navegação', link, local(link));
        if (main && local(link) && !reported) fallback ??= setTimeout(() => { trace('sem evento de carga'); ready(); }, 5000);
        return local(link);
      },
      newWindowHandler: ({ url: link }) => {
        if (local(link)) setImmediate(() => createWindow(link, false));
        else if (/^https?:\/\//i.test(link)) {
          const opener = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
          const child = spawn(opener, [link], { stdio: 'ignore', detached: true });
          child.on('error', () => {}); child.unref();
        }
        return false;
      },
      permissionHandler: permission => {
        if (permission !== 'microphone' || process.platform !== 'linux') return 'default';
        const result = spawnSync('zenity', ['--question', '--title=Content Lab', '--text=Permitir o uso do microfone para gravar a narração?']);
        return result.status === 0 ? 'allow' : 'deny';
      },
    });
    if (main) {
      view.on('page-load-started', event => trace('início', event.url));
      view.on('page-load-finished', event => {
        trace('fim', event.url);
        if (local(event.url)) ready();
      });
      win.on('close', () => app.exit());
    }
    view.loadUrl(target);
    trace('loadUrl', target);
  }
  createWindow(url, true);
  app.run();
  trace('run');
}

if (process.argv[1] && path.relative(file, process.argv[1]) === '') {
  try { await show(process.argv[2]); }
  catch (error) { process.send?.({ error: String(error.message).split('\n')[0] }); process.exitCode = 1; }
}
