// @vitest-environment node
import { test, expect } from 'vitest';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { LocalApplicationService } from './local-application-service.js';
import { createContentLabServer } from './http-server.js';
import { OmniVoiceConnection } from '../audio/omnivoice-voice.js';
import { OMNIVOICE_PRESET } from '../core/voice-modes.js';
import { measureAudio } from '../audio/narration-service.js';

const listen = server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
const close = server=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
const wav=(file,seconds,sampleRate=24000)=>execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',`sine=frequency=390:duration=${seconds}`,'-ar',String(sampleRate),'-ac','1','-y',file]);
const quant = 'omnivoice-base-Q8_0.gguf';

test('VoiceStudio local API: fila, perfil padrão, referência curta selecionada, cache por idioma, direitos pendentes e recusa de quant incorreto', async () => {
  const root=await mkdtemp(path.join(os.tmpdir(),'contentlab-omni-test-'));
  const responseWav=path.join(root,'synthetic.wav');wav(responseWav,1.2);
  const source=path.join(root,'long.wav');wav(source,35,48000);
  const bytes=await readFile(responseWav), calls=[];
  let quantReady=true, dropped=false, sync=false;
  const engine=createServer(async (req,res)=>{
    const json=value=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(value));};
    if(req.url==='/health')return json({status:'ok',version:'0.6.3'});
    if(req.url==='/engines/omnivoice-gguf/quants')return json({selected:quant,in_use:quantReady?quant:'omnivoice-base-Q4_K_M.gguf',selection_valid:true,selection_source:'settings',runtime:{ready:true},options:[{quant,installed:true}]});
    if(req.url==='/models/licenses/acceptance/Serveurperso/OmniVoice-GGUF')return json({accepted:true});
    if(['/api/settings/analytics','/api/settings/diagnostics'].includes(req.url))return json({enabled:false});
    if(req.url==='/api/cloud-sync/status')return json({enabled:sync,running:sync});
    if(req.url==='/api/settings/compute-device')return json({value:'cpu'});
    if(req.url==='/generate' && req.method==='POST'){
      const input=await new Request('http://127.0.0.1/generate',{method:'POST',headers:req.headers,body:Readable.toWeb(req),duplex:'half'}).formData();
      const values=Object.fromEntries(input.entries());
      if(values.ref_audio){const ref=path.join(root,'received.wav'); const data=Buffer.from(await values.ref_audio.arrayBuffer());await import('node:fs/promises').then(fs=>fs.writeFile(ref,data));values.referenceSeconds=(await measureAudio({},ref)).durationSeconds;delete values.ref_audio;}
      calls.push(values);
      res.writeHead(200,{'content-type':'audio/wav','x-seed':'42','content-length':bytes.length,...(dropped?{'x-omnivoice-dropped-chunks':'1'}:{})});return res.end(bytes);
    }
    res.writeHead(404);res.end();
  });
  const enginePort=await listen(engine);
  const setup = {
    toolsDirectory:root, jobs:()=>[],
    toolPath:async name=>name,
    async status() { const items=['ffmpeg','ffprobe','voxcpm2'].map(id=>({id,label:id,ready:true})); if(this.voiceMode==='omnivoice'){const check=await new OmniVoiceConnection({port:enginePort}).inspect();items.push({id:'omnivoice-gguf',label:'OmniVoice',ready:check.ready,selected:true});}return {items}; },
    voicePlan:async()=>({status:'ready',device:'cpu',reasons:[],estimate:{}}),
    recordCalibration:async()=>{},
  };
  const app=new LocalApplicationService({ dataDirectory:path.join(root,'data'),setup });
  const server=createContentLabServer({application:app});
  const port=await listen(server), base=`http://127.0.0.1:${port}/api/v1`;
  async function post(route,body,status=200){const res=await fetch(base+route,{method:'POST',headers:{'x-contentlab-client':'1','content-type':'application/json'},body:JSON.stringify(body)});expect(res.status).toBe(status);return res.json();}
  try {
    const settings=await app.getSettings();
    await expect(app.updateSettings({baseRevision:settings.revision,voice:{mode:'omnivoice'}})).rejects.toMatchObject({code:'OMNIVOICE_TEST_ONLY'});
    await app.updateSettings({baseRevision:settings.revision,voice:{mode:'omnivoice',privateTest:true,language:'Portuguese',port:enginePort}});
    expect(await post('/voice/connect',{})).toMatchObject({ready:true,quant:'Q8_0'});
    const options=await post('/narration/profiles-list',{});
    expect(options.profiles).toContainEqual(expect.objectContaining({id:OMNIVOICE_PRESET.id,kind:'design',available:true}));
    // Use actual profile upload HTTP entrypoint (no private voice or real weights in CI).
    const sampleId='125f71a0-04ab-4625-b74b-9313edb93022';
    const upload=await fetch(base+`/voice/sample?name=long.wav&sampleId=${sampleId}`,{method:'POST',headers:{'x-contentlab-client':'1','content-type':'application/octet-stream'},body:await readFile(source)});
    expect(upload.status).toBe(201);
    const uploaded=await upload.json();
    const profileFields={sampleId:uploaded.sampleId,name:'Ref test',holder:'Synthetic',consent:true,referenceText:'Texto correspondente ao intervalo de teste.'};
    expect(await post('/narration/profile-create',profileFields,400)).toMatchObject({code:'OMNIVOICE_REFERENCE_LENGTH'});
    const created=await post('/narration/profile-create',{...profileFields,referenceSelection:{start:12,end:19}});
    expect(created.profile).toMatchObject({durationSeconds:expect.closeTo(7,1),hasOriginal:true,referenceSelection:{start:12,end:19,durationSeconds:expect.closeTo(35,1)}});
    const project=await app.createProject({title:'Teste privado',type:'long',aspectRatio:'16:9'});
    const state=await app.inspectProject(project.path);
    await app.runProjectAction({path:project.path,baseRevision:state.project.revision,action:{type:'creative.update',creative:{...state.project.creative,script:{...state.project.creative.script,hook:'Uma frase de teste.'}}}});
    // Must opt into experimental purpose for every project generation.
    expect(await post('/narration/generate',{path:project.path,profileId:OMNIVOICE_PRESET.id},400)).toMatchObject({code:'OMNIVOICE_TEST_ONLY'});
    const generate=async profileId=>{const job=await post('/narration/generate',{path:project.path,profileId,privateTest:true});return app.mediaOps.jobs.waitFor(job.id);};
    const first=await generate(OMNIVOICE_PRESET.id);
    expect(first.state).toBe('completed');
    expect(calls[0]).toMatchObject({text:'Uma frase de teste.',engine:'omnivoice-gguf',language:'Portuguese',seed:'42',speed:'1',num_step:'32',denoise:'true',effect_preset:'broadcast',instruct:'male, young adult, moderate pitch'});
    expect(calls[0]).not.toHaveProperty('ref_audio');
    const cached=await generate(OMNIVOICE_PRESET.id);expect(cached.result.cached).toBe(1);expect(calls.length).toBe(1);
    const clone=await generate(created.profile.id);expect(clone.state).toBe('completed');
    expect(calls[1]).toMatchObject({ref_text:profileFields.referenceText,referenceSeconds:expect.closeTo(7,1)});
    expect(calls[1]).not.toHaveProperty('instruct');
    const narration=(await post('/narration/state',{path:project.path})).narration;
    const take=narration.takes.find(take=>take.profileId===created.profile.id);
    expect(take).toMatchObject({usage:'private-noncommercial-test'});
    const assembly=await post('/narration/assemble',{path:project.path,takeIds:[take.id],treatment:{pauseStyle:'original',volumePercent:100}});
    const assembled=await app.mediaOps.jobs.waitFor(assembly.id);
    expect(assembled.state).toBe('completed');
    expect((await app.inspectProject(project.path)).project.media.find(item=>item.id===assembled.result.mediaId)).toMatchObject({rights:'pending'});
    const current=await app.getSettings();
    await app.updateSettings({baseRevision:current.revision,voice:{...current.voice,language:'English'}});
    expect((await generate(OMNIVOICE_PRESET.id)).state).toBe('completed');
    expect(calls[2]).toMatchObject({language:'English'});
    quantReady=false;
    expect(await post('/narration/generate',{path:project.path,profileId:OMNIVOICE_PRESET.id,privateTest:true},400)).toMatchObject({code:'DEPENDENCY_MISSING'});
    expect(calls.length).toBe(3);quantReady=true;sync=true;
    expect(await post('/voice/connect',{})).toMatchObject({ready:false});sync=false;
    dropped=true;
    const rejected=await generate(created.profile.id);expect(rejected.state).toBe('failed');expect(calls.length).toBe(4);
    const end=(await post('/narration/state',{path:project.path})).narration;
    expect(end.takes).toHaveLength(3);
  } finally {await close(server);await close(engine);await app.prepareShutdown();await rm(root,{recursive:true,force:true});}
}, 60000);
