// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { mkdtemp, rm, stat, copyFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ResourceUpdatedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { LocalApplicationService } from './local-application-service.js';
import { createContentLabServer } from './http-server.js';
import { OmniVoiceVoice } from '../audio/omnivoice-voice.js';
import { OMNIVOICE_PRESET } from '../core/voice-modes.js';
import { splitSpeech } from '../audio/narration-service.js';
import { resolveAnchorTemplate, validateAnchorTemplate, estimateAuthoredDurations } from './pipeline-anchors.js';
import { fakeWordTranscriber } from '../test/transcription-fixture.js';

const from = { audio:'start' }, end = { audio:'end' };
const at = spec => ({ $time:spec });
const length=(from,to)=>({$duration:{from,to}});
const template = { music:null, beats:[
  {id:'first',scene:'livre',at:at(from),duration:length(from,{phrase:'teste'}),props:{fundo:'#111111',camadas:[{tipo:'forma',x:50,y:50,largura:80,altura:80,cor:'#222222'}]}},
  {id:'second',scene:'livre',at:at({phrase:'teste'}),duration:length({phrase:'teste'},end),props:{fundo:'#111111',camadas:[{tipo:'forma',x:50,y:50,largura:80,altura:80,cor:'#222222'}]}},
]};
const words = [{text:'Fala',start:.10,end:.3},{text:'de',start:.3,end:.45},{text:'teste.',start:.45,end:.8}];

test('narração longa divide frases em trechos sem perder texto ou cortar reações', () => {
  const sentence = 'Uma frase curta, para testar a próxima pausa. ';
  const text = (sentence.repeat(18) + '[laughter] Uma última frase.').trim();
  const chunks = splitSpeech(text);
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.every(part => part.length <= 360)).toBe(true);
  expect(chunks.join(' ')).toBe(text);
  expect(splitSpeech('Fala de teste.')).toEqual(['Fala de teste.']);
});
test('âncoras usam só tempos reais, duração medida, SFX relativo e idioma com acentos',()=>{
  const p = structuredClone(template);
  p.beats[0].props.camadas[0].de={ $time:{phrase:'de'},fractionOfBeat:true };
  p.beats[0].sfx=[{name:'pop',at:{ $time:{phrase:'de'},relativeToBeat:true },volume:.4}];
  const actual=resolveAnchorTemplate({plan:p,script:'Fala de teste.',words,durationSeconds:1.2});
  expect(actual.plan.beats.map(b=>[b.at,b.duration])).toEqual([[0,.45],[.45,.75]]);
  expect(actual.plan.beats[0].sfx[0].at).toBe(.3);
  expect(actual.plan.beats[0].props.camadas[0].de).toBeCloseTo(.667,3);
  expect(()=>resolveAnchorTemplate({plan:p,script:'Fala de teste.',words:words.filter(w=>w.text!=='teste.'),durationSeconds:1.2})).toThrow(/revisão/);
  expect(()=>validateAnchorTemplate(p,[],'Fala de teste. Outra de teste.')).toThrow(/repetida/);
  expect(()=>resolveAnchorTemplate({plan:p,script:'Fala de teste.',words:[...words,{text:'teste',start:.9,end:1}],durationSeconds:1.2})).toThrow(/revisão/);
});

const listen = server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
const close = server=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.();});
const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

test('MCP: pipeline continua desconectado, usa uma fila FIFO, verifica MP4/kit, notifica recurso e respeita revisão/ambiguidades',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'contentlab-pipeline-test-'));
  const realRender = process.env.CONTENTLAB_PIPELINE_REAL_RENDER === '1';
  const sample=path.join(root,'sample.wav');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=390:duration=1.2','-ar','24000','-ac','1','-y',sample]);
  const powerOff=vi.fn(async()=>{});
  const events=[]; const gate=deferred(); let generation=0;
  const setup={toolsDirectory:root,jobs:()=>[],toolPath:async name=>name,status:async()=>({items:['ffmpeg','ffprobe','whisper-cli','whisper-large-v3','omnivoice-gguf'].map(id=>({id,label:id,ready:true}))}),voicePlan:async()=>({status:'ready',device:'cpu',estimate:{},reasons:[]})};
  const app=new LocalApplicationService({ dataDirectory:path.join(root,'data'), setup,
    voice:async settings=>new OmniVoiceVoice({settings:settings||app.settings.voice,runtime:{binary:'fixture',models:['base','codec'],inspect:async()=>({ready:true,issues:[]})},planner:setup.voicePlan,run:async(_binary,args)=>{generation++;events.push('voice:'+args[args.indexOf('--lang')+1]);if(generation===1)await gate.promise;await copyFile(sample,args[args.indexOf('-o')+1]);}}),
    transcriber:async()=>({transcribe:async(file,options)=>{events.push('words:'+options.language);if(options.language==='en') return {model:'whisper-large-v3',language:'en',srt:'',json:{transcription:[{text:'Speech in English.',offsets:{from:0,to:800},tokens:[{text:' Speech',offsets:{from:0,to:300}},{text:' in',offsets:{from:300,to:450}},{text:' English.',offsets:{from:450,to:800}}]}]}};
      return (await fakeWordTranscriber()).transcribe(file,options);}}),
    // Real short MP4/audio mux and ffprobe checks. Remotion itself is covered
    // in the standalone QA; use a deterministic fixture renderer in CI.
    ...(!realRender ? {renderer: {render:async(project,{output,onProgress})=>{
      events.push('render');expect(project.motion.beats[1].at).toBe(.45);
      const wav=project.motionInputs.narration;expect((await stat(wav)).size).toBeGreaterThan(100);
      execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180:r=24','-i',wav,'-shortest','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-y',output]);onProgress({phase:'done',progress:1});return {status:'completed',output};
    }}} : {}),
    shutdownOptions:{powerOff,platform:'linux',delayMs:200,pollMs:5}});
  const server=createContentLabServer({application:app});const port=await listen(server);
  let client, other;
  const connect=async()=>{
    const transport=new StdioClientTransport({command:process.execPath,args:[path.resolve('src/adapters/mcp-server.js')],env:{...process.env,CONTENTLAB_PORT:String(port),CONTENTLAB_MCP_PROFILE:'compact'}});
    const c=new Client({name:'pipeline-test',version:'1'});await c.connect(transport);return c;
  };
  const call=async(c,name,args)=>{const r=await c.callTool({name,arguments:args});return JSON.parse(r.content[0].text);};
  const prepare=async (title,mode='autonomous',text='Fala de teste.')=>{
    const created=await app.createProject({title,type:'short',aspectRatio:'16:9',mode,narrationBy:'ai'});
    const dir=created.path;
    let p=(await app.inspectProject(dir)).project;
    await app.runProjectAction({path:dir,baseRevision:p.revision,action:{type:'creative.update',creative:{...p.creative,brief:{thesis:'Teste',audience:'Equipe',promise:'Conferir fila',notes:''},packaging:{...p.creative.packaging,titleA:'Teste'},script:{...p.creative.script,chapters:[{id:'cap',title:'Teste',blocks:[{id:'fala',type:'narration',title:'',text}]}]}}}});
    const imported=await app.mediaOps.attach(dir,await app.media.importFile(sample),{rights:'owned',role:'content',source:{type:'file',value:sample},name:'Sinal de teste'});
    expect(imported.mediaId).toBeTruthy();
    for(const id of ['brief','packaging','script','media']){
      p=(await app.inspectProject(dir)).project;
      await app.runProjectAction({path:dir,baseRevision:p.revision,action:{type:'stage.approve',stageId:id,expectedRevision:p.stages.find(s=>s.id===id).revision,author:'fixture'}});
    }
    return {path:dir,baseRevision:(await app.inspectProject(dir)).project.revision};
  };
  try{
    const settings=await app.getSettings();
    await app.updateSettings({baseRevision:settings.revision,voice:{mode:'omnivoice',privateTest:true,language:'Portuguese',compute:'cpu'}});
    const p1=await prepare('Projeto Um'),p2=await prepare('Projeto Dois','review','Speech in English.');
    if(realRender){
      const render=app.renderer.render.bind(app.renderer);app.renderer.render=async(project,options)=>{events.push('render');expect(project.motion.beats[1].at).toBe(.45);return render(project,options);};
    }
    const originalStillRenderer=app.componentRuntime.renderSceneStill.bind(app.componentRuntime);
    app.componentRuntime.renderSceneStill=async options=>{
      events.push('still');
      if(realRender) return originalStillRenderer(options);
      execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=green:s=320x180','-frames:v','1','-threads','1','-y',options.output]);
      return {output:options.output};
    };
    if(!realRender) app.productionOps.motionBoard.renderer=()=>({stills:async(_project,{seconds,directory})=>{
      const files=seconds.map((_,i)=>{const output=path.join(directory,'still-'+i+'.png');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180','-frames:v','1','-threads','1','-y',output]);return output;});
      return {status:'completed',files};
    }});
    const originalSceneRenderer=app.componentRuntime.renderScene.bind(app.componentRuntime);
    app.componentRuntime.renderScene=async options=>{
      events.push('scene');expect(options.durationInFrames).toBe(23);
      if(realRender) return originalSceneRenderer(options);
      execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=green:s=320x180:r=30','-t',String(options.durationInFrames/30),'-c:v','libx264','-pix_fmt','yuv420p','-y',options.output]);
      return {output:options.output,width:320,height:180};
    };
    client=await connect();
    const registered=await call(client,'scene_register',{label:'Cena de teste',source:"import React from 'react'; import {AbsoluteFill} from 'remotion'; export default function Scene(){return <AbsoluteFill style={{backgroundColor:'#00aa44'}}/>;}",propsSchema:{}});
    expect(registered.id).toMatch(/^custom_/);
    const authored=structuredClone(template);
    authored.beats[1].props.camadas=[{tipo:'midia',midia:'scene:card',x:50,y:50,largura:100,altura:100,ajuste:'contain'}];
    const args={...p1,profileId:OMNIVOICE_PRESET.id,privateTest:true,language:'pt',plan:authored,preset:'hd',authoredScenes:[{alias:'card',componentId:registered.id,durationSeconds:length({phrase:'teste'},end),props:{}}]};
    expect((await client.listTools()).tools.map(t=>t.name)).toContain('pipeline_start');
    const started=await call(client,'pipeline_start',args);
    expect(started).toMatchObject({jobId:expect.stringMatching(/^job_/),nextAction:'end_turn'});
    await vi.waitFor(()=>expect(events).toContain('voice:Portuguese'));
    const duplicate=await call(client,'pipeline_start',args);
    expect(duplicate.code).toBe('PROJECT_BUSY');
    const english=structuredClone(template);english.beats[0].duration=length(from,{phrase:'English'});english.beats[1].at=at({phrase:'English'});english.beats[1].duration=length({phrase:'English'},end);
    const second=await call(client,'pipeline_start',{...args,...p2,language:'en',plan:english,authoredScenes:[]});
    expect(second.jobId).toMatch(/^job_/);
    await client.close();client=null;
    await app.setQueueShutdown({enabled:true});await wait(300);
    expect(powerOff).not.toHaveBeenCalled();
    expect(events).toEqual(['voice:Portuguese']); // second pipeline cannot begin yet
    other=await connect(); let notifications=0;
    other.setNotificationHandler(ResourceUpdatedNotificationSchema,()=>{notifications++;});
    await other.subscribeResource({uri:'contentlab://pipeline/jobs'});
    const resource=async()=>JSON.parse((await other.readResource({uri:'contentlab://pipeline/jobs'})).contents[0].text);
    expect((await resource()).jobs.find(j=>j.id===started.jobId).state).toBe('running');
    gate.resolve();
    const first=await app.mediaOps.jobs.waitFor(started.jobId);
    expect(first.state,JSON.stringify(first)).toBe('completed');
    expect(first).toMatchObject({estimatedSeconds:expect.any(Number),startedAt:expect.any(String),finishedAt:expect.any(String),durationSeconds:expect.any(Number)});
    expect(first.result).toMatchObject({nextAction:'inspect_delivery',alignment:{words:3,language:'pt',durationSeconds:expect.closeTo(1.2,1)}});
    expect(await stat(first.result.output)).toMatchObject({size:expect.any(Number)});
    expect(first.result.delivery.files).toContain('video.mp4');
    expect(first.result.delivery.checks.find(c=>c.id==='render').ok).toBe(true);
    expect(first.result.delivery.checks.find(c=>c.id==='rights').ok).toBe(false);
    const waiting=await app.mediaOps.jobs.waitFor(second.jobId);
    expect(waiting.state,JSON.stringify(waiting)).toBe('completed');
    expect(waiting.result).toMatchObject({nextAction:'review',stage:'narration'});
    expect(events).toEqual(['voice:Portuguese','words:pt','scene','render','voice:English','words:en']);
    expect(waiting.result.alignment.language).toBe('en');
    expect(app.queueShutdown.status().enabled).toBe(false);expect(powerOff).not.toHaveBeenCalled();
    await vi.waitFor(()=>expect(notifications).toBeGreaterThan(0),{timeout:8000,interval:50});
    expect((await resource()).jobs.find(j=>j.id===started.jobId).state).toBe('completed');
    expect(await call(other,'job_status',{path:p1.path,jobId:started.jobId})).toMatchObject({state:'completed',result:{output:first.result.output},estimatedSeconds:expect.any(Number),startedAt:expect.any(String),finishedAt:expect.any(String),durationSeconds:expect.any(Number)});
    const broken=await prepare('Projeto Tres','autonomous','Fala de diferente.');
    const bad=structuredClone(template);bad.beats[0].duration=length(from,{phrase:'diferente'});bad.beats[1].at=at({phrase:'diferente'});bad.beats[1].duration=length({phrase:'diferente'},end);
    await app.setQueueShutdown({enabled:true});
    const failed=await call(other,'pipeline_start',{...args,...broken,plan:bad,authoredScenes:[]});
    const failure=await app.mediaOps.jobs.waitFor(failed.jobId);
    expect(failure).toMatchObject({state:'failed',code:'ANCHOR_REVIEW_REQUIRED'});
    expect(events.filter(e=>e==='render')).toHaveLength(1);expect(app.queueShutdown.status().enabled).toBe(false);
    // Review path: approve narration, preview registered TSX BEFORE rendering it,
    // approve that source snapshot, then check composed board within the same
    // global scheduler slot. No duplicate voice or unapproved final rendering.
    let reviewProject=(await app.inspectProject(p2.path)).project;
    await app.runProjectAction({path:p2.path,baseRevision:reviewProject.revision,action:{type:'stage.approve',stageId:'narration',expectedRevision:reviewProject.stages.find(s=>s.id==='narration').revision,author:'fixture'}});
    const reviewPlan=structuredClone(english);
    reviewPlan.beats[1].props.camadas=[{tipo:'midia',midia:'scene:card',x:50,y:50,largura:100,altura:100,ajuste:'contain'}];
    const reviewArgs={...args,path:p2.path,baseRevision:(await app.inspectProject(p2.path)).project.revision,language:'en',narrationSource:'assembled',plan:reviewPlan,
      authoredScenes:[{alias:'card',componentId:registered.id,durationSeconds:.75,props:{}}]};
    const beforeSceneRenders=events.filter(e=>e==='scene').length;
    const queuedSource=await call(other,'pipeline_start',reviewArgs);
    const sourceReview=await app.mediaOps.jobs.waitFor(queuedSource.jobId);
    expect(sourceReview.state,JSON.stringify(sourceReview)).toBe('completed');
    expect(sourceReview.result).toMatchObject({nextAction:'review',stage:'edit',checkpoint:'authored-board',board:{kind:'authored',approved:false}});
    expect(events.filter(e=>e==='scene')).toHaveLength(beforeSceneRenders);
    expect(events.filter(e=>e==='still')).toHaveLength(1);
    const sourceBoard=sourceReview.result.board;
    expect((await call(other,'motion_preview_approve',{path:p2.path,boardId:sourceBoard.boardId,userApproved:true})).approved).toBe(true);
    const resumed=await call(other,'pipeline_start',{...reviewArgs,baseRevision:(await app.inspectProject(p2.path)).project.revision});
    const composedReview=await app.mediaOps.jobs.waitFor(resumed.jobId);
    expect(composedReview.state,JSON.stringify(composedReview)).toBe('completed');
    expect(composedReview.result).toMatchObject({nextAction:'review',stage:'edit',board:{kind:'composition',approved:false}});
    expect(events.filter(e=>e==='scene')).toHaveLength(beforeSceneRenders+1);
    expect(events.filter(e=>e==='voice:English')).toHaveLength(1);
    expect(events.filter(e=>e==='render')).toHaveLength(1);
    expect((await call(other,'render_start',{path:p2.path})).code).toBe('MOTION_BOARD_APPROVAL_REQUIRED');
    const board=composedReview.result.board;
    expect((await call(other,'motion_preview_approve',{path:p2.path,boardId:board.boardId,userApproved:true})).approved).toBe(true);
    reviewProject=(await app.inspectProject(p2.path)).project;
    await app.runProjectAction({path:p2.path,baseRevision:reviewProject.revision,action:{type:'stage.approve',stageId:'edit',expectedRevision:reviewProject.stages.find(s=>s.id==='edit').revision,author:'fixture'}});
    const afterApproval=await call(other,'motion_preview_get',{path:p2.path,boardId:board.boardId,metadataOnly:true});
    expect(afterApproval).toMatchObject({approved:true,visualFingerprint:board.visualFingerprint});
    const queuedFinal=await call(other,'render_start',{path:p2.path,preset:'hd'});
    expect((await app.renderQueue.wait(queuedFinal.jobId)).state).toBe('completed');
    // Checkpoint results persisted even after client disconnect.
    const saved=JSON.parse(await readFile(path.join(root,'data','processing-jobs.json'),'utf8'));
    expect(saved.jobs.find(j=>j.id===started.jobId).result.output).toBe(first.result.output);
    await other.unsubscribeResource({uri:'contentlab://pipeline/jobs'});
  }finally{gate.resolve();await client?.close();await other?.close();await close(server);await app.prepareShutdown(); await app.mediaOps.jobs.flush().catch(()=>{}); await wait(200); await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(()=>{});}
},process.env.CONTENTLAB_PIPELINE_REAL_RENDER==='1'?300000:60000);

test('duracoes ancoradas estimam carga pelo comprimento de roteiro, nao pelo numero de beats',()=>{
 const template=[{durationSeconds:{$duration:{from:{audio:'start'},to:{phrase:'tres'}}}},{durationSeconds:{$duration:{from:{phrase:'tres'},to:{audio:'end'}}}},{durationSeconds:18}];
 expect(estimateAuthoredDurations('um dois tres quatro cinco',template,50)).toEqual([20,30,18]);
});