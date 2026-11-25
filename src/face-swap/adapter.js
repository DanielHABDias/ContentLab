import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { FACE_MODELS } from './models.js';
import { spawn } from 'node:child_process';
import { access, lstat, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const runner = import.meta.url.startsWith('file:') ? path.join(path.dirname(fileURLToPath(import.meta.url)), 'engine.py') : path.join(process.cwd(), 'src/face-swap/engine.py');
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

/** Standalone Python runtime. Inspection never imports or runs FaceFusion. */
export class FaceSwapEngine {
  constructor({ launch = spawn, platform = process.platform, sandbox = '/usr/bin/bwrap' } = {}) { this.launch = launch; this.platform = platform; this.sandbox = sandbox; }
  async inspect({ python, modelsDirectory }) {
    await access(absolute(python), constants.X_OK).catch(() => { throw fail('RUNTIME_MISSING', 'Prepare o ambiente Python do motor (NumPy, OpenCV e ONNX Runtime). Veja a documentação.'); });
    const directory = await realpath(absolute(modelsDirectory)).catch(() => { throw fail('MODELS_MISSING', 'Selecione a pasta com os modelos HyperSwap, ArcFace e dependências do perfil de pesquisa. Nenhum download será feito.'); });
    for (const model of FACE_MODELS) {
      const file = path.join(directory, model.file);
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) throw fail('MODELS_MISSING', `Modelo local ausente: ${model.file} (${model.license}).`);
      const hash = createHash('sha256'); for await (const chunk of createReadStream(file)) hash.update(chunk);
      if (hash.digest('hex') !== model.sha256) throw fail('MODEL_CHECKSUM', `O modelo ${model.file} não corresponde à versão licenciada e verificada.`);
    }
    if (this.platform !== 'linux') throw fail('ISOLATION_UNAVAILABLE', 'O isolamento local deste motor está disponível no Linux.');
    await access(this.sandbox, constants.X_OK).catch(() => { throw fail('ISOLATION_UNAVAILABLE', 'Instale bubblewrap para bloquear a rede do processo.'); });
    return { python, modelsDirectory: directory, version: 'contentlab-hyperswap-research-v1' };
  }
  async run({ runtime, source, target, output, workspace, signal, progress }) {
    const { python, modelsDirectory } = await this.inspect(runtime);
    const args = ['--unshare-net', '--unshare-pid', '--die-with-parent', '--new-session', '--bind', '/', '/', '--dev-bind', '/dev', '/dev', '--proc', '/proc', '--chdir', workspace,
      python, '-B', '-I', runner, '--models', modelsDirectory, '--source', source, '--target', target, '--output', output, '--workspace', workspace];
    let metrics = null; const stages = new Set();
    await new Promise((resolve, reject) => {
      if (signal.aborted) { reject(fail('CANCELLED', 'Cancelado')); return; }
      const child = this.launch(this.sandbox, args, { cwd: workspace, shell: false, detached: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, OMP_NUM_THREADS: '1', HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1', OPENCV_LOG_LEVEL: 'ERROR' } });
      let timer; let buffer = ''; let lastError = ''; let lastCode = 'FACE_ENGINE_PROCESS';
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
            try {
              const event = JSON.parse(line.slice(11));
              if (event.stage) stages.add(event.stage);
              if (event.metrics) metrics = { frames: event.metrics.frames, facesComposited: event.metrics.facesComposited, audio: event.metrics.audio, fps: event.metrics.fps, provider: event.metrics.provider, contentAnalysis: event.metrics.contentAnalysis };
              if (event.phase) progress({ phase: String(event.phase).slice(0, 160), stage: event.stage || 'preparing', done: Number.isFinite(event.done) ? event.done : 0, total: Number.isFinite(event.total) && event.total > 0 ? event.total : null });
              if (event.code === 'CONTENT_CHECK_FLAGGED') lastCode = event.code;
              if (event.error) lastError = String(event.error).slice(0, 300);
            } catch { /* unrelated log */ }
          }
        }
      };
      child.stdout.on('data', consume); child.stderr.on('data', consume);
      const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
      child.once('error', error => { cleanup(); reject(fail('FACE_ENGINE_PROCESS', `Não foi possível iniciar o processo isolado: ${error.code || 'erro local'}`)); });
      child.once('close', code => { consume('\n'); cleanup(); if (signal.aborted) reject(fail('CANCELLED', 'Cancelado')); else if (code === 0) resolve(); else reject(fail(lastCode, lastError || 'O motor não concluiu. Confira o runtime Python, os modelos locais e a permissão do bubblewrap. Nenhum download foi iniciado.')); });
    });
    const info = await lstat(output);
    if (!info.isFile() || info.size === 0) throw fail('OUTPUT_MISSING', 'O processo não produziu um vídeo válido.');
    return { output, metrics: metrics ? { ...metrics, stages: [...stages] } : null };
  }
}
