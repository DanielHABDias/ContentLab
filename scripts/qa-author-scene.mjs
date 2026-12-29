import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { LocalApplicationService } from '../src/server/local-application-service.js';
import { createContentLabServer } from '../src/server/http-server.js';
import { MotionRenderer } from '../src/render/motion-renderer.js';

const root = await mkdtemp(path.join(os.tmpdir(), 'qa-author-scene-'));
const application = new LocalApplicationService({ dataDirectory: path.join(root,'data'),projectsDirectory:path.join(root,'projects') });
const server = createContentLabServer({application});
const client = new Client({name:'qa-author-scene',version:'1'});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const call = async(name,args) => {
  const answer=await client.callTool({name,arguments:args});
  assert.ok(!answer.isError,name+' '+JSON.stringify(answer.content));
  return JSON.parse(answer.content[0].text);
};
try {
  await client.connect(new StdioClientTransport({command:process.execPath,args:['src/adapters/mcp-server.js'],env:{...process.env,CONTENTLAB_MCP_PROFILE:'compact',CONTENTLAB_PORT:String(server.address().port)}}));
  const notes=await call('motion_knowledge',{action:'search',scope:'qa-motion',query:'3d'});
  assert.ok(notes.items.some(n=>n.id==='global--cena-3d'));
  const reference=await call('motion_knowledge',{action:'get',scope:'qa-motion',id:'global--cena-3d'});
  assert.match(reference.note.body,/Three/);
  const {path:projectPath}=await call('project_create',{title:'Cena nova 2D e 3D',type:'long',aspectRatio:'16:9'});
  // Real authored source uses loops, React components, SVG, spring, Three and R3F/Remotion.
  const authored=`import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig, spring } from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import { Color } from 'three';
const colors=['#ff2020','#f0ab19','#2563eb'];
export default function Scene({title}) {
  const frame=useCurrentFrame();const {fps,width,height}=useVideoConfig();
  const t=spring({frame,fps,config:{damping:15}});
  return <AbsoluteFill style={{backgroundColor:'#13243a'}}>
    <svg viewBox="0 0 100 100" style={{position:'absolute',left:0,top:0,width:width/2,height}}>
      {colors.map((color,i)=><rect key={i} x={5+i*14} y={20} width="13" height={30+15*t} fill={color}/>)}
      <rect x="15" y="60" width="40" height="25" fill="#00ee22"/>
      <text x="8" y="15" fontSize="8" fill="#fff">{title}</text>
    </svg>
    <div style={{position:'absolute',left:width/2,top:0}}>
      <ThreeCanvas width={width/2} height={height} camera={{position:[0,0,4],fov:40}}>
        <color attach="background" args={['#13243a']}/>
        <ambientLight intensity={2}/>
        <directionalLight position={[2,4,3]} intensity={2}/>
        <mesh rotation={[.2,frame*.06,0]}><boxGeometry args={[1.5,1.5,1.5]}/><meshBasicMaterial color={new Color('#04b9ff')}/></mesh>
      </ThreeCanvas>
    </div>
  </AbsoluteFill>;
}`;
  await writeFile(path.join(projectPath,'scene.tsx'),authored);
  const registered=await call('scene_register',{path:projectPath,sourceFile:'scene.tsx',label:'Original 2D e 3D',propsSchema:{title:'string'}});
  assert.match(registered.id,/^custom_[a-f0-9]{48}$/);
  const job=await call('scene_render',{path:projectPath,componentId:registered.id,props:{title:'Novo'},durationSeconds:1,scale:0.25});
  let completed;
  for(let i=0;i<6;i++){completed=await call('job_wait',{path:projectPath,jobId:job.jobId,timeoutSeconds:50});if(!completed.waiting)break;}
  assert.equal(completed.state,'completed',JSON.stringify(completed));
  const {mediaId,mediaRef,width,height}=completed.result;
  assert.equal(width,480);assert.equal(height,270);assert.equal(mediaRef,'media:'+mediaId);
  const {project}=await application.inspectProject(projectPath);
  assert.equal(project.motion,null);
  const item=project.media.find(m=>m.id===mediaId);
  assert.equal(item.source.type,'generated');
  const pixel=(file,at,x,y)=>execFileSync('ffmpeg',['-v','error','-ss',String(at),'-i',file,'-vf',`crop=8:8:${x}:${y},scale=1:1`,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-']);
  // SVG green rectangle and Three cube center: actual colored scene, not a black/placeholder video.
  const green=pixel(item.uri,.4,80,185), blue=pixel(item.uri,.4,356,131);
  assert.ok(green[1]>160 && green[0]<90 && green[2]<90,'SVG não chegou ao vídeo: '+Array.from(green));
  assert.ok(blue[2]>170 && blue[1]>90 && blue[0]<100,'Three não chegou ao vídeo: '+Array.from(blue));
  const ffprobe=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_streams','-of','json',item.uri])).streams[0];
  assert.equal(ffprobe.codec_name,'h264');assert.ok(Math.abs(Number(ffprobe.duration)-1)<.1);
  const plan={beats:[{id:'custom',scene:'livre',at:0,duration:1,flash:false,props:{fundo:'#13243a',camadas:[{tipo:'midia',midia:mediaRef,x:50,y:50,largura:100,altura:100,ajuste:'contain'}]}}],narration:false,captions:false,music:null};
  await call('motion_plan_set',{path:projectPath,plan,baseRevision:project.revision});
  const saved=(await application.inspectProject(projectPath)).project;
  const sample=structuredClone(saved);sample.motionInputs=await application.productionOps.motionInputs(projectPath,sample);
  const output=path.join(root,'final.mp4');
  const renderer=new MotionRenderer(root);
  const result=await renderer.render(sample,{output,scale:.25});
  assert.equal(result.status,'completed');
  const finalBlue=pixel(output,.4,356,131);
  assert.ok(finalBlue[2]>150 && finalBlue[1]>80 && finalBlue[0]<120,'Cena autoral não chegou ao MP4 final: '+Array.from(finalBlue));
  const lesson=await call('motion_knowledge',{action:'save',scope:'qa-motion',id:'render-verificado',kind:'lesson',title:'Render verificado',body:'Amostra SVG e Three chegou ao vídeo final.',evidence:'QA conferiu pixels RGB e duração do MP4.',tags:['qa','render'],links:['global--cena-3d']});
  const recalled=await call('motion_knowledge',{action:'get',scope:'qa-motion',id:lesson.id});
  assert.match(recalled.note.body,/SVG e Three/);
  const graph=await call('motion_knowledge',{action:'graph',scope:'qa-motion'});
  assert.ok(graph.edges.some(edge=>edge.from===lesson.id&&edge.to==='global--cena-3d'));
  console.log('OK MCP real: memória consultada e atualizada; autor TSX local, SVG 2D, Three/R3F, render MP4, importação e composição final.');
} finally {
  await client.close();
  await new Promise(resolve=>server.close(resolve));
  await application.mediaOps.jobs.flush();
  await rm(root,{recursive:true,force:true});
}
