import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, expect, test } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { NarrationStore, VoiceProfileStore, VoxCPMVoice, editPlan, measureAudio, normalizeTreatment, renderParts, scenesFromScript, treatParts } from './narration-service.js';

const roots = [];
afterEach(async () => Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))));
async function setup() { const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-audio-')); roots.push(root); const a = path.join(root, 'a.wav'); const b = path.join(root, 'b.wav'); execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=4', a]); execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=1', b]); return { root, a, b }; }

test('monta trechos com corte não destrutivo em WAV 48 kHz mono', async () => {
  const { root, a, b } = await setup(); const before = await readFile(a);
  const output = await renderParts('ffmpeg', [{ file: a, start: 1, end: 2.5 }, { file: b }], path.join(root, 'out', 'montagem.wav'));
  expect(await measureAudio({}, output)).toMatchObject({ wav48kMono: true, durationSeconds: expect.closeTo(2.5, 1) });
  expect(await readFile(a)).toEqual(before);
});

test('tratamento valida parâmetros, aceita o formato antigo e mede loudness e pico', async () => {
  const { root, a } = await setup();
  expect(() => normalizeTreatment({ volumePercent: 250 })).toThrow(/Volume/);
  expect(() => normalizeTreatment({ maxPauseSeconds: 5 })).toThrow(/Pausa/);
  expect(normalizeTreatment({ trimSilence: false, preset: 'warm' })).toEqual({ pauseStyle: 'original', volumePercent: 100 });
  const progress = [];
  const { target: treated } = await treatParts('ffmpeg', [{ file: a, denoised:true }], path.join(root, 'tratado.wav'), {pauseStyle:'original'}, { onProgress: value => progress.push(value) });
  expect(progress[0]).toMatchObject({ done: 0, phase: 'Juntando takes' });
  expect(progress.at(-1).done).toBe(progress.at(-1).total);
  expect(progress.find(value => value.phase === 'Salvando a narração final').done).toBeLessThan(progress.at(-1).total);
  expect(progress.every((value, index) => !index || value.done >= progress[index - 1].done)).toBe(true);
  const measures = await measureAudio({}, treated);
  const original = await measureAudio({}, a);
  expect(measures.integratedLufs).toBeCloseTo(original.integratedLufs, 1);
  expect(measures.truePeakDb).toBeCloseTo(original.truePeakDb, 1);
  const boosted = await treatParts('ffmpeg', [{file:a,denoised:true}], path.join(root,'manual.wav'), {pauseStyle:'original',volumePercent:125});
  const decode = file => execFileSync('ffmpeg',['-v','error','-i',file,'-f','f32le','-']);
  const unchanged=decode(treated), raised=decode(boosted.target);
  expect(raised.length).toBe(unchanged.length);
  for (const offset of [4, 100, 2000]) expect(raised.readFloatLE(offset)).toBeCloseTo(unchanged.readFloatLE(offset)*1.25, 6);
});

test('plano de edição encurta pausas preservando o som entre as falas', () => {
  const speech = [{ start: 0.5, end: 2 }, { start: 5, end: 6 }];
  const both = editPlan(speech, 7, { maxPauseSeconds: 0.4 });
  expect(both.pieces).toEqual([{start:0,end:.2},{start:.42,end:2.22},{start:4.92,end:6.34}]);
  expect(both.removedSeconds).toBeCloseTo(3.58, 2);
  const short=editPlan(speech,7,{pauseStyle:'short'});
  expect(short.pieces).toEqual([{start:0,end:.08},{start:.488,end:2.058},{start:4.988,end:6.228}]);
  expect((short.pieces[1].end-2)+(5-short.pieces[2].start)).toBeCloseTo(.07, 3);
  expect(short.removedSeconds).toBeGreaterThan(both.removedSeconds);
  expect(editPlan(speech, 7, { pauseStyle: 'calm' }).removedSeconds).toBeLessThan(both.removedSeconds);
  expect(editPlan(speech, 7, { pauseStyle: 'calm' }).removedSeconds).toBeLessThan(both.removedSeconds);
  expect(editPlan(speech, 7, { removeBreaths: false, trimPauses: false })).toBeNull();
  expect(editPlan([], 7, {})).toBeNull();
});

test('roteiro vira cenas só com o que é narrado', () => {
  expect(scenesFromScript({ hook: 'Oi.', development: 'A\n\nB', payoff: '  ', visual: 'Câmera', sources: 'x' }).map(scene => scene.label)).toEqual(['Abertura 1', 'Desenvolvimento 1', 'Desenvolvimento 2']);
});

test('direção visual entre colchetes não entra no texto falado', () => {
  const [scene] = scenesFromScript({ hook: 'Imagina um herói que nunca perde. [titulo]\nEm 1938, ele levantava um carro. [evidencia: action-comics-1.jpg]\n[aparte: surpreso]' });
  expect(scene.text).toBe('Imagina um herói que nunca perde. Em 1938, ele levantava um carro.');
  expect(scene.lines).toEqual([{ text: 'Imagina um herói que nunca perde.', direction: 'titulo' }, { text: 'Em 1938, ele levantava um carro.', direction: 'evidencia: action-comics-1.jpg' }]);
});

test('perfil de voz exige consentimento verificável', async () => {
  const { root, a } = await setup(); const store = new VoiceProfileStore(path.join(root, 'voices'));
  await expect(store.create({ name: 'Sem consentimento', holder: 'Daniel', samplePath: a, referenceText: 'Texto' })).rejects.toThrow(/consentimento/i);
  const profile = await store.create({ name: 'Daniel', holder: 'Daniel', consent: true, samplePath: a, referenceText: 'Texto de referência' });
  expect(profile).toMatchObject({ model: 'voxcpm2', consent: { granted: true, holder: 'Daniel' } });
  expect(await store.list()).toHaveLength(1);
  await store.remove(profile.id); expect(await store.list()).toEqual([]);
});

const plan = (overrides = {}) => ({ status: 'ready', device: 'cpu', threads: 9, memoryLimitBytes: 12 * 1024 ** 3, memoryGuard: 'systemd', reasons: [], ...overrides });
const consented = (samplePath, extra = {}) => ({ samplePath, referenceText: 'Olá, eu sou o Daniel.', consent: { granted: true, holder: 'Daniel', grantedAt: '2026-11-11T00:00:00Z' }, ...extra });
async function runner(root) { const file = path.join(root, 'contentlab-voice'); await writeFile(file, '#!/bin/sh\necho "contentlab-voice 1"\n', { mode: 0o755 }); return file; }

test('VoxCPM2 diagnostica runtime ausente', async () => {
  const status = await new VoxCPMVoice({ runner: 'contentlab-voice-ausente', modelPath: '/x' }).diagnose();
  expect(status).toMatchObject({ model: 'voxcpm2', ready: false, issues: ['VoxCPM2 não instalado'] });
});

test('VoxCPM2 gera com teto de memória sem swap, núcleos do plano e calibra a velocidade', async () => {
  const { root, a } = await setup(); const calls = []; const measured = [];
  const spawnFile = (command, args, options, callback) => { calls.push({ command, args, env: options.env }); callback(null, '{"ok": true, "audioSeconds": 4.5, "generationSeconds": 123, "realtimeFactor": 27.3}\n', ''); };
  const voice = new VoxCPMVoice({ runner: await runner(root), modelPath: '/modelos/voxcpm2', planner: async () => plan(), onMeasured: async value => measured.push(value), spawnFile, platform: 'linux' });
  const result = await voice.generate({ text: 'Texto novo', profile: consented(a), output: path.join(root, 'saida', 'voz.wav') });
  expect(result).toMatchObject({ model: 'voxcpm2', device: 'cpu', realtimeFactor: 27.3 });
  expect(calls[0].command).toBe('systemd-run');
  expect(calls[0].args.slice(0, 8)).toEqual(['--user', '--scope', '--quiet', '-p', `MemoryMax=${12 * 1024 ** 3}`, '-p', 'MemorySwapMax=0', 'nice']);
  expect(calls[0].args).toEqual(expect.arrayContaining(['--threads', '9', '--device', 'cpu', '--reference-text', 'Olá, eu sou o Daniel.', '--text', 'Texto novo']));
  expect(calls[0].env).toMatchObject({ OMP_NUM_THREADS: '9', HF_HUB_OFFLINE: '1' });
  expect(measured).toEqual([{ device: 'cpu', realtimeFactor: 27.3 }]);
});

test('VoxCPM2 recusa sem consentimento, sem texto da amostra e sem memória livre; limite estourado vira erro claro', async () => {
  const { root, a } = await setup(); let calls = 0;
  const killed = (command, args, options, callback) => { calls += 1; callback(Object.assign(new Error('Killed'), { code: null, signal: 'SIGKILL' }), '', ''); };
  const voice = (planned, spawnFile = killed) => new VoxCPMVoice({ runner: path.join(root, 'contentlab-voice'), modelPath: '/m', planner: async () => planned, spawnFile, platform: 'linux' });
  await runner(root);
  await expect(voice(plan()).generate({ text: 'x', profile: { ...consented(a), consent: { granted: false } }, output: path.join(root, 'o.wav') })).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
  await expect(voice(plan()).generate({ text: 'x', profile: consented(a, { referenceText: '' }), output: path.join(root, 'o.wav') })).rejects.toMatchObject({ code: 'REFERENCE_TEXT_REQUIRED' });
  await expect(voice(plan({ status: 'needs-free-memory', reasons: ['Feche programas'] })).generate({ text: 'x', profile: consented(a), output: path.join(root, 'o.wav') })).rejects.toMatchObject({ code: 'NEEDS_FREE_MEMORY', message: 'Feche programas' });
  await expect(voice(plan({ status: 'unsupported', reasons: ['RAM insuficiente'] })).generate({ text: 'x', profile: consented(a), output: path.join(root, 'o.wav') })).rejects.toMatchObject({ code: 'HARDWARE_UNSUPPORTED' });
  expect(calls).toBe(0);
  await expect(voice(plan()).generate({ text: 'x', profile: consented(a), output: path.join(root, 'o.wav') })).rejects.toMatchObject({ code: 'MEMORY_LIMIT', message: expect.stringMatching(/limite de memória \(12 GB\).*sem afetar o sistema/) });
});

test('sem systemd usa só prioridade baixa', () => {
  const voice = new VoxCPMVoice({ runner: 'contentlab-voice', platform: 'darwin' });
  expect(voice.command(plan({ memoryGuard: 'none' }), ['--x'])).toEqual(['nice', ['-n', '15', 'contentlab-voice', '--x']]);
});

test('Q8 converte a referência float para PCM16 sem alterar o perfil', async () => {
  const { root, a } = await setup(); const calls = [];
  const original = path.join(root, 'sample.wav');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', a, '-c:a', 'pcm_f32le', '-ar', '48000', '-ac', '1', original]);
  const originalBytes = await readFile(original);
  const base = path.join(root, 'base.gguf'); const acoustic = path.join(root, 'acoustic.gguf');
  await writeFile(base, 'weights'); await writeFile(acoustic, 'weights');
  let fail = false;
  const spawnFile = (command, args, options, callback) => {
    calls.push({ command, args });
    const prompt = args[args.indexOf('--prompt-wav') + 1];
    const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels,duration', '-of', 'json', prompt], { encoding: 'utf8' })).streams[0];
    expect(info).toMatchObject({ codec_name: 'pcm_s16le', sample_rate: '48000', channels: 1, duration: '4.000000' });
    if (fail) { callback(new Error('VoxCPM2 falhou'), '', 'Falha no motor'); return; }
    const output = args[args.indexOf('--output') + 1];
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', a, '-ar', '48000', '-ac', '1', output]);
    callback(null, '', 'WAV saved');
  };
  const voice = new VoxCPMVoice({ runtime: 'native', runner: await runner(root), modelPath: base, acousticPath: acoustic, planner: async () => plan(), spawnFile, platform: 'linux' });
  const output = path.join(root, 'q8.wav');
  expect(await voice.generate({ text: 'Texto novo', profile: consented(original), output })).toMatchObject({ model: 'voxcpm2-q8-v1', audioSeconds: 4 });
  const promptPath = call => call.args[call.args.indexOf('--prompt-wav') + 1];
  expect(calls[0].args).toEqual(expect.arrayContaining(['--cpu', '--stream', '--prompt-wav', '--prompt-text', 'Olá, eu sou o Daniel.', base, acoustic]));
  expect(promptPath(calls[0])).not.toBe(original);
  await expect(stat(promptPath(calls[0]))).rejects.toMatchObject({ code: 'ENOENT' });
  fail = true;
  await expect(voice.generate({ text: 'Outra frase', profile: consented(original), output })).rejects.toThrow('Falha no motor');
  await expect(stat(promptPath(calls[1]))).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await readFile(original)).toEqual(originalBytes);
  expect((await stat(output)).size).toBeGreaterThan(100);
  await expect(stat(`${output}.partial.wav`)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('monta vários intervalos do mesmo arquivo na ordem exata, sem alterar o original', async () => {
  const { root, a } = await setup(); const before = await readFile(a);
  const output = await renderParts('ffmpeg', [{ file: a, start: 0, end: 0.5 }, { file: a, start: 2, end: 3 }], path.join(root, 'editado.wav'));
  expect(await measureAudio({}, output)).toMatchObject({ durationSeconds: expect.closeTo(1.5, 2), wav48kMono: true });
  expect(await readFile(a)).toEqual(before);
});

test('a montagem junta arquivos sem limpeza adicional mesmo se o take ainda estiver bruto', async () => {
  const {root,a,b}=await setup();
  const takes=[{file:a,start:0,end:1},{file:b}];
  const expected=await renderParts('ffmpeg',takes,path.join(root,'expected.wav'));
  const {target}=await treatParts('ffmpeg',takes,path.join(root,'done.wav'),{pauseStyle:'original'},{ai:{deepFilter:'/must-not-be-called'}});
  expect(await readFile(target)).toEqual(await readFile(expected));
});

test('numeração segue a ordem de gravação, fecha lacunas e reinicia após apagar tudo', async () => {
  const { root } = await setup();
  const store = new NarrationStore(root);
  const make = (id, number) => ({id, number, origin:'recording'});
  await store.mutate(undefined, session => {
    session.takes = Array.from({length:20}, (_,i) => make(`take_${i+1}`, i+1));
    session.takes.push({id:'take_generated', origin:'generated'});
  });
  await store.mutate(undefined, session => session.takes.reverse());
  expect((await store.read()).takes.find(take=>take.id==='take_20').number).toBe(20);
  await store.mutate(undefined, session => {session.takes=session.takes.filter(t=>t.id!=='take_10');});
  const numbers = Object.fromEntries((await store.read()).takes.map(t=>[t.id,t.number]));
  expect(numbers).toMatchObject({take_9:9,take_11:10,take_12:11,take_20:19,take_generated:undefined});
  await store.mutate(undefined, session => {session.takes=session.takes.filter(t=>t.id!=='take_1');});
  expect((await store.read()).takes.find(t=>t.id==='take_2').number).toBe(1);
  await store.mutate(undefined, session => {session.takes=[];});
  const take = make('take_new');
  await store.mutate(undefined, session => { session.takes.push(take); });
  expect(take.number).toBe(1);
});

test('corta silêncio confirmado mas preserva voz ou som acima do limiar mesmo fora dos trechos do VAD', async () => {
  const {root} = await setup();
  const binary = path.join(root,'controlled-vad.sh');
  await writeFile(binary, '#!/bin/sh\nprintf "start = 0, end = 100\\nstart = 300, end = 400\\n"\n', {mode:0o755});
  const results = [];
  for (const [name, level] of [['quiet', .001], ['audible', .025], ['tail', .001]]) {
    const source = path.join(root,name+'.wav');
    // A tone stands in for audible material that the controlled VAD omits.
    const tail = name === 'tail' ? '+if(between(t\\,1.04\\,1.12)\\,0.02\\,0)' : '';
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i',`aevalsrc=(if(between(t\\,1\\,3)\\,${level}\\,0.1)${tail})*sin(2*PI*230*t):sample_rate=48000:duration=4`,'-y',source]);
    const outcome = await treatParts('ffmpeg',[{file:source,denoised:true}],path.join(root,name+'-out.wav'),{pauseStyle:'short'},{ai:{vad:{binary,model:'fixture'}}});
    results.push(outcome.removedSeconds);
    if (name === 'quiet') {
      const expected = await renderParts('ffmpeg', [
        {file:source,start:0,end:1.058}, {file:source,start:2.988,end:4},
      ], path.join(root,'expected-dry.wav'));
      const pcm = file => execFileSync('ffmpeg',['-v','error','-i',file,'-f','f32le','-']);
      expect(pcm(outcome.target)).toEqual(pcm(expected));
    }
  }
  expect(results[0]).toBeCloseTo(1.93,2);
  expect(results[1]).toBe(0);
  expect(results[2]).toBeGreaterThan(1.75);
  expect(results[2]).toBeLessThan(1.87);
});
