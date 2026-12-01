import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { DEFAULT_FACE_PROFILE, FACE_PROFILES } from './models.js';
import { execFile, spawn } from 'node:child_process';
import { access, lstat, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const runner = import.meta.url.startsWith('file:') ? path.join(path.dirname(fileURLToPath(import.meta.url)), 'engine.py') : path.join(process.cwd(), 'src/face-swap/engine.py');
const execute = promisify(execFile);
const environment = () => ({ ...process.env, OMP_NUM_THREADS: '1', HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1', OPENCV_LOG_LEVEL: 'ERROR' });
export const fail = (code, message) => Object.assign(new Error(message), { code });
export function faceProfile(id = DEFAULT_FACE_PROFILE) {
  const profile = FACE_PROFILES.find(item => item.id === id);
  if (!profile) throw fail('INVALID_MODEL', 'Escolha um modelo da lista.');
  return profile;
}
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
  constructor({ launch = spawn, platform = process.platform, sandbox = '/usr/bin/bwrap', probe = execute } = {}) {
    this.launch = launch; this.platform = platform; this.sandbox = sandbox; this.probe = probe;
    this.checks = new Map();
  }
  async #files(python, modelsDirectory, profile) {
    await access(absolute(python), constants.X_OK).catch(() => { throw fail('RUNTIME_MISSING', 'Prepare o ambiente Python do motor (NumPy, OpenCV e ONNX Runtime). Veja a documentação.'); });
    const directory = await realpath(absolute(modelsDirectory)).catch(() => { throw fail('MODELS_MISSING', 'A pasta de modelos do Content Lab está indisponível.'); });
    const files = [];
    for (const model of profile.models) {
      const file = path.join(directory, model.file);
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) throw fail('MODELS_MISSING', `Falta o arquivo ${model.file} na pasta de modelos do Content Lab.`);
      files.push({ file, info, model });
    }
    return { directory, files };
  }
  async #verify(files) {
    for (const { file, model } of files) {
      const hash = createHash('sha256'); for await (const chunk of createReadStream(file)) hash.update(chunk);
      if (hash.digest('hex') !== model.sha256) throw fail('MODEL_CHECKSUM', `O modelo ${model.file} não corresponde à versão licenciada e verificada.`);
    }
  }
  async #requireIsolation() {
    if (this.platform !== 'linux') throw fail('ISOLATION_UNAVAILABLE', 'O isolamento local deste motor está disponível no Linux.');
    await access(this.sandbox, constants.X_OK).catch(() => { throw fail('ISOLATION_UNAVAILABLE', 'Instale bubblewrap para bloquear a rede do processo.'); });
  }
  async inspect({ python, modelsDirectory, modelId }) {
    const { directory, files } = await this.#files(python, modelsDirectory, faceProfile(modelId));
    await this.#verify(files);
    await this.#requireIsolation();
    return { python, modelsDirectory: directory, version: 'contentlab-hyperswap-research-v2' };
  }
  #args(python, directory, profile, workspace) {
    return ['--unshare-net', '--unshare-pid', '--die-with-parent', '--new-session', '--bind', '/', '/', '--dev-bind', '/dev', '/dev', '--proc', '/proc', '--chdir', workspace,
      python, '-B', '-I', runner, '--models', directory, '--swapper', path.basename(profile.models[0].file, '.onnx'),
      ...(profile.occlusion ? ['--occlusion'] : []), ...(profile.cropSize ? ['--crop-size', String(profile.cropSize)] : [])];
  }
  async check({ python, modelsDirectory, modelId }) {
    const profile = faceProfile(modelId);
    const { directory, files } = await this.#files(python, modelsDirectory, profile);
    await this.#requireIsolation();
    const executable = await stat(python);
    const fingerprint = info => [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs];
    const key = JSON.stringify([python, directory, fingerprint(executable), ...files.map(({ info }) => fingerprint(info))]);
    const cached = this.checks.get(profile.id);
    if (cached?.key === key) return cached.pending;
    const pending = (async () => {
      await this.#verify(files);
      try {
        await this.probe(this.sandbox, [...this.#args(python, directory, profile, directory), '--check'], { timeout: 60_000, maxBuffer: 64 * 1024, env: environment() });
      } catch (error) {
        const stderr = String(error.stderr || '');
        if (error.code === 'EPERM' || error.code === 'EACCES' || /(?:^|\n)bwrap:/i.test(stderr)) {
          throw fail('ISOLATION_UNAVAILABLE', 'O bubblewrap não conseguiu iniciar o ambiente isolado do Content Lab. Confira a instalação e a permissão para criar namespaces no Linux.');
        }
        if (error.killed) throw fail('MODEL_TEST_TIMEOUT', 'O teste local levou mais de 60 segundos. Tente novamente quando o PC estiver livre.');
        const event = String(error.stdout || '').split('\n').reverse().find(line => line.startsWith('CONTENTLAB {"error":'));
        let detail = '';
        if (event) {
          try { detail = JSON.parse(event.slice(11)).error; } catch { /* saída incompleta */ }
        }
        if (/bad_alloc|out of memory|cannot allocate memory|failed to allocate memory|sem memória/i.test(`${detail} ${stderr}`)) {
          throw fail('MODEL_MEMORY', 'O runtime ficou sem memória no teste deste perfil. Libere memória e reabra a tela para conferir novamente.');
        }
        throw fail('MODEL_RUNTIME_UNAVAILABLE', detail || 'O teste local de inferência falhou. Confira a instalação do runtime do Content Lab.');
      }
      return { version: 'contentlab-hyperswap-research-v2' };
    })();
    this.checks.set(profile.id, { key, pending });
    try { return await pending; }
    catch (error) {
      if (this.checks.get(profile.id)?.pending === pending) this.checks.delete(profile.id);
      throw error;
    }
  }
  async run({ runtime, source, target, output, workspace, signal, progress }) {
    const { python, modelsDirectory } = await this.inspect(runtime);
    const args = [...this.#args(python, modelsDirectory, faceProfile(runtime.modelId), workspace), '--source', source, '--target', target, '--output', output, '--workspace', workspace];
    let metrics = null; const stages = new Set();
    await new Promise((resolve, reject) => {
      if (signal.aborted) { reject(fail('CANCELLED', 'Cancelado')); return; }
      const child = this.launch(this.sandbox, args, { cwd: workspace, shell: false, detached: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: environment() });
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
            try {
              const event = JSON.parse(line.slice(11));
              if (event.stage) stages.add(event.stage);
              if (event.metrics) metrics = { frames: event.metrics.frames, facesComposited: event.metrics.facesComposited, audio: event.metrics.audio, fps: event.metrics.fps, provider: event.metrics.provider };
              if (event.phase) progress({ phase: String(event.phase).slice(0, 160), stage: event.stage || 'preparing', done: Number.isFinite(event.done) ? event.done : 0, total: Number.isFinite(event.total) && event.total > 0 ? event.total : null });
              if (event.error) lastError = String(event.error).slice(0, 300);
            } catch { /* unrelated log */ }
          }
        }
      };
      child.stdout.on('data', consume); child.stderr.on('data', consume);
      const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
      child.once('error', error => { cleanup(); reject(fail('FACE_ENGINE_PROCESS', `Não foi possível iniciar o processo isolado: ${error.code || 'erro local'}`)); });
      child.once('close', code => { consume('\n'); cleanup(); if (signal.aborted) reject(fail('CANCELLED', 'Cancelado')); else if (code === 0) resolve(); else reject(fail('FACE_ENGINE_PROCESS', lastError || 'O motor não concluiu. Confira o runtime Python, os modelos locais e a permissão do bubblewrap. Nenhum download foi iniciado.')); });
    });
    const info = await lstat(output);
    if (!info.isFile() || info.size === 0) throw fail('OUTPUT_MISSING', 'O processo não produziu um vídeo válido.');
    return { output, metrics: metrics ? { ...metrics, stages: [...stages] } : null };
  }
}
