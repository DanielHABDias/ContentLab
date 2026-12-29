import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, expect, test } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { NarrationStore, VoiceProfileStore, editPlan, measureAudio, normalizeTreatment, renderParts, scenesFromScript, treatParts } from './narration-service.js';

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
  expect(profile).toMatchObject({ model: expect.stringMatching(/^omnivoice-gguf/), consent: { granted: true, holder: 'Daniel' } });
  expect(await store.list()).toHaveLength(1);
  await store.remove(profile.id); expect(await store.list()).toEqual([]);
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

test('tags nativas orientam somente a voz, sem virar legenda ou direção visual',()=>{
 const [scene]=scenesFromScript({hook:'Sério? [question-en] [evidencia: foto.jpg] [voice: whisper]'});
 expect(scene.text).toBe('Sério?');
 expect(scene.voiceText).toBe('Sério? [question-en]');
 expect(scene.voiceStyle).toBe('whisper');
 expect(scene.lines[0].direction).toBe('evidencia: foto.jpg');
});
