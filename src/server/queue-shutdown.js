import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { performance } from 'node:perf_hooks';
import path from 'node:path';

const execute = promisify(execFile);
export const QUEUE_SHUTDOWN_DELAY_MS = 5 * 60_000;

/** A solicitação é feita só no fim da contagem, sem forçar o fechamento de outros apps. */
export function systemPowerOff({ platform = process.platform, run = execute, systemRoot = process.env.SystemRoot || 'C:\\Windows' } = {}) {
  const options = { timeout: 15_000, windowsHide: true };
  if (platform === 'win32') return run(path.win32.join(systemRoot, 'System32', 'shutdown.exe'), ['/s', '/t', '0'], options);
  if (platform === 'linux') return run('/usr/bin/systemctl', ['--no-ask-password', '--check-inhibitors=yes', 'poweroff'], options);
  throw new Error('Desligamento automático indisponível neste sistema.');
}

/** Opção efêmera da sessão; o relógio monotônico evita antecipação por ajuste do horário. */
export class QueueShutdown {
  constructor({ scheduler, isBusy = () => false, requestBusy = () => false, flush = async () => {},
    powerOff = systemPowerOff, platform = process.platform, now = () => performance.now(),
    delayMs = QUEUE_SHUTDOWN_DELAY_MS, pollMs = 1000 } = {}) {
    this.scheduler = scheduler; this.isBusy = isBusy; this.requestBusy = requestBusy; this.flush = flush;
    this.powerOff = powerOff; this.now = now; this.delayMs = delayMs; this.pollMs = pollMs;
    this.supported = ['linux', 'win32'].includes(platform);
    this.enabled = false; this.seenWork = false; this.deadline = null; this.timer = null;
    this.reason = null; this.generation = 0; this.verifying = false; this.requesting = false; this.disposed = false;
    this.unsubscribe = scheduler.subscribe(event => this.#onWork(event));
  }

  status() {
    return {
      enabled: this.enabled, supported: this.supported,
      phase: !this.enabled ? 'off' : this.verifying ? 'verifying' : this.deadline !== null ? 'countdown' : this.seenWork ? 'working' : 'waiting',
      remainingSeconds: this.deadline === null ? null : Math.max(0, Math.ceil((this.deadline - this.now()) / 1000)),
      reason: this.reason,
    };
  }

  setEnabled(enabled) {
    if (typeof enabled !== 'boolean') throw new Error('Informe se o desligamento deve ser ativado.');
    if (!enabled) { this.cancel(); return this.status(); }
    if (!this.supported) throw new Error('Desligamento automático indisponível neste sistema.');
    if (this.disposed || this.requesting) throw new Error('Desligamento já em andamento.');
    if (!this.enabled) {
      this.enabled = true; this.reason = null; this.seenWork = Boolean(this.scheduler.active);
      this.generation += 1; this.#schedule(0);
    }
    return this.status();
  }

  cancel(reason = null) {
    this.enabled = false; this.seenWork = false; this.deadline = null; this.reason = reason;
    this.generation += 1;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  dispose() { this.disposed = true; this.cancel(); this.unsubscribe(); }

  #onWork(event) {
    if (!this.enabled) return;
    if (event.type === 'settled' && !event.success) {
      this.cancel('Desligamento cancelado: um trabalho falhou ou foi cancelado.');
      return;
    }
    if (event.type === 'queued' || event.type === 'started') {
      if (event.type === 'started') this.seenWork = true;
      this.deadline = null; this.generation += 1;
    }
    this.#schedule(0);
  }

  #busy() { return Boolean(this.scheduler.active || this.scheduler.pending.length || this.scheduler.paused || this.isBusy()); }

  #schedule(ms = this.pollMs) {
    if (!this.enabled || this.timer !== null || this.verifying) return;
    this.timer = setTimeout(() => { this.timer = null; void this.#check(); }, ms);
    this.timer.unref?.();
  }

  async #check() {
    if (!this.enabled || this.verifying) return;
    const generation = this.generation;
    try {
      if (this.#busy() || !this.seenWork) { this.deadline = null; return; }
      if (this.deadline === null) this.deadline = this.now() + this.delayMs;
      if (this.now() < this.deadline || this.requestBusy()) return;
      this.verifying = true;
      await this.flush();
      if (!this.enabled || generation !== this.generation) return;
      if (this.#busy()) { this.deadline = null; return; }
      if (this.requestBusy()) return;
      // Desarma antes de chamar o SO: uma única tentativa, sem persistir a opção.
      this.requesting = true;
      this.cancel('Desligamento solicitado ao sistema.');
      await this.powerOff();
    } catch (error) {
      if (this.requesting || generation === this.generation) this.cancel(`Desligamento não solicitado: ${error.message || 'erro ao confirmar a fila.'}`);
    } finally {
      this.verifying = false; this.requesting = false;
      this.#schedule();
    }
  }
}
