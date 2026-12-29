/** One FIFO execution slot shared by all projects and processing types. */
export class WorkScheduler {
  constructor() { this.pending = []; this.active = null; this.paused = 0; this.listeners = new Set(); }

  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  #notify(event) {
    for (const listener of this.listeners) { try { listener(event); } catch (error) { console.error("Observador da fila:", error.message); } }
  }

  run({ id, signal, run, onStart = () => {} }) {
    return new Promise((resolve, reject) => {
      const task = { id, signal, run, onStart, resolve, reject };
      task.abort = () => {
        const index = this.pending.indexOf(task);
        if (index < 0) return;
        this.pending.splice(index, 1); signal.removeEventListener('abort', task.abort);
        reject(aborted()); this.#notify({ type: 'settled', success: false }); this.drain();
      };
      if (signal?.aborted) { reject(aborted()); return; }
      signal?.addEventListener('abort', task.abort, { once: true });
      this.pending.push(task); this.#notify({ type: 'queued' }); this.drain();
    });
  }

  pause() { this.paused += 1; }
  resume() { this.paused = Math.max(0, this.paused - 1); this.drain(); }
  position(id) { if (this.active?.id === id) return 0; const index = this.pending.findIndex(task => task.id === id); return index < 0 ? null : index + 1; }

  drain() {
    if (this.active || this.paused) return;
    const task = this.pending.shift(); if (!task) return;
    this.active = task; task.signal?.removeEventListener('abort', task.abort);
    this.#notify({ type: 'started' });
    Promise.resolve().then(() => { if (task.signal?.aborted) throw aborted(); return task.onStart(); })
      .then(() => { if (task.signal?.aborted) throw aborted(); return task.run(); }).then(result => {
        this.#notify({ type: 'settled', success: !task.signal?.aborted && !['failed', 'cancelled'].includes(result?.status) });
        task.resolve(result);
      }, error => { this.#notify({ type: 'settled', success: false }); task.reject(error); })
      .finally(() => { this.active = null; this.drain(); });
  }
}
const aborted = () => Object.assign(new Error('Trabalho cancelado'), { code: 'CANCELLED' });
