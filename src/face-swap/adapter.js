import { spawn } from 'node:child_process';
import { access, lstat, readFile, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const runner = import.meta.url.startsWith('file:') ? path.join(path.dirname(fileURLToPath(import.meta.url)), 'runner.py') : path.join(process.cwd(), 'src/face-swap/runner.py');
export const fail = (code, message) => Object.assign(new Error(message), { code });
export function absolute(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.startsWith('//') || /[\0\r\n]/.test(value)) throw fail('INVALID_PATH', 'Escolha um caminho local absoluto.');
  return value;
}
export async function localFile(value, extensions) {
  const resolved = await realpath(absolute(value));
  if (!(await stat(resolved)).isFile() || !extensions.includes(path.extname(resolved).toLowerCase())) throw fail('INVALID_MEDIA', 'Formato ou arquivo local inválido.');
  await access(resolved, constants.R_OK); return resolved;
}

/** Never launches Python to inspect an installation. No install/download actions. */
export class FaceFusionAdapter {
  constructor({ launch = spawn, platform = process.platform, sandbox = '/usr/bin/bwrap' } = {}) { this.launch = launch; this.platform = platform; this.sandbox = sandbox; }
  async inspect(installation) {
    const root = await realpath(absolute(installation));
    const metadata = await readFile(path.join(root, 'facefusion/metadata.py'), 'utf8');
    if (!/['"]version['"]\s*:\s*['"]3\.9\.2['"]/.test(metadata)) throw fail('FACEFUSION_VERSION', 'O adaptador exige FaceFusion 3.9.2.');
    const python = path.join(root, '.venv', 'bin', 'python');
    await access(python, constants.X_OK);
    if (this.platform !== 'linux') throw fail('ISOLATION_UNAVAILABLE', 'O isolamento local desta integração está disponível no Linux.');
    await access(this.sandbox, constants.X_OK).catch(() => { throw fail('ISOLATION_UNAVAILABLE', 'Instale bubblewrap para bloquear a rede do processo.'); });
    return { root, python, version: '3.9.2' };
  }
  async run({ installation, source, target, output, workspace, signal, progress }) {
    const { root, python } = await this.inspect(installation);
    const args = ['--unshare-net', '--unshare-pid', '--die-with-parent', '--new-session', '--bind', '/', '/', '--dev-bind', '/dev', '/dev', '--proc', '/proc', '--chdir', root,
      python, runner, root, source, target, output, workspace];
    await new Promise((resolve, reject) => {
      if (signal.aborted) { reject(fail('CANCELLED', 'Cancelado')); return; }
      const child = this.launch(this.sandbox, args, { cwd: root, shell: false, detached: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, OMP_NUM_THREADS: '1', HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1', GRADIO_ANALYTICS_ENABLED: 'False' } });
      let timer; let buffer = ''; let lastError = '';
      const kill = kind => { try { process.kill(-child.pid, kind); } catch { child.kill(kind); } };
      const abort = () => { kill('SIGTERM'); timer = setTimeout(() => kill('SIGKILL'), 2000); timer.unref?.(); };
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      const consume = chunk => {
        // Bounded incremental log parsing; do not expose third-party logs or paths.
        buffer = (buffer + String(chunk)).slice(-8192);
        const lines = buffer.split(/[\r\n]/); buffer = lines.pop();
        for (const line of lines) {
          if (line.startsWith('CONTENTLAB ')) {
            try { const event = JSON.parse(line.slice(11)); if (event.phase) progress({ phase: String(event.phase).slice(0, 160), done: 0, total: null }); if (event.error) lastError = String(event.error).slice(0, 250); } catch { /* unrelated log */ }
          }
          const match = line.match(/\b(\d{1,3})%/); if (match) progress({ phase: 'Processando etapa do vídeo', done: Math.min(100, Number(match[1])), total: 100 });
        }
      };
      child.stdout.on('data', consume); child.stderr.on('data', consume);
      const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
      child.once('error', error => { cleanup(); reject(fail('FACEFUSION_PROCESS', `Não foi possível iniciar o processo isolado: ${error.code || 'erro local'}`)); });
      child.once('close', code => { consume('\n'); cleanup(); if (signal.aborted) reject(fail('CANCELLED', 'Cancelado')); else if (code === 0) resolve(); else reject(fail('FACEFUSION_PROCESS', lastError || 'FaceFusion não concluiu. Confira modelos locais, dependências e permissão do bubblewrap. Nenhum download foi iniciado.')); });
    });
    const info = await lstat(output);
    if (!info.isFile() || info.size === 0) throw fail('OUTPUT_MISSING', 'O processo não produziu um vídeo válido.');
    return { output };
  }
}
