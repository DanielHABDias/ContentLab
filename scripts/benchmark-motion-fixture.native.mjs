import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fixture, statistics, prepareRun } from './benchmark-motion-fixture.mjs';

test('F/Q/I têm exatamente a mesma entrada; A muda só ganho; C muda só uma prop', () => {
  const f = fixture('/synthetic');
  assert.deepEqual(fixture('/synthetic', 'Q'), f);
  assert.deepEqual(fixture('/synthetic', 'I'), f);
  const a = fixture('/synthetic', 'A'); a.project.motion.music.volume = f.project.motion.music.volume;
  assert.deepEqual(a, f);
  const c = fixture('/synthetic', 'C'); c.project.motion.beats[3].props.valor = f.project.motion.beats[3].props.valor;
  assert.deepEqual(c, f);
});
test('fixture contínua de 720 frames, pausa e narração somam duração', () => {
  const { project } = fixture('/synthetic');
  assert.equal(project.motion.beats.length, 6);
  project.motion.beats.forEach((b,i) => assert.equal(b.at,i*4));
  assert.equal(project.motionInputs.narrationSeconds + project.motion.pausas[0].duracao, 24);
  assert.equal(project.motion.beats.at(-1).at + project.motion.beats.at(-1).duration, 24);
  assert.deepEqual(project.motion.beats[1].extras, project.motion.beats[2].extras);
  assert.equal(project.motion.beats[2].transicao, 'corte');
  assert.equal(project.motion.beats[4].duracaoTransicao, 2);
  assert.equal(fixture('/synthetic','F',{three:true}).project.motion.beats.at(-1).scene,'paineis3d');
  assert.equal(fixture('/synthetic','F',{numericLoudness:true}).project.motion.loudness,-14);
  assert.throws(() => fixture('/synthetic','X'));
});
test('cache frio vazio, cópias independentes e não sobrescreve diretório', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(),'cl-bench-test-'));
  try {
    const f = await prepareRun(root,'F'); assert.deepEqual(await readdir(f),[]);
    const cache = path.join(f,'motion-incremental-v1'); await mkdir(cache); await writeFile(path.join(cache,'a'),'original');
    const q = await prepareRun(root,'Q',f), a = await prepareRun(root,'A',f), c = await prepareRun(root,'C',f);
    const relative = 'motion-incremental-v1/a'; await writeFile(path.join(q,relative),'changed');
    for(const d of [f,a,c]) assert.equal(await readFile(path.join(d,relative),'utf8'),'original');
    await assert.rejects(prepareRun(root,'Q',f)); await assert.rejects(prepareRun(root,'../escape'));
  } finally { await rm(root,{recursive:true,force:true}); }
});
test('mediana, IQR e variância amostral sem inventar valores ausentes', () => {
  assert.deepEqual(statistics([5,1,3,2,4]),{n:5,median:3,iqr:2,min:1,max:5,variance:2.5});
  assert.equal(statistics([]),null); assert.equal(statistics([1]).variance,null);
});

test('chaves reais da base incremental: A preserva todas; C caracteriza a invalidação atual, sem afirmar paridade', async () => {
  const { incrementalKey, incrementalRanges } = await import('../src/render/motion-incremental.js');
  function props(scenario) {
    const { project } = fixture('/synthetic',scenario);
    const { beats, music, voz, narration, ...rest } = project.motion;
    return { plan: { ...rest, fps:30, width:1920,height:1080,duration:24,beats,musicVolume:music.volume,duck:music.duck,voiceVolume:voz.volume }, assets:{}, words:project.motionInputs.words, personagem:{} };
  }
  const f=props('F'), a=props('A'), c=props('C');
  const ranges=incrementalRanges(f.plan.beats,30,720);
  assert.equal(ranges.length,6);
  const keys = p => ranges.map(r=>incrementalKey(p,r,'fixed-environment'));
  assert.deepEqual(keys(a),keys(f));
  assert.deepEqual(keys(c).map((key,i)=>key!==keys(f)[i]),[false,false,true,true,true,false]);
});
