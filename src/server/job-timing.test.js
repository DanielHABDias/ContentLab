// @vitest-environment node
import { expect,test } from 'vitest';
import { mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { JobQueue } from './job-queue.js';
import { RenderQueue } from '../render/render-queue.js';
import { WorkScheduler } from './work-scheduler.js';
import { workEstimate,calibrateEstimate,timingFields } from './job-timing.js';

const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
test('history estimates only comparable completed measured jobs and never invents unknown times',()=>{
  const estimate=workEstimate(50,5,'voice',10);
  const jobs=[{kind:'voice',state:'completed',durationSeconds:100,estimate},{kind:'voice',state:'completed',durationSeconds:150,estimate},{kind:'voice',state:'failed',durationSeconds:1000,estimate}];
  expect(calibrateEstimate(estimate,jobs,'voice')).toMatchObject({source:'historico',seconds:180});
  expect(timingFields({state:'queued'})).toMatchObject({durationSeconds:null,estimatedSeconds:null,startedAt:null,finishedAt:null});
  expect(timingFields({state:'failed',code:'INTERRUPTED',startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T01:00:00Z'}).durationSeconds).toBeNull();
});
test('composite jobs and renders measure active execution, persist timestamps, and cancel queued work without fake duration',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'queue-metrics-'));
  const scheduler=new WorkScheduler(), file=path.join(root,'jobs.json');
  const jobs=new JobQueue({scheduler,file});
  const renders=new RenderQueue(path.join(root,'renders.json'),{render:async()=>{await delay(120);return{status:'completed',output:'/test.mp4'}}},{scheduler});
  try{
    let release;const gate=new Promise(r=>release=r);
    const first=jobs.start({kind:'production.pipeline',projectPath:'/p',label:'Pipeline',estimate:workEstimate(20,10,'pipeline'),run:({id})=>scheduler.within(id,()=>gate)});
    const render=await renders.enqueue({id:'test',revision:1,aspectRatio:'16:9',timeline:{fps:30,durationInFrames:300}},{output:'/test.mp4'},{projectPath:'/r',presetId:'hd'});
    const cancelled=jobs.start({kind:'transcription',projectPath:'/cancel',label:'Cancelado',run:async()=>{}});
    jobs.cancel(cancelled.id);
    expect(jobs.list().find(j=>j.id===first.id)).toMatchObject({state:'running',estimatedSeconds:215,startedAt:expect.any(String),finishedAt:null});
    expect(renders.get(render.id)).toMatchObject({state:'queued',estimatedSeconds:95,startedAt:null,durationSeconds:null});
    await delay(120);release();
    const done=await jobs.waitFor(first.id), r=await renders.wait(render.id), c=await jobs.waitFor(cancelled.id);
    expect(done).toMatchObject({state:'completed',startedAt:expect.any(String),finishedAt:expect.any(String),durationSeconds:expect.any(Number)});
    expect(done.durationSeconds).toBeGreaterThan(0);
    expect(r.durationSeconds).toBeGreaterThan(0);expect(Date.parse(r.startedAt)).toBeGreaterThanOrEqual(Date.parse(done.startedAt));
    expect(c).toMatchObject({state:'cancelled',startedAt:null,finishedAt:expect.any(String),durationSeconds:null});
    const persisted=JSON.parse(await readFile(file,'utf8'));persisted.jobs.push({id:'job_interrupted',kind:'production.pipeline',state:'running',progress:{},startedAt:new Date().toISOString()});
    await writeFile(file,JSON.stringify(persisted));
    const restored=new JobQueue({file});await restored.restore();
    expect(restored.list().find(j=>j.id==='job_interrupted')).toMatchObject({state:'failed',code:'INTERRUPTED',finishedAt:null,durationSeconds:null,interruptedAt:expect.any(String)});
    expect(restored.list().find(j=>j.id===done.id).durationSeconds).toBe(done.durationSeconds);
  }finally{await rm(root,{recursive:true,force:true})}
});

test('ETA usa trabalho medido ponderado pela duracao e nao confunde cache com sintese',()=>{
 const startedAt='2026-01-01T00:00:00Z',now=Date.parse(startedAt)+40_000;
 const job={kind:'voice.generate',state:'running',startedAt,estimate:workEstimate(100,10,'voice'),progress:{workProgress:{samples:2,totalBasisSeconds:100,completedBasisSeconds:50,measuredBasisSeconds:20,measuredSeconds:30}}};
 expect(timingFields(job,now)).toMatchObject({estimatedSeconds:132,remainingSeconds:92,estimateSource:'progresso'});
 expect(timingFields({...job,progress:{workProgress:{...job.progress.workProgress,samples:1}}},now).estimatedSeconds).toBe(1015);
});
test('render em cache ou retomada nao treina o custo de render integral',()=>{
 const estimate=workEstimate(100,10,'render:full-hd:motion:16:9');
 const cached={kind:'render',state:'completed',durationSeconds:20,estimate,attempt:1,result:{uncachedRender:false}};
 const cold={...cached,durationSeconds:500,result:{uncachedRender:true}};
 expect(calibrateEstimate(estimate,[cached,cached,cold],'render')).toEqual(estimate);
 expect(calibrateEstimate(estimate,[cold,cold],'render')).toMatchObject({source:'historico',seconds:600});
});
test('historico de outro computador, FPS ou componente nao calibra a cena',()=>{
 const estimate=workEstimate(50,10,'scene:1:16:9@30:c1');
 const sample={kind:'scene.render',state:'completed',durationSeconds:200,estimate,result:{fps:30,componentId:'c1'}};
 const other={...sample,estimate:{...estimate,machine:'other'}};
 const wrongFps={...sample,estimate:{...estimate,key:'scene:1:16:9@60:c1'}};
 const wrongComponent={...sample,estimate:{...estimate,key:'scene:1:16:9@30:c2'}};
 expect(calibrateEstimate(estimate,[sample,other,wrongFps,wrongComponent],'scene.render')).toEqual(estimate);
 const legacy={...sample,estimate:{...estimate,key:'scene:1:16:9',machine:undefined}};
 expect(calibrateEstimate(estimate,[sample,legacy],'scene.render')).toMatchObject({source:'historico',seconds:240});
});