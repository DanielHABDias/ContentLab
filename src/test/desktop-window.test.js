// @vitest-environment node
import { test, expect } from 'vitest';
import { createServer } from 'node:http';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openDesktopWindow } from '../../scripts/desktop-window.mjs';

test('launcher só aceita a origem local configurada', async () => {
  await expect(openDesktopWindow('https://example.org/')).rejects.toThrow(/local/);
});

test.skipIf(process.env.CONTENTLAB_NATIVE_SMOKE !== '1')('WebView nativa executa JS e preserva o link de projeto', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-window-'));
  let loaded;
  const done = new Promise(resolve => { loaded = resolve; });
  const server = createServer((req, res) => {
    process.stderr.write(`[servidor] ${req.url}\n`);
    if (req.url === '/loaded') loaded();
    res.setHeader('content-type', 'text/html');
    res.end("<script>if(new URLSearchParams(location.search).get('project')==='meu projeto')fetch('/loaded')</script>");
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const port = server.address().port;
  const child = fork('scripts/desktop-window.mjs', ['http://127.0.0.1:' + port + '/?project=meu%20projeto'], {
    execArgv: [], env: { ...process.env, CONTENTLAB_DATA_DIR: root, CONTENTLAB_PORT: String(port), CONTENTLAB_WEBVIEW_DEBUG: '1' }, stdio: ['ignore','ignore','inherit','ipc'],
  });
  let timer;
  try {
    const [message] = await Promise.race([once(child, 'message'), once(child, 'exit').then(() => { throw Error('Janela encerrada'); }), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Sem resposta da janela')), 25000); })]);
    expect(message).toEqual({ready:true});
    await Promise.race([done,new Promise((_, reject) => { clearTimeout(timer); timer = setTimeout(() => reject(Error('Página não executou')), 5000); })]);
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) { const exit = once(child,'exit'); child.kill(); await exit; }
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:200});
  }
},35000);
