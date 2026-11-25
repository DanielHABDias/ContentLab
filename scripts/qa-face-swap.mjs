#!/usr/bin/env node
// Explicit local neural research QA. Uses only procedural fixtures and user-supplied local weights.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { LocalApplicationService } from '../src/server/local-application-service.js';
import { createContentLabServer } from '../src/server/http-server.js';
const run=promisify(execFile);
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const python=process.env.CONTENTLAB_FACE_TEST_PYTHON||path.join(repo,'.tools/venvs/face-swap/bin/python');
const models=process.env.CONTENTLAB_FACE_TEST_MODELS||path.join(repo,'.tools/models/face-swap-neural');
await mkdir(path.join(repo,'.contentlab'),{recursive:true});
const root=await mkdtemp(path.join(repo,'.contentlab/qa-neural-'));
const fixture=path.join(repo,'src/face-swap/test/neural_benchmark.py');
const isolated=async args=>run('/usr/bin/bwrap',['--unshare-net','--unshare-pid','--die-with-parent','--new-session','--bind','/','/','--dev-bind','/dev','/dev','--proc','/proc',python,'-B','-I',fixture,'--directory',root,...args],{cwd:repo,timeout:600000,maxBuffer:2*1024*1024});
await isolated(['--prepare']);
const app=new LocalApplicationService({dataDirectory:path.join(root,'data'),toolsDirectory:path.join(repo,'.tools'),dialog:{chooseMedia:async ({mediaType})=>path.join(root,mediaType==='image'?'source.png':'input.mp4')}});
await app.ready();await app.faceSwapConfigure({python,modelsDirectory:models,outputDirectory:root});
const state=await app.faceSwapStatus();assert.equal(state.ready,true,state.issue);
const server=createContentLabServer({application:app,staticDirectory:path.join(repo,'dist')});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}/api/v1`;
const post=async (route,input)=>{const response=await fetch(base+route,{method:'POST',headers:{'content-type':'application/json','x-contentlab-client':'1'},body:JSON.stringify(input)});const result=await response.json();assert.equal(response.ok,true,JSON.stringify(result));return result;};
try {
 const source=await post('/face-swap/select',{kind:'photo'});const target=await post('/face-swap/select',{kind:'video'});
 assert.equal((await fetch(`http://127.0.0.1:${server.address().port}${source.url}`,{headers:{range:'bytes=0-31'}})).status,206);
 const job=await post('/face-swap/start',{sourceId:source.id,targetId:target.id,filename:'neural.mp4'});
 console.log(`Real neural job ${job.id}: queued (only synthetic fixtures). Artifacts: ${root}`);
 const phases=new Set();let done;const deadline=Date.now()+5*60000;
 while(true){
  const queue=await fetch(base+'/queue').then(response=>response.json());done=queue.jobs.find(item=>item.id===job.id);
  const stage=done.progress?.stage;
  if(stage&&!phases.has(stage)){phases.add(stage);console.log(stage,done.progress.phase);}
  if(['completed','failed','cancelled'].includes(done.state))break;
  if(Date.now()>deadline){await post('/queue/cancel',{jobId:job.id});throw new Error('Neural fixture exceeded five-minute limit; cancellation requested');}
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 assert.equal(done.state,'completed',done.error);
 assert.equal(done.result.metrics.frames,5);assert.ok(['CPUExecutionProvider','CUDAExecutionProvider'].includes(done.result.metrics.provider));assert.ok(done.result.metrics.stages.includes('encoding'));
 const stream=await fetch(`${base}/face-swap/media?job=${job.id}`,{headers:{range:'bytes=-64'}});assert.equal(stream.status,206);assert.equal((await stream.arrayBuffer()).byteLength,64);
 const probe=async file=>JSON.parse((await run('ffprobe',['-v','error','-select_streams','v:0','-show_frames','-show_streams','-show_entries','frame=best_effort_timestamp_time:stream=duration,nb_frames','-of','json',file])).stdout);
 const input=await probe(path.join(root,'input.mp4'));const output=await probe(path.join(root,'neural.mp4'));
 assert.equal(input.frames.length,output.frames.length);
 for(let i=0;i<input.frames.length;i++)assert.ok(Math.abs(Number(input.frames[i].best_effort_timestamp_time)-Number(output.frames[i].best_effort_timestamp_time))<.000003);
 assert.ok(Math.abs(Number(input.streams[0].duration)-Number(output.streams[0].duration))<.002);
 const audio=async file=>(await run('ffmpeg',['-v','error','-i',file,'-map','0:a:0','-c','copy','-f','data','-'],{encoding:'buffer'})).stdout;
 assert.deepEqual(await audio(path.join(root,'input.mp4')),await audio(path.join(root,'neural.mp4')));
 await isolated(['--models',models]);
 await writeFile(path.join(root,'verification.json'),JSON.stringify({jobId:job.id,phases:[...phases],frames:output.frames.length,aacPacketsIdentical:true,range:true,neuralInference:'real',input:'procedural illustrations only',faceFusionExecuted:false,engineMetrics:done.result?.metrics,elapsedMs:Date.parse(done.finishedAt)-Date.parse(done.startedAt)},null,2)+'\n');
 console.log('QA_NEURAL_OK '+root);
} finally {await app.prepareShutdown();await new Promise(resolve=>server.close(resolve));}
