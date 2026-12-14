import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { compareFrames, compareAudio, compareLoudness, compareReport } from './benchmark-motion-compare.mjs';

const hash = 'a'.repeat(32);
const frames = (changed=-1, count=720, tb='1/30') => `#hash: MD5\n#tb 0: ${tb}\n#media_type 0: video\n#codec_id 0: rawvideo\n#dimensions 0: 16x16\n` + Array.from({length:count},(_,i)=>`0, ${i}, ${i}, 1, 384, ${i===changed?'b'.repeat(32):hash}`).join('\n');
function wav(samples=[0,1,-2,3], rate=48000, tag=false) {
  const data=Buffer.alloc(samples.length*2); samples.forEach((v,i)=>data.writeInt16LE(v,i*2));
  const fmt=Buffer.alloc(24); fmt.write('fmt '); fmt.writeUInt32LE(16,4); fmt.writeUInt16LE(1,8); fmt.writeUInt16LE(1,10); fmt.writeUInt32LE(rate,12); fmt.writeUInt32LE(rate*2,16); fmt.writeUInt16LE(2,20); fmt.writeUInt16LE(16,22);
  const chunk=Buffer.alloc(8); chunk.write('data'); chunk.writeUInt32LE(data.length,4);
  const extra=tag?Buffer.from('4a554e4b010000007800','hex'):Buffer.alloc(0);
  const head=Buffer.alloc(12); head.write('RIFF'); head.writeUInt32LE(4+fmt.length+extra.length+chunk.length+data.length,4); head.write('WAVE',8);
  return Buffer.concat([head,fmt,extra,chunk,data]);
}
const loud=(i=-14.2)=>`[filter] Summary:\n Integrated loudness:\n I: ${i} LUFS\n Loudness range:\n LRA: 1.2 LU\n True peak:\n Peak: -2.3 dBFS\n`;

test('frames iguais e diferença na quinta cena com PTS real',()=>{
  assert.equal(compareFrames(frames(),frames()).status,'equal');
  const diff=compareFrames(frames(481),frames());
  assert.equal(diff.status,'different'); assert.equal(diff.fifthSceneDifferences,1);
  assert.deepEqual(diff.differences,[{frame:481,pts:481,seconds:481*(1/30)}]);
});
test('frames incompatíveis e inválidos não são equivalência',()=>{
  assert.equal(compareFrames(frames(),frames(-1,719)).status,'incompatible');
  assert.equal(compareFrames(frames(),frames(-1,720,'1/25')).status,'incompatible');
  assert.throws(()=>compareFrames('', ''));
  assert.throws(()=>compareFrames(frames().replace(hash,'bad'),frames()));
});
test('PCM ignora metadado não sonoro e reporta diferença de amostra',()=>{
  assert.equal(compareAudio(wav(),wav(undefined,48000,true)).status,'equal');
  const diff=compareAudio(wav(),wav([0,1,-4,3]));
  assert.equal(diff.status,'different'); assert.equal(diff.differentSamples,1); assert.equal(diff.maxAbsoluteDelta,2); assert.equal(diff.firstDifferenceSeconds,2/48000);
});
test('PCM incompatível ou truncado não é equivalente',()=>{
  assert.equal(compareAudio(wav(),wav(undefined,44100)).status,'incompatible');
  assert.equal(compareAudio(wav(),wav([1,2])).status,'incompatible');
  assert.throws(()=>compareAudio(wav().subarray(0,-1),wav()));
});
test('ebur128 usa resumo e rejeita ausência ou infinito',()=>{
  assert.equal(compareLoudness(loud(),loud()).status,'equal');
  assert.equal(compareLoudness(loud(),loud(-13.2)).referenceMinusCandidate.integratedLufs,1);
  assert.throws(()=>compareLoudness(loud(),loud('-inf'))); assert.throws(()=>compareLoudness('',''));
});
const revision='a'.repeat(40);
const row=(rep,scenario)=>({rep,scenario,inputScenario:'C',cancellation:0,status:'completed',exitCode:0,elapsedMs:100,diagnostic:{status:'completed',sourceRevision:revision,totalMs:90,ranges:{planned:6,hits:4,misses:2,invalidMisses:0,unknownMisses:2,notStarted:0,undecided:0,inFlight:0},phasesMs:{bundle:10}}});
test('relatório R02: referência única, aquecimento, falta de arquivo, métricas ausentes e repetição incompleta',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'cl-compare-'));
  try {
    const report={revision,repeats:1,smoke:false,runs:[row(0,'C'),row(1,'C'),row('reference','I-C')]};
    const save=()=>writeFile(path.join(root,'report.json'),JSON.stringify(report)); await save();
    for(const dir of ['0-C','1-C','reference-I-C']) {
      await mkdir(path.join(root,dir));
      await writeFile(path.join(root,dir,'frames.md5'),frames(dir==='1-C'?481:-1));
      await writeFile(path.join(root,dir,'decoded.wav'),wav());
      await writeFile(path.join(root,dir,'loudness.txt'),loud());
    }
    let result=await compareReport(root); assert.equal(result.pairs[0].status,'equal'); assert.equal(result.pairs[0].warmup,true); assert.equal(result.pairs[1].status,'different'); assert.equal(result.pairs[1].metrics.candidate.ranges.hits,4);
    await rm(path.join(root,'0-C','decoded.wav')); report.runs[0].diagnostic=null; await save();
    result=await compareReport(root); assert.equal(result.pairs[0].status,'unavailable'); assert.equal(result.pairs[0].audio.status,'unavailable'); assert.equal(result.pairs[0].metrics.candidate.totalMs,null);
    await writeFile(path.join(root,'0-C','decoded.wav'),wav());
    for (const dir of ['0-C','reference-I-C']) await writeFile(path.join(root,dir,'frames.md5'),frames(-1,719));
    result=await compareReport(root); assert.equal(result.pairs[0].frames.status,'incompatible');
    report.runs.pop(); await save(); result=await compareReport(root); assert.ok(result.pairs.every(p=>p.status==='unavailable'));
  } finally { await rm(root,{recursive:true,force:true}); }
});
