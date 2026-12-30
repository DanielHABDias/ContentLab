// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { LocalApplicationService } from './local-application-service.js';
import { createContentLabServer } from './http-server.js';
import { boardFrames } from './motion-board.js';

const plan = (color = '#224466') => ({ music:null, narration:false, captions:false, textura:'nenhuma', beats:[
  {id:'opening',scene:'livre',at:0,duration:1,props:{fundo:color,camadas:[{tipo:'forma',x:50,y:50,largura:80,altura:80,cor:'#222222'}]}},
  {id:'second',scene:'livre',at:1,duration:1,props:{fundo:'#117744',camadas:[{tipo:'forma',x:50,y:50,largura:80,altura:80,cor:'#ffffff'}]}},
] });
const png = Buffer.from('89504e470d0a1a0a','hex');
const fixturePng = (output, color = 'blue') => execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',`color=c=${color}:s=320x180`,'-frames:v','1','-threads','1','-y',output]);
const setup={jobs:()=>[],toolPath:async name=>name,status:async()=>({items:['ffmpeg','ffprobe'].map(id=>({id,label:id,ready:true}))})};

test('amostra o começo e o fim de vídeos longos; numerada, sem colisão por décimo de segundo',()=>{
  const p = { timeline:{fps:30}, motion:{beats:Array.from({length:100},(_,i)=>({id:'b'+i,at:i,duration:1,scene:'livre'}))} };
  const rows=boardFrames(p,{});
  expect(rows.length).toBeLessThanOrEqual(24);
  expect(rows[0]).toMatchObject({number:1,beatId:'b0'});
  expect(rows.at(-1).beatId).toBe('b99');
  expect(rows.at(-1).frame).toBe(2999);
  expect(rows.some(r=>r.frame===30-1)).toBe(true);
  expect(boardFrames(p,{},[0,.034,.067]).map(r=>r.frame)).toEqual([0,1,2]);
  expect(()=>boardFrames(p,{},[100])).toThrow(/composição/);
});

test('MCP real: imagem PNG, revisão exata, edição invalida, render manual bloqueado; automático não pausa',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'contentlab-board-test-'));
  const real=process.env.CONTENTLAB_BOARD_REAL_RENDER==='1';
  const calls=[];
  const app=new LocalApplicationService({dataDirectory:path.join(root,'data'),setup,renderer:{render:async(_project,{output})=>{calls.push('mp4');await writeFile(output,'fixture');return {status:'completed',output};}}});
  if(!real) app.productionOps.motionBoard.renderer=()=>({stills:async(_project,{seconds,directory})=> {
    const files=seconds.map((_,i)=>{const out=path.join(directory,'still-'+i+'.png');fixturePng(out,i===0?'blue':'green');return out;});
    return {status:'completed',files};
  }});
  const server=createContentLabServer({application:app}); let client;
  try {
    const port=await new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
    client=new Client({name:'board-test',version:'1'});
    await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('src/adapters/mcp-server.js')],env:{...process.env,CONTENTLAB_PORT:String(port),CONTENTLAB_MCP_PROFILE:'compact'}}));
    const call=(name,args)=>client.callTool({name,arguments:args});
    const json=async(name,args)=>JSON.parse((await call(name,args)).content[0].text);
    const created=await app.createProject({title:'Prancha real',type:'short',aspectRatio:'16:9',mode:'review'});
    const dir=created.path;
    const saved=await app.productionOps.motionPlanSet({path:dir,plan:plan()});
    const refused=await json('render_start',{path:dir});
    expect(refused.code).toBe('MOTION_BOARD_APPROVAL_REQUIRED');
    expect(calls).toEqual([]);
    const board=await json('motion_preview',{path:dir,baseRevision:saved.revision});
    expect(board).toMatchObject({kind:'composition',current:true,approved:false,representative:true,frameCount:expect.any(Number),frames:expect.arrayContaining([{number:1,beatId:'opening',frame:0,seconds:0,scene:'livre',name:'frame-001.png',file:expect.any(String)}]),pages:[{firstFrame:1,lastFrame:expect.any(Number)}]});
    for(const f of board.frames) expect((await readFile(f.file)).subarray(0,8)).toEqual(png);
    const sheet=await call('motion_preview_get',{path:dir,boardId:board.boardId});
    expect(sheet.content.map(item=>item.type)).toEqual(['text','image']);
    expect(Buffer.from(sheet.content[1].data,'base64').subarray(0,8)).toEqual(png);
    const frame2=await call('motion_preview_get',{path:dir,boardId:board.boardId,number:2});
    expect(JSON.parse(frame2.content[0].text).frame).toMatchObject({number:2,beatId:'opening'});
    expect(Buffer.from(frame2.content[1].data,'base64')).toEqual(await readFile(board.frames[1].file));
    expect(await json('motion_preview_approve',{path:dir,boardId:board.boardId,userApproved:true})).toMatchObject({approved:true});
    expect((await json('motion_preview_get',{path:dir,metadataOnly:true})).approved).toBe(true);
    // Revision-only change does not invalidate a board.
    const p=(await app.inspectProject(dir)).project;
    await app.runProjectAction({path:dir,baseRevision:p.revision,action:{type:'project.update',title:'Novo título'}});
    expect((await json('motion_preview_get',{path:dir,metadataOnly:true})).approved).toBe(true);
    await app.productionOps.motionPlanSet({path:dir,plan:plan('#661122')});
    const stale=await json('motion_preview_get',{path:dir,boardId:board.boardId});
    expect(stale.code).toBe('MOTION_BOARD_STALE');
    expect((await json('motion_preview_approve',{path:dir,boardId:board.boardId,userApproved:true})).code).toBe('MOTION_BOARD_STALE');
    expect((await json('render_start',{path:dir})).code).toBe('MOTION_BOARD_APPROVAL_REQUIRED');
    expect((await app.productionOps.outputs({path:dir})).previews).toHaveLength(0);
    const updated=await json('motion_preview',{path:dir});
    expect(updated.boardId).not.toBe(board.boardId);
    expect(updated.frames[1].beatId).toBe(board.frames[1].beatId);
    if(real) expect(await readFile(updated.frames[0].file)).not.toEqual(await readFile(board.frames[0].file));
    await json('motion_preview_approve',{path:dir,boardId:updated.boardId,userApproved:true});
    const queued=await json('render_start',{path:dir});
    expect(queued.jobId).toMatch(/^render_/);
    expect((await app.renderQueue.wait(queued.jobId)).state).toBe('completed');
    const auto=await app.createProject({title:'Modo automático',type:'short',aspectRatio:'16:9',mode:'autonomous'});
    await app.productionOps.motionPlanSet({path:auto.path,plan:plan()});
    const job=await json('render_start',{path:auto.path});
    expect((await app.renderQueue.wait(job.jobId)).state).toBe('completed');
    expect(calls).toEqual(['mp4','mp4']);
  } finally { await client?.close(); await new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.()}); await app.prepareShutdown(); await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}); }
},120000);

test('prancha autoral renderiza TSX em PNG antes de MP4 e não libera render da composição',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'contentlab-authored-board-test-'));
  const real=process.env.CONTENTLAB_BOARD_REAL_RENDER==='1';
  const app=new LocalApplicationService({dataDirectory:path.join(root,'data'),setup});
  try {
    const created=await app.createProject({title:'Prancha autoral',type:'short',aspectRatio:'16:9',mode:'review'});
    const source="import React from 'react'; import {AbsoluteFill,useCurrentFrame} from 'remotion'; export default function Scene(){const f=useCurrentFrame();return <AbsoluteFill style={{backgroundColor:f>0?'#00aa44':'#000'}}/>;}";
    const registered=await app.customScenes.register({label:'Fonte',source});
    const render=vi.spyOn(app.componentRuntime,'renderScene');
    if(!real)vi.spyOn(app.componentRuntime,'renderSceneStill').mockImplementation(async ({output})=>{fixturePng(output,'green');return {output};});
    const aligned={plan:{beats:[{id:'first',at:0,duration:1,scene:'livre',props:{camadas:[{midia:'scene:card'}]}}]},authoredScenes:[{alias:'card',componentId:registered.id,durationSeconds:1,props:{}}]};
    const board=await app.productionOps.motionBoard.authored({path:created.path,aligned});
    expect(board).toMatchObject({kind:'authored',approved:false,frames:[{number:1,beatId:'first',scene:'card',localTime:true}]});
    expect((await readFile(board.frames[0].file)).subarray(0,8)).toEqual(png);
    expect(render).not.toHaveBeenCalled();
    expect((await app.productionOps.motionBoard.get({path:created.path,boardId:board.boardId})).kind).toBe('authored');
    expect((await app.productionOps.motionBoard.approve({path:created.path,boardId:board.boardId,userApproved:true})).approved).toBe(true);
    expect((await app.productionOps.motionBoard.authored({path:created.path,aligned})).boardId).toBe(board.boardId);
    // Registry snapshot replacement (even retaining an ID) invalidates its source digest.
    await app.components.register({id:registered.id,source:source.replace('#00aa44','#ff0000'),label:'Fonte',replace:true,rights:'owned'});
    await expect(app.productionOps.motionBoard.get({path:created.path,boardId:board.boardId})).rejects.toMatchObject({code:'MOTION_BOARD_STALE'});
    await expect(app.productionOps.motionBoard.assertAuthoredSources(created.path,board)).rejects.toMatchObject({code:'MOTION_BOARD_STALE'});
    await app.productionOps.motionPlanSet({path:created.path,plan:plan()});
    await expect(app.enqueueRender({path:created.path})).rejects.toMatchObject({code:'MOTION_BOARD_APPROVAL_REQUIRED'});
  } finally { await app.prepareShutdown(); await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}); }
},120000);
