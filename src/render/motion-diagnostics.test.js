import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createMotionDiagnostics } from './motion-diagnostics.js';
import { renderRanges } from './motion-incremental.js';

const ranges = [[0, 9], [10, 19], [20, 29]];
const revision = 'a'.repeat(40);

function capture() {
  let time = 0;
  const lines = [];
  const diagnostics = createMotionDiagnostics({ enabled: true, now: () => time, emit: line => lines.push(line), revision });
  return { diagnostics, lines, advance: ms => { time += ms; }, report: status => { diagnostics.finish(status); return JSON.parse(lines[0]); } };
}

function assertTotals(counts) {
  assert.equal(counts.planned, counts.started + counts.notStarted);
  assert.equal(counts.started, counts.hits + counts.misses + counts.undecided);
  assert.equal(counts.misses, counts.invalidMisses + counts.unknownMisses);
  assert.equal(counts.started, counts.completed + counts.failed + counts.cancelled + counts.inFlight);
  assert.ok(Object.values(counts).every(n => Number.isSafeInteger(n) && n >= 0));
}

test('diagnóstico desligado não usa relógio ou log e preserva callbacks e resultado', async () => {
  const forbidden = () => { throw new Error('diagnóstico desligado'); };
  const disabled = createMotionDiagnostics({ enabled: false, now: forbidden, emit: forbidden });
  assert.equal(disabled, null);
  async function run(diagnostics) {
    const calls = [];
    const result = await renderRanges(ranges, {
      diagnostics,
      resolve: async (...args) => { assert.equal(args.length, 1); calls.push(['resolve', args[0][0]]); return args[0][0] === 0 ? 'cached' : null; },
      render: async (...args) => { assert.equal(args.length, 1); calls.push(['render', args[0][0]]); return String(args[0][0]); },
      onProgress: (...args) => calls.push(['progress', ...args]),
    });
    return { calls, result };
  }
  const actual = await run(disabled);
  assert.deepEqual(actual, await run(undefined));
  assert.deepEqual(actual.calls, [['resolve', 0], ['progress', 1, 3], ['resolve', 10], ['render', 10], ['progress', 2, 3], ['resolve', 20], ['render', 20], ['progress', 3, 3]]);
  assert.deepEqual(actual.result, ranges.map((range, index) => ({ range, file: index === 0 ? 'cached' : String(range[0]), cached: index === 0 })));
});

test('somente a flag explícita 1 ativa o diagnóstico padrão', () => {
  const previous = process.env.CONTENTLAB_RENDER_DIAGNOSTICS;
  const options = { now: () => 0, emit: () => {} };
  try {
    delete process.env.CONTENTLAB_RENDER_DIAGNOSTICS;
    assert.equal(createMotionDiagnostics(options), null);
    process.env.CONTENTLAB_RENDER_DIAGNOSTICS = '0';
    assert.equal(createMotionDiagnostics(options), null);
    process.env.CONTENTLAB_RENDER_DIAGNOSTICS = '1';
    assert.ok(createMotionDiagnostics(options));
  } finally {
    if (previous === undefined) delete process.env.CONTENTLAB_RENDER_DIAGNOSTICS;
    else process.env.CONTENTLAB_RENDER_DIAGNOSTICS = previous;
  }
});

test('mede hits, misses e fases sem inferir ausência de arquivo nem alterar chamadas', async () => {
  const { diagnostics, advance, report, lines } = capture();
  diagnostics.phase('staging'); advance(3);
  diagnostics.mode('incremental'); diagnostics.phase('ranges');
  const calls = [];
  const result = await renderRanges(ranges, {
    diagnostics,
    resolve: async (range, invalid) => { calls.push(['resolve', range[0]]); advance(2); if (range[0] === 10) invalid(); return range[0] === 0 ? '/private/cache.mp4' : null; },
    render: async range => { calls.push(['render', range[0]]); advance(5); return '/private/new.mp4'; },
    onProgress: (done, total) => calls.push(['progress', done, total]),
  });
  assert.deepEqual(result.map(r => r.cached), [true, false, false]);
  assert.deepEqual(calls, [['resolve', 0], ['progress', 1, 3], ['resolve', 10], ['render', 10], ['progress', 2, 3], ['resolve', 20], ['render', 20], ['progress', 3, 3]]);
  diagnostics.phase('mixWav'); advance(4);
  const data = report('completed');
  assert.deepEqual(data.ranges, { planned: 3, started: 3, hits: 1, misses: 2, invalidMisses: 1, unknownMisses: 1, completed: 3, failed: 0, cancelled: 0, notStarted: 0, undecided: 0, inFlight: 0 });
  assertTotals(data.ranges);
  assert.deepEqual(data.phasesMs, { staging: 3, ranges: 16, mixWav: 4 });
  assert.deepEqual(data.rangeWorkMs, { lookup: 6, renderMiss: 10 });
  assert.equal(data.totalMs, 23);
  assert.equal(data.sourceRevision, revision);
  assert.equal(data.mode, 'incremental');
  assert.equal(data.status, 'completed');
  assert.ok(!lines[0].includes('/private/'));
  diagnostics.finish('failed');
  assert.equal(lines.length, 1);
});

test('falha em lookup e render não vira hit; retry reaproveita intervalo bom e mantém erros', async () => {
  const first = capture();
  const cache = new Map();
  await assert.rejects(renderRanges(ranges, {
    diagnostics: first.diagnostics,
    resolve: async range => { first.advance(2); if (range[0] === 0) throw new Error('/private/lookup'); return null; },
    render: async range => { first.advance(3); if (range[0] === 10) throw new Error('/private/render'); cache.set(range[0], String(range[0])); return cache.get(range[0]); },
  }), { code: 'MOTION_SEGMENTS_FAILED', details: [{ range: ranges[0], error: '/private/lookup' }, { range: ranges[1], error: '/private/render' }] });
  const failed = first.report('failed');
  assert.deepEqual(failed.ranges, { planned: 3, started: 3, hits: 0, misses: 2, invalidMisses: 0, unknownMisses: 2, completed: 1, failed: 2, cancelled: 0, notStarted: 0, undecided: 1, inFlight: 0 });
  assertTotals(failed.ranges);
  assert.deepEqual(failed.rangeWorkMs, { lookup: 6, renderMiss: 6 });
  assert.ok(!first.lines[0].includes('/private/'));
  const retry = capture();
  const result = await renderRanges(ranges, { diagnostics: retry.diagnostics, resolve: async range => cache.get(range[0]), render: async range => String(range[0]) });
  assert.deepEqual(result.map(r => r.cached), [false, false, true]);
  const counts = retry.report('completed').ranges;
  assert.equal(counts.hits, 1); assert.equal(counts.misses, 2); assert.equal(counts.failed, 0);
  assertTotals(counts);
});

test('cancelamento antes de renderizar não inventa miss nem inicia outros intervalos', async () => {
  const { diagnostics, report } = capture();
  const controller = new AbortController();
  const progress = [];
  await assert.rejects(renderRanges(ranges, {
    signal: controller.signal, diagnostics,
    resolve: async () => { controller.abort(); return null; },
    render: async () => assert.fail('render não deve iniciar'),
    onProgress: (...args) => progress.push(args),
  }), { code: 'CANCELLED' });
  const { ranges: counts } = report('cancelled');
  assert.deepEqual(counts, { planned: 3, started: 1, hits: 0, misses: 0, invalidMisses: 0, unknownMisses: 0, completed: 0, failed: 0, cancelled: 1, notStarted: 2, undecided: 1, inFlight: 0 });
  assert.deepEqual(progress, [[1, 3]]);
  assertTotals(counts);
});

test('cancelamento de um render iniciado preserva a decisão de miss', async () => {
  const { diagnostics, report } = capture();
  const controller = new AbortController();
  await assert.rejects(renderRanges(ranges, {
    signal: controller.signal, diagnostics,
    resolve: async () => null,
    render: async () => { controller.abort(); throw new Error('aborted'); },
  }), { code: 'CANCELLED' });
  const { ranges: counts } = report('cancelled');
  assert.equal(counts.misses, 1); assert.equal(counts.cancelled, 1); assert.equal(counts.failed, 0); assert.equal(counts.notStarted, 2);
  assertTotals(counts);
});

test('hit verificado antes do descarte por cancelamento continua sendo hit', async () => {
  const { diagnostics, report } = capture();
  const controller = new AbortController();
  await assert.rejects(renderRanges(ranges, {
    signal: controller.signal, diagnostics,
    resolve: async () => { controller.abort(); return 'valid-cache'; },
    render: async () => assert.fail('render não deve iniciar'),
  }), { code: 'CANCELLED' });
  const { ranges: counts } = report('cancelled');
  assert.equal(counts.hits, 1); assert.equal(counts.completed, 0); assert.equal(counts.cancelled, 1);
  assertTotals(counts);
});

test('erro do callback de progresso continua propagando sem reclassificar intervalo', async () => {
  const { diagnostics, report } = capture();
  const error = new Error('progress failed');
  await assert.rejects(renderRanges(ranges, {
    diagnostics, resolve: async () => 'valid-cache', render: async () => assert.fail('render não deve iniciar'),
    onProgress: () => { throw error; },
  }), actual => actual === error);
  const { ranges: counts } = report('failed');
  assert.equal(counts.hits, 1); assert.equal(counts.completed, 1); assert.equal(counts.failed, 0); assert.equal(counts.notStarted, 2);
  assertTotals(counts);
});

test('dois workers mantêm ordem e separam trabalho acumulado de tempo de parede', async () => {
  const { diagnostics, advance, report } = capture();
  diagnostics.phase('ranges');
  let releaseFirst, secondStarted;
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  const bothRunning = new Promise(resolve => { secondStarted = resolve; });
  const pending = renderRanges(ranges.slice(0, 2), {
    diagnostics, workers: 2,
    resolve: async () => null,
    render: async range => { if (range[0] === 0) await firstGate; else { secondStarted(); advance(10); } return String(range[0]); },
  });
  await bothRunning;
  await Promise.resolve(); releaseFirst();
  assert.deepEqual((await pending).map(item => item.file), ['0', '10']);
  const data = report('completed');
  assert.equal(data.phasesMs.ranges, 10);
  assert.equal(data.rangeWorkMs.renderMiss, 20);
  assertTotals(data.ranges);
});

test('log opcional não propaga erro e revisão não reconhecida não é exposta', () => {
  const diagnostics = createMotionDiagnostics({ enabled: true, now: () => 0, emit: () => { throw new Error('sink failed'); } });
  assert.doesNotThrow(() => diagnostics.finish('failed'));
  const lines = [];
  createMotionDiagnostics({ enabled: true, now: () => 0, revision: 'secret /private/path', emit: line => lines.push(line) }).finish('failed');
  assert.equal(JSON.parse(lines[0]).sourceRevision, null);
  assert.ok(!lines[0].includes('secret'));
});
