import { performance } from 'node:perf_hooks';

export function createMotionDiagnostics({ enabled = process.env.CONTENTLAB_RENDER_DIAGNOSTICS === '1', now = () => performance.now(), emit = line => console.error(line), revision = process.env.CONTENTLAB_RENDER_DIAGNOSTIC_REVISION } = {}) {
  if (!enabled) return null;
  const start = now();
  const phasesMs = {}, rangeWorkMs = {};
  const ranges = { planned: 0, started: 0, hits: 0, misses: 0, invalidMisses: 0, unknownMisses: 0, completed: 0, failed: 0, cancelled: 0 };
  const sourceRevision = typeof revision === 'string' && revision.length === 40 && /^[a-f0-9]{40}$/i.test(revision) ? revision.toLowerCase() : null;
  let phase = null, since = start, mode = null, finished = false;
  const add = (target, name, ms) => { target[name] = (target[name] || 0) + Math.max(0, ms); };
  const closePhase = time => { if (phase !== null) add(phasesMs, phase, time - since); };
  return {
    mode(value) { mode = value; },
    phase(name) { const time = now(); closePhase(time); phase = name; since = time; },
    // Trabalho acumulado dos workers, não tempo de parede; medidas internas podem se sobrepor.
    measure(name) { const time = now(); return () => add(rangeWorkMs, name, now() - time); },
    plan(count) { ranges.planned = count; },
    rangeStarted() { ranges.started++; },
    hit() { ranges.hits++; },
    miss(invalid) { ranges.misses++; ranges[invalid ? 'invalidMisses' : 'unknownMisses']++; },
    rangeFinished(status) { ranges[status]++; },
    finish(status) {
      if (finished) return;
      finished = true;
      const time = now(); closePhase(time);
      const report = {
        event: 'contentlab.motion.diagnostics', version: 1, sourceRevision, node: process.versions.node, mode, status,
        totalMs: Math.max(0, time - start), phasesMs, rangeWorkMs,
        ranges: { ...ranges, notStarted: ranges.planned - ranges.started, undecided: ranges.started - ranges.hits - ranges.misses, inFlight: ranges.started - ranges.completed - ranges.failed - ranges.cancelled },
      };
      // Diagnóstico local não pode alterar o resultado do render por falha de log.
      try { emit(JSON.stringify(report)); } catch { /* diagnóstico opcional */ }
    },
  };
}
