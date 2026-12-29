import { readFile, mkdir, rename, rm, writeFile, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { measureAudio, toWav } from './narration-service.js';
import { OMNIVOICE_VERSION, OMNIVOICE_MODEL, OMNIVOICE_PRESET, OMNIVOICE_REFERENCE_MAX, voiceIdentity } from '../core/voice-modes.js';

const exec = promisify(execFile);
const QUANT = 'omnivoice-base-Q8_0.gguf';
const MAX_BYTES = 100 * 1024 ** 2;
const MISSING = { missing: ['omnivoice-gguf'] };
const fail = (message, code = 'OMNIVOICE_UNAVAILABLE', details) => Object.assign(new Error(message), { code, ...(details ? { details } : {}) });

/** Only the official local VoiceStudio HTTP interface. No configurable host, redirects,
 *  cloud API or automatic weight/license changes. Do not copy the AGPL server code. */
export class OmniVoiceConnection {
  constructor({ port = 3900, fetchImpl = fetch } = {}) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw fail('Porta local inválida.');
    this.baseUrl = `http://127.0.0.1:${port}`;
    this.fetch = fetchImpl;
  }

  async request(route, options = {}) {
    const { timeout = 5000, signal, ...request } = options;
    const deadline = AbortSignal.timeout(timeout);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    return this.fetch(this.baseUrl + route, { ...request, redirect: 'error', signal: combined });
  }

  async json(route) {
    const response = await this.request(route);
    if (!response.ok) throw fail(`VoiceStudio recusou a verificação (${response.status}).`);
    return response.json();
  }

  async inspect() {
    try {
      const health = await this.json('/health');
      if (health.status !== 'ok' || health.version !== OMNIVOICE_VERSION) throw fail(`Use VoiceStudio ${OMNIVOICE_VERSION} (versão do teste aprovado), com configuração concluída.`);
      const [quant, licence, analytics, diagnostics, sync, compute] = await Promise.all([
        this.json('/engines/omnivoice-gguf/quants'),
        this.json('/models/licenses/acceptance/Serveurperso/OmniVoice-GGUF'),
        this.json('/api/settings/analytics'),
        this.json('/api/settings/diagnostics'),
        this.json('/api/cloud-sync/status'),
        this.json('/api/settings/compute-device'),
      ]);
      if (analytics.enabled !== false || diagnostics.enabled !== false || sync.enabled !== false || sync.running !== false) throw fail('Desative a sincronização na nuvem, a telemetria e os relatórios de diagnóstico no VoiceStudio antes de usar referências/roteiros privados.');
      if (!licence.accepted) throw fail('Leia e aceite os termos do OmniVoice GGUF e do tokenizer no VoiceStudio, apenas para testes privados não comerciais.');
      const installed = quant.options?.find(item => item.quant === QUANT && item.installed);
      if (!quant.runtime?.ready || !installed || quant.selection_valid !== true || quant.selected !== QUANT || quant.in_use !== QUANT || !['settings', 'env'].includes(quant.selection_source)) {
        throw fail('No VoiceStudio, selecione OmniVoice GGUF, fixe Q8_0 (não Auto), baixe ambas as partes e confira a instalação. Não trocamos a precisão automaticamente.');
      }
      return { ready: true, version: health.version, model: OMNIVOICE_MODEL, quant: 'Q8_0', compute: compute.value, device: compute.value === 'cpu' ? 'cpu' : 'auto', issues: [] };
    } catch (error) {
      const issue = error.code === 'OMNIVOICE_UNAVAILABLE' ? error.message : 'VoiceStudio local indisponível. Inicie o serviço pelo botão de conexão; confira porta, versão e dependências.';
      return { ready: false, model: OMNIVOICE_MODEL, issues: [issue] };
    }
  }
}

/** Explicit local CLI start, no new installation and no window required on supported desktops. */
export async function startLocalVoiceStudio({ platform = process.platform, env = process.env, port = 3900, run = exec } = {}) {
  const standard = platform === 'win32' && env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Programs', 'VoiceStudio', 'resources', 'cli', 'voicestudio.exe') : null;
  // Official Windows CLI lives in the installed app. Linux/macOS official installer exposes voicestudio on PATH.
  const command = standard && (await stat(standard).catch(() => null))?.isFile() ? standard : 'voicestudio';
  try { await run(command, ['--timeout', '60', 'engines', 'quants', 'list'], { timeout: 90_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true }); }
  catch { /* inspection provides an actionable error, never executes arbitrary configured commands */ }
  return new OmniVoiceConnection({ port }).inspect();
}

/** Same request as the successful VoiceStudio CLI audition: GGUF Q8_0, seed 42,
 *  speed 1, 32 steps, prompt denoising + default preprocessing, broadcast DSP.
 *  VoiceStudio handles chunking, synthesis, mastering and CPU fallback on its
 *  own local engine. Content Lab retains the queue, profile, audio and cache. */
export class OmniVoiceVoice {
  constructor({ settings, connection = new OmniVoiceConnection({ port: settings?.port ?? 3900 }), tools = { ffmpeg:'ffmpeg', ffprobe:'ffprobe' }, planner, onMeasured = async () => {} } = {}) {
    this.settings = settings; this.connection = connection; this.tools = tools; this.planner = planner; this.onMeasured = onMeasured;
    this.model = voiceIdentity(settings);
  }

  async diagnose() { return this.connection.inspect(); }

  async generate({ text, profile, output, signal }) {
    if (this.settings?.privateTest !== true) throw fail('OmniVoice Q8 só está habilitado para testes privados não comerciais; confirme em Configurações.', 'OMNIVOICE_TEST_ONLY');
    if (!String(text || '').trim()) throw fail('Texto vazio');
    const design = profile?.id === OMNIVOICE_PRESET.id && profile?.kind === 'design';
    if (!design && (!profile?.consent?.granted || !profile?.consent?.holder)) throw fail('Consentimento explícito do titular da voz obrigatório.', 'CONSENT_REQUIRED');
    if (!design && !String(profile.referenceText || '').trim()) throw fail('A transcrição exata da referência é obrigatória.', 'REFERENCE_TEXT_REQUIRED');
    // Inspect actual file rather than trusting a stale duration in the profile JSON.
    if (!design) {
      const measures = await measureAudio(this.tools, profile.samplePath);
      if (measures.durationSeconds < 3 || measures.durationSeconds > OMNIVOICE_REFERENCE_MAX + 0.01) {
        throw fail('OmniVoice precisa de referência de 3–20 s com transcrição correspondente. Selecione explicitamente um trecho limpo (ideal 3–10 s) da gravação maior em Minha voz.', 'OMNIVOICE_REFERENCE_LENGTH');
      }
      if (measures.integratedLufs === null || measures.integratedLufs < -50) throw fail('Referência sem fala audível.', 'OMNIVOICE_REFERENCE_LENGTH');
    }
    const status = await this.diagnose();
    if (!status.ready) throw fail(status.issues.join(' '), 'DEPENDENCY_MISSING', MISSING);
    const plan = await this.planner();
    if (plan.status !== 'ready') throw fail(plan.reasons.join(' ') || 'Recursos insuficientes.', plan.status === 'unsupported' ? 'HARDWARE_UNSUPPORTED' : 'NEEDS_FREE_MEMORY', { plan });
    signal?.throwIfAborted();
    const form = new FormData();
    for (const [key, value] of Object.entries({
      text, engine: 'omnivoice-gguf', language: this.settings.language === 'English' ? 'English' : 'Portuguese',
      seed: 42, speed: 1, num_step: 32, denoise: true, postprocess_output: true,
      effect_preset: 'broadcast', wav_bits: 16, max_chunk_chars: 800, crossfade_ms: 50,
    })) form.set(key, String(value));
    if (design) form.set('instruct', OMNIVOICE_PRESET.instruct);
    else {
      const bytes = await readFile(profile.samplePath);
      if (bytes.length > MAX_BYTES) throw fail('Referência longa demais.');
      form.set('ref_audio', new Blob([bytes], { type:'audio/wav' }), 'reference.wav');
      form.set('ref_text', profile.referenceText);
    }
    const target = path.resolve(output);
    const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.wav`);
    await mkdir(path.dirname(target), { recursive: true });
    const converted = temp + '.48k.wav';
    const started = Date.now();
    try {
      const response = await this.connection.request('/generate', { method:'POST', body:form, signal, timeout: 6 * 60 * 60_000 });
      if (!response.ok) {
        // Do not echo text/transcripts or local paths included in upstream errors.
        const detail = await response.json().catch(() => ({}));
        if (/mask tokens|maskgit|gpu|vulkan/i.test(JSON.stringify(detail))) throw fail('VoiceStudio não conseguiu concluir a síntese no dispositivo atual. Fixe CPU no VoiceStudio, mantenha Q8_0 e tente novamente; não trocamos os pesos.', 'OMNIVOICE_CPU_RETRY');
        throw fail(`VoiceStudio recusou a geração (${response.status}). Confira os termos, a referência e o console local.`, 'OMNIVOICE_GENERATION_FAILED');
      }
      if (!response.headers.get('content-type')?.startsWith('audio/wav') || !response.body) throw fail('O motor não devolveu WAV.', 'OMNIVOICE_GENERATION_FAILED');
      if (Number(response.headers.get('x-omnivoice-dropped-chunks') || 0) > 0) throw fail('Uma parte do texto não foi sintetizada; áudio parcial descartado.', 'OMNIVOICE_GENERATION_FAILED');
      if (response.headers.get('x-seed') !== '42') throw fail('O motor não confirmou seed 42; áudio não reutilizado.', 'OMNIVOICE_GENERATION_FAILED');
      const declared = Number(response.headers.get('content-length') || 0);
      if (declared > MAX_BYTES) throw fail('O WAV devolvido é grande demais.', 'OMNIVOICE_GENERATION_FAILED');
      const chunks = [];
      let total = 0;
      for await (const bytes of response.body) {
        signal?.throwIfAborted();
        total += bytes.byteLength;
        if (total > MAX_BYTES) throw fail('O WAV devolvido é grande demais.', 'OMNIVOICE_GENERATION_FAILED');
        chunks.push(Buffer.from(bytes));
      }
      await writeFile(temp, Buffer.concat(chunks), { mode:0o600 });
      const measured = await measureAudio(this.tools, temp);
      if (measured.durationSeconds <= .05 || measured.sampleRate !== 24000 || measured.channels !== 1 || !measured.container?.includes('wav')) throw fail('OmniVoice não devolveu o WAV 24 kHz mono esperado.', 'OMNIVOICE_GENERATION_FAILED');
      // If the owner changed the quant or disabled the private setup while the request was running, do not cache it.
      const after = await this.diagnose();
      if (!after.ready || after.compute !== status.compute) throw fail('Configuração do VoiceStudio mudou durante a síntese. Refaça a geração.', 'OMNIVOICE_GENERATION_FAILED');
      signal?.throwIfAborted();
      // Content Lab's takes/clips contract is 48 kHz mono. Convert sample rate only:
      // preserve VoiceStudio broadcast output (no second gain/normalization/filters).
      await toWav(this.tools.ffmpeg, temp, converted, { signal });
      signal?.throwIfAborted();
      await rename(converted, target);
      const seconds = (Date.now()-started)/1000;
      const device = response.headers.get('x-omnivoice-routing') === 'cpu_fallback' || status.device === 'cpu' ? 'cpu' : 'auto';
      await this.onMeasured({ device, realtimeFactor: seconds / measured.durationSeconds });
      return { path: target, model: this.model, device, seconds, audioSeconds: measured.durationSeconds };
    } catch (error) {
      if (signal?.aborted) throw fail('Geração de voz cancelada', 'CANCELLED');
      throw error;
    } finally { await Promise.all([temp, converted].map(file=>rm(file,{force:true}))); }
  }
}
